/**
 * Счёт и акт продавцу (миграция 080, cab-billing, Кирилл 25.12).
 *
 *   GET  /api/cabinet/seller-invoices?warehouse=<id>  — счета склада (руководителю)
 *   POST /api/cabinet/seller-invoices                 — выставить: { warehouse, partner, period, lines }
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
 *   · суммы — строка = количество × цена в копейках, итого и НДС — сумма
 *     строк. Присланные браузером суммы не читаются вовсе.
 * Строки (что, сколько, почём) считает отчёт услуг в браузере по ценам в
 * момент операций (`src/lib/operations.ts`): правила счёта живут там. Их
 * присылает тот, кто и так назначает цены, — подделать счёт ему незачем, а
 * продавец сюда не пускается.
 *
 * Отказы: месяц открыт (`period_open`), услуга без цены (`unpriced`), нечего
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

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Строк в счёте: услуг в каталоге меньше, а у одной услуги строк — по ценам месяца. */
const MAX_LINES = 200;
const MAX_NAME = 200;
const MAX_UNIT = 40;
const MAX_REASON = 500;
/** Количество и цена строки — с запасом выше любого склада. */
const MAX_QTY = 10_000_000;
const MAX_PRICE = 10_000_000;
/** Ставки НДС 2026: 22 % общая, 5 и 7 % — для упрощёнки. Иначе — без НДС. */
const VAT_RATES = new Set([5, 7, 22]);
const MSK_MS = 3 * 3_600_000;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Месяц «сейчас» по Москве — «2026-12». */
const mskMonth = (ms) => new Date(ms + MSK_MS).toISOString().slice(0, 7);

/** Цена строки: число, `null` (цены нет) или `undefined` (битая форма). */
function readPrice(v) {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX_PRICE) return undefined;
  return v;
}

/** Тело «выставить» → `{ warehouse, partner, period, lines }` или `null` (400). */
function readIssue(b) {
  if (!isObject(b)) return null;
  const { warehouse, partner, period, lines } = b;
  if (typeof warehouse !== "string" || !ID_RE.test(warehouse)) return null;
  if (typeof partner !== "string" || !ID_RE.test(partner)) return null;
  if (typeof period !== "string" || !PERIOD_RE.test(period)) return null;
  if (!Array.isArray(lines) || lines.length > MAX_LINES) return null;
  const out = [];
  for (const l of lines) {
    if (!isObject(l)) return null;
    const name = text(l.name, MAX_NAME);
    if (!name) return null;
    if (typeof l.qty !== "number" || !Number.isFinite(l.qty) || l.qty <= 0 || l.qty > MAX_QTY) {
      return null;
    }
    // Цены нет — строка всё равно приходит: отказ `unpriced`, а не тихий ноль.
    const price = readPrice(l.price);
    if (price === undefined) return null;
    out.push({ name, unit: text(l.unit, MAX_UNIT), qty: l.qty, price });
  }
  return { warehouse, partner, period, lines: out };
}

/** Тело «оплачен» / «отменить» → `{ id, reason? }` или `null` (400). */
function readMark(b, withReason) {
  if (!isObject(b) || typeof b.id !== "string" || !UUID_RE.test(b.id)) return null;
  if (!withReason) return { id: b.id };
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (!reason || reason.length > MAX_REASON) return null;
  return { id: b.id, reason };
}

/** Строки со ставкой → суммы в копейках. Отказ — строкой-ключом. */
function priceLines(lines, vatRate) {
  if (lines.some((l) => l.price === null)) return "unpriced";
  const priced = lines.map((l) => {
    const priceKopecks = Math.round(l.price * 100);
    return {
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      priceKopecks,
      amountKopecks: Math.round(l.qty * priceKopecks),
    };
  });
  const total = priced.reduce((s, l) => s + l.amountKopecks, 0);
  if (total <= 0) return "empty";
  // НДС «в том числе»: цены услуг склад назначает с налогом.
  const vat = vatRate ? Math.round((total * vatRate) / (100 + vatRate)) : 0;
  return { lines: priced, totalKopecks: total, vatKopecks: vat };
}

