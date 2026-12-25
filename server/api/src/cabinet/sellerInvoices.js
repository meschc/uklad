/**
 * Счёт и акт продавцу (миграция 080, cab-billing, Кирилл 25.12).
 *
 *   GET  /api/cabinet/seller-invoices?warehouse=<id>  — счета склада (руководителю)
 *   GET  /api/cabinet/seller-bills?warehouse=<id>&period=<YYYY-MM>
 *                                                     — услуги месяца по продавцам, строками счёта
 *   POST /api/cabinet/seller-invoices                 — выставить: { warehouse, partner, period, total }
 *   POST /api/cabinet/seller-invoices/paid            — отметить оплату: { id }
 *   POST /api/cabinet/seller-invoices/cancel          — отменить: { id, reason }
 *   GET  /api/seller/invoices                         — продавцу: только свои
 *
 * Выставляет и отмечает владелец или руководитель склада (`staff.manage`,
 * склад — `managerWarehouse`): тот же круг, что видит цены и отчёт услуг.
 *
 * Что сервер решает сам, а не берёт из браузера:
 *   · месяц — только закрытый (по Москве): текущий ещё набирает операции;
 *   · номер — сквозной по компании, под замком; отменённый не переиспользуется;
 *   · реквизиты склада (исполнитель), продавца (заказчик), ставка НДС и
 *     подписант — из записанного кабинета в момент выставления, и дальше
 *     заморожены в счёте;
 *   · строки — что, сколько, почём и по каким дням: из записанных фактов
 *     склада с архивом и сутками хранения, по ценам в момент операций;
 *   · суммы — строка = количество × цена в копейках, итого и НДС — сумма строк.
 *
 * Правила расчёта — не здесь, а в общем модуле `src/lib/billing.ts` (сборка —
 * `generated/billing.js`, `npm run billing`): им же считают отчёт и демо.
 *
 * Из браузера приходит только `total` — итог в копейках, который видел человек.
 * Не сошёлся с посчитанным — отказ `changed`: пока окно было открыто, данные
 * поменялись, и подписывать другую сумму вслепую нельзя.
 *
 * Отказы: месяц открыт (`period_open`), сумма изменилась (`changed`), услуга без цены (`unpriced`), нечего
 * выставлять (`empty`), нет реквизитов склада (`requisites`) или продавца
 * (`customer_requisites`), счёт за месяц уже есть (`exists`), оплаченный не
 * отменить (`paid`), отменённый не оплатить (`cancelled`).
 */
/* global module, require */
/* eslint-disable @typescript-eslint/no-require-imports */
const { loadCabinet } = require("./snapshot");
const { focusWarehouse, placeRef } = require("./viewerPlace");
const { withWarehouses } = require("./warehouses");
const { managerWarehouse } = require("./managerScope");
const { logAction } = require("./audit");
const { loadStorage } = require("./storage");
const { BILLING_LISTS, buildInvoiceDoc, isClosed, sellerBills } = require("../generated/billing");

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_REASON = 500;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Тело «выставить» → `{ warehouse, partner, period, total }` или `null` (400). */
function readIssue(b) {
  if (!isObject(b)) return null;
  const { warehouse, partner, period, total } = b;
  if (typeof warehouse !== "string" || !ID_RE.test(warehouse)) return null;
  if (typeof partner !== "string" || !ID_RE.test(partner)) return null;
  if (typeof period !== "string" || !PERIOD_RE.test(period)) return null;
  if (!Number.isSafeInteger(total) || total < 0) return null;
  return { warehouse, partner, period, total };
}

/** Тело «оплачен» / «отменить» → `{ id, reason? }` или `null` (400). */
function readMark(b, withReason) {
  if (!isObject(b) || typeof b.id !== "string" || !UUID_RE.test(b.id)) return null;
  if (!withReason) return { id: b.id };
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (!reason || reason.length > MAX_REASON) return null;
  return { id: b.id, reason };
}