/** Реквизиты склада из кабинета: `null` — для счёта не хватает. */
function executorOf(account) {
  const a = isObject(account) ? account : {};
  const s = (k) => text(a[k], 300);
  const name = s("org") || s("name");
  if (!name || !s("inn") || !s("bik") || !s("bankAccount") || !s("bankName")) return null;
  return {
    name,
    inn: s("inn"),
    kpp: s("kpp") || undefined,
    ogrn: s("ogrn") || undefined,
    legalAddress: s("legalAddress") || undefined,
    bank: {
      bik: s("bik"),
      name: s("bankName"),
      correspondentAccount: s("correspondentAccount") || undefined,
      account: s("bankAccount"),
    },
  };
}

/** Заказчик — продавец склада: юрлицо и ИНН обязательны. */
function customerOf(partner) {
  if (!isObject(partner)) return null;
  const s = (k) => text(partner[k], 300);
  const name = s("legalName") || s("name");
  if (!name || !s("inn")) return null;
  return {
    name,
    inn: s("inn"),
    kpp: s("kpp") || undefined,
    ogrn: s("ogrn") || undefined,
    legalAddress: s("legalAddress") || undefined,
  };
}

/** Ставка и подписант из кабинета: «без НДС» и «без подписанта» — по умолчанию. */
function termsOf(account) {
  const a = isObject(account) ? account : {};
  const vatRate = VAT_RATES.has(a.vatRate) ? a.vatRate : null;
  const name = text(a.signerName, 120);
  const signer = name ? { name, title: text(a.signerTitle, 120) || undefined } : null;
  return { vatRate, signer };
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

  async function issue(req, res) {
    const raw = await readJson(req, res);
    if (!raw) return;
    const b = readIssue(raw);
    if (!b) return send(res, 400, { ok: false, error: "bad_request" });
    if (b.period >= mskMonth(now())) return send(res, 409, { ok: false, error: "period_open" });
    const out = await withSession(req, async (c, ctx) => {
      if (!mayUse(ctx) || !(await allowed(c, ctx, b.warehouse))) return { status: 403 };
      const view = focusWarehouse(await cabinetOf(c), b.warehouse);
      if (!view) return { status: 404, error: "not_found" };
      const partners = Array.isArray(view.warehouse.partners) ? view.warehouse.partners : [];
      const partner = partners.find((p) => isObject(p) && p.id === b.partner);
      if (!partner) return { status: 404, error: "not_found" };
      const executor = executorOf(view.account);
      if (!executor) return { status: 409, error: "requisites" };
      const customer = customerOf(partner);
      if (!customer) return { status: 409, error: "customer_requisites" };
      const { vatRate, signer } = termsOf(view.account);
      const priced = priceLines(b.lines, vatRate);
      if (typeof priced === "string") return { status: 409, error: priced };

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
      const doc = {
        v: 1,
        number,
        period: b.period,
        warehouse: { name: text(view.warehouse.name, 200) },
        executor,
        customer,
        vatRate,
        signer,
        ...priced,
      };
      const { rows } = await c.query(
        `INSERT INTO uklad.seller_invoices
           (org_id, number, warehouse_ref, partner_ref, period, doc, total_kopecks, issued_by)
         VALUES (uklad.current_org(), $1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [number, b.warehouse, b.partner, b.period, doc, priced.totalKopecks, ctx.memberId],
      );
      await logAction(c, log, {
        action: "invoice.issue",
        warehouse: b.warehouse,
        target: b.partner,
        details: { number, period: b.period, totalKopecks: priced.totalKopecks },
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

module.exports = {
  createSellerInvoices,
  readIssue,
  readMark,
  priceLines,
  executorOf,
  customerOf,
  termsOf,
  mskMonth,
};