/**
 * Архив фактов склада: законченная работа старше недели (`records.js`).
 * Весь, без отсечки по месяцу: расчёт связывает записи между собой (тара и её
 * поставка, строки одного заказа), и пропавшая старая запись может добавить
 * вторую услугу за ту же работу (`billing.test.ts`). Станет медленно —
 * отсекать по видам, а не всё разом.
 */
async function loadFactsArchive(c, warehouse) {
  const { rows } = await c.query(
    `SELECT warehouse_ref AS w, domain AS d, ref, position AS pos, data
     FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND warehouse_ref = $1 AND domain = ANY($2::text[])
       AND deleted_at IS NULL AND archived_at IS NOT NULL`,
    [warehouse, BILLING_LISTS],
  );
  return rows;
}

/** Последний день месяца — `2026-11-30`. */
function lastDay(period) {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Услуги месяца по продавцам склада — из записанных фактов, общим модулем. */
async function billsOf(c, view, { warehouse, period }, now) {
  const archive = await loadFactsArchive(c, warehouse);
  const storage = await loadStorage(c, { warehouse, from: `${period}-01`, to: lastDay(period) });
  return sellerBills({ view, archive, storage, period, now });
}

const ms = (v) => (v ? new Date(v).getTime() : undefined);

/** Строка таблицы → счёт для браузера. Кто выставил — не нужно продавцу. */
function toInvoice(r) {
  return {
    id: r.id,
    number: r.number,
    warehouseId: r.warehouse_ref,
    partnerId: r.partner_ref,
    period: r.period,
    doc: r.doc,
    totalKopecks: Number(r.total_kopecks),
    issuedAt: ms(r.issued_at),
    ...(r.paid_at ? { paidAt: ms(r.paid_at) } : {}),
    ...(r.cancelled_at ? { cancelledAt: ms(r.cancelled_at), cancelReason: r.cancel_reason } : {}),
  };
}

function createSellerInvoices({ auth, send, log, now = () => Date.now() }) {
  const { withSession, readJson } = auth;
  const mayUse = (ctx) => Boolean(ctx.accountId) && ctx.can("staff.manage");

  /** Склад руководителя пускает к складу `ref`? */
  const allowed = async (c, ctx, ref) => {
    const mine = await managerWarehouse(c, ctx);
    return mine === null || (mine !== false && mine === ref);
  };

  const cabinetOf = async (c) => {
    const { rows } = await c.query(
      `SELECT data FROM uklad.cabinet_snapshots WHERE org_id = uklad.current_org()`,
    );
    return rows[0] ? loadCabinet(c, await withWarehouses(c, rows[0].data)) : null;
  };

  async function list(req, res, url) {
    const ref = url.searchParams.get("warehouse") ?? "";
    if (!ID_RE.test(ref)) return send(res, 400, { ok: false, error: "bad_request" });
    const out = await withSession(req, async (c, ctx) => {
      if (!mayUse(ctx) || !(await allowed(c, ctx, ref))) return { status: 403 };
      const { rows } = await c.query(
        `SELECT * FROM uklad.seller_invoices
         WHERE org_id = uklad.current_org() AND warehouse_ref = $1
         ORDER BY number DESC LIMIT 1000`,
        [ref],
      );
      return { status: 200, rows };
    });
    if (out === null) return send(res, 401, { ok: false });
    if (out.status !== 200) return send(res, out.status, { ok: false });
    return send(res, 200, { ok: true, invoices: out.rows.map(toInvoice) });
  }

  /** Услуги месяца — для черновиков и сверки выставленного: те же строки, что уйдут в счёт. */
  async function bills(req, res, url) {
    const warehouse = url.searchParams.get("warehouse") ?? "";
    const period = url.searchParams.get("period") ?? "";
    if (!ID_RE.test(warehouse) || !PERIOD_RE.test(period)) {
      return send(res, 400, { ok: false, error: "bad_request" });
    }
    const out = await withSession(req, async (c, ctx) => {
      if (!mayUse(ctx) || !(await allowed(c, ctx, warehouse))) return { status: 403 };
      const view = focusWarehouse(await cabinetOf(c), warehouse);
      if (!view) return { status: 404 };
      return { status: 200, bills: await billsOf(c, view, { warehouse, period }, now()) };
    });
    if (out === null) return send(res, 401, { ok: false });
    if (out.status !== 200) return send(res, out.status, { ok: false });
    return send(res, 200, { ok: true, bills: out.bills });
  }

  async function issue(req, res) {
    const raw = await readJson(req, res);
    if (!raw) return;
    const b = readIssue(raw);
    if (!b) return send(res, 400, { ok: false, error: "bad_request" });
    if (!isClosed(b.period, now())) return send(res, 409, { ok: false, error: "period_open" });
    const out = await withSession(req, async (c, ctx) => {
      if (!mayUse(ctx) || !(await allowed(c, ctx, b.warehouse))) return { status: 403 };
      const view = focusWarehouse(await cabinetOf(c), b.warehouse);
      if (!view) return { status: 404, error: "not_found" };
      const partners = Array.isArray(view.warehouse.partners) ? view.warehouse.partners : [];
      const partner = partners.find((p) => isObject(p) && p.id === b.partner);
      if (!partner) return { status: 404, error: "not_found" };
      const mine = (await billsOf(c, view, b, now())).find((x) => x.partnerId === b.partner);
      const draft = buildInvoiceDoc({
        number: 0,
        period: b.period,
        warehouseName: typeof view.warehouse.name === "string" ? view.warehouse.name : "",
        account: isObject(view.account) ? view.account : {},
        partner,
        lines: mine?.lines ?? [],
      });
      if (typeof draft === "string") return { status: 409, error: draft };
      if (draft.totalKopecks !== b.total) return { status: 409, error: "changed" };

      // Номер — под замком компании: две вкладки не возьмут один и тот же.
      await c.query(
        `SELECT pg_advisory_xact_lock(hashtext('uklad.seller_invoice:' || uklad.current_org()::text))`,
      );
      const live = await c.query(
        `SELECT 1 FROM uklad.seller_invoices
         WHERE org_id = uklad.current_org() AND warehouse_ref = $1 AND partner_ref = $2
           AND period = $3 AND cancelled_at IS NULL`,
        [b.warehouse, b.partner, b.period],
      );
      if (live.rowCount) return { status: 409, error: "exists" };
      const { rows: n } = await c.query(
        `SELECT coalesce(max(number), 0) + 1 AS next FROM uklad.seller_invoices
         WHERE org_id = uklad.current_org()`,
      );
      const number = Number(n[0].next);
      const doc = { ...draft, number };
      const { rows } = await c.query(
        `INSERT INTO uklad.seller_invoices
           (org_id, number, warehouse_ref, partner_ref, period, doc, total_kopecks, issued_by)
         VALUES (uklad.current_org(), $1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [number, b.warehouse, b.partner, b.period, doc, doc.totalKopecks, ctx.memberId],
      );
      await logAction(c, log, {
        action: "invoice.issue",
        warehouse: b.warehouse,
        target: b.partner,
        details: { number, period: b.period, totalKopecks: doc.totalKopecks },
      });
      return { status: 200, row: rows[0] };
    });
    if (out === null) return send(res, 401, { ok: false });
    if (out.status !== 200) return send(res, out.status, { ok: false, error: out.error });
    return send(res, 200, { ok: true, invoice: toInvoice(out.row) });
  }

  /** Отметка оплаты или отмены: один раз, только на своём складе. */
  function mark(kind) {
    return async (req, res) => {
      const raw = await readJson(req, res);
      if (!raw) return;
      const b = readMark(raw, kind === "cancel");
      if (!b) return send(res, 400, { ok: false, error: "bad_request" });
      const out = await withSession(req, async (c, ctx) => {
        if (!mayUse(ctx)) return { status: 403 };
        const { rows: found } = await c.query(
          `SELECT * FROM uklad.seller_invoices
           WHERE org_id = uklad.current_org() AND id = $1 FOR UPDATE`,
          [b.id],
        );
        const inv = found[0];
        if (!inv || !(await allowed(c, ctx, inv.warehouse_ref))) {
          return { status: 404, error: "not_found" };
        }
        if (inv.cancelled_at) return { status: 409, error: "cancelled" };
        if (inv.paid_at) return { status: 409, error: "paid" };
        const { rows } =
          kind === "paid"
            ? await c.query(
                `UPDATE uklad.seller_invoices SET paid_at = now(), paid_by = $2
                 WHERE org_id = uklad.current_org() AND id = $1 RETURNING *`,
                [b.id, ctx.memberId],
              )
            : await c.query(
                `UPDATE uklad.seller_invoices
                 SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3
                 WHERE org_id = uklad.current_org() AND id = $1 RETURNING *`,
                [b.id, ctx.memberId, b.reason],
              );
        await logAction(c, log, {
          action: kind === "paid" ? "invoice.paid" : "invoice.cancel",
          warehouse: inv.warehouse_ref,
          target: inv.partner_ref,
          details: { number: inv.number },
        });
        return { status: 200, row: rows[0] };
      });
      if (out === null) return send(res, 401, { ok: false });
      if (out.status !== 200) return send(res, out.status, { ok: false, error: out.error });
      return send(res, 200, { ok: true, invoice: toInvoice(out.row) });
    };
  }

  /** Продавцу — только его счета на его складе, отменённые тоже: их видно честно. */
  async function mine(req, res) {
    const out = await withSession(req, async (c, ctx) => {
      const p = ctx.accountId ? (await c.query(`SELECT * FROM auth.actor_place()`)).rows[0] : null;
      const seller = typeof p?.partner_ref === "string" ? p.partner_ref : null;
      if (!seller) return { status: 403 };
      const { rows: snap } = await c.query(
        `SELECT data FROM uklad.cabinet_snapshots WHERE org_id = uklad.current_org()`,
      );
      const wh = snap[0] ? placeRef(await withWarehouses(c, snap[0].data), p.warehouse_ref) : null;
      if (!wh) return { status: 200, rows: [] };
      const { rows } = await c.query(
        `SELECT * FROM uklad.seller_invoices
         WHERE org_id = uklad.current_org() AND warehouse_ref = $1 AND partner_ref = $2
         ORDER BY number DESC LIMIT 500`,
        [wh, seller],
      );
      return { status: 200, rows };
    });
    if (out === null) return send(res, 401, { ok: false });
    if (out.status !== 200) return send(res, out.status, { ok: false });
    return send(res, 200, { ok: true, invoices: out.rows.map(toInvoice) });
  }

  const routes = {
    "GET /api/cabinet/seller-invoices": list,
    "GET /api/cabinet/seller-bills": bills,
    "POST /api/cabinet/seller-invoices": issue,
    "POST /api/cabinet/seller-invoices/paid": mark("paid"),
    "POST /api/cabinet/seller-invoices/cancel": mark("cancel"),
    "GET /api/seller/invoices": mine,
  };

  async function handle(req, res, url) {
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return false;
    try {
      await route(req, res, url);
    } catch (err) {
      // Отказ продавцу на чужой маршрут (`SellerForbidden`) — 403, а не сбой.
      if (err.httpStatus) {
        if (!res.headersSent) send(res, err.httpStatus, { ok: false });
        return true;
      }
      // Гонка двух вкладок мимо замка или правка выставленного — отказ, а не сбой.
      if (err.code === "23505" || err.code === "UK002") {
        if (!res.headersSent) send(res, 409, { ok: false, error: "exists" });
        return true;
      }
      log.error("[uklad] сбой счёта продавцу:", err.message);
      if (!res.headersSent) send(res, 500, { ok: false });
    }
    return true;
  }

  return { handle };
}

module.exports = { readIssue, readMark, createSellerInvoices };
