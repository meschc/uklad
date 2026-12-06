/**
 * Ярлык площадки на столе упаковки (шаг 6 `docs/domain/fbs.md`).
 *
 *   POST /api/desk/platform-label — { requestId } → { mime, file } (PDF, base64)
 *
 * Без ярлыка площадки посылку FBS не примут. Ярлык дают только после
 * «собран» (#222): Ozon — для «Ожидает отгрузки» (новым способом, см.
 * `ozonLabel`), Маркет — для
 * `READY_TO_SHIP`, WB — для задания в поставке (`confirm`). Стол сам ключ площадки не видит: сервер находит
 * подключение заявки (площадка, партнёр товара, склад стола), расшифровывает
 * ключ и спрашивает ярлык. Запрос к площадке — вне транзакции.
 *
 * Чужое не отдаётся: заявка — со склада этого стола (`deskPlace`), собранная,
 * не отменённая, заказ площадки; подключение — этой компании (RLS) и того же
 * партнёра. Номер заказа в путь не подставляется — только в тело (Ozon) или
 * цифрами (Маркет). На ярлыке имя получателя и город, поэтому его дают только
 * при человеке за столом с правом на упаковку — как операции упаковки
 * (`deskOps.js`); стол без человека получает 409 `no_staff`.
 */
/* global require, module, setTimeout, URL, AbortSignal, Buffer */
/* eslint-disable @typescript-eslint/no-require-imports */
const { allowed, askPlatform } = require("./connectors");
const { createSealer } = require("./secretBox");
const { deskPlace } = require("./deskPlace");
const { warehousesOf } = require("./viewerPlace");
const { may, loadDeskPerms } = require("./deskPerms");
const { loadCabinet } = require("./snapshot");
const { createRateLimit } = require("../rateLimit");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Запрос ярлыка к площадке для номера заказа или `null`. `file(data)` достаёт
 * ярлык из ответа, `mime` — что это: Ozon и Маркет отдают PDF, WB — картинку
 * (PDF у WB нет; PNG 58×40 мм — лента стола).
 */
const pdfFile = (data) => data?.file;
const LABEL = {
  // Запасной путь Ozon: с 02.11.2026 объявлен отключённым, основной — `ozonLabel`.
  ozon: (externalId) => ({
    method: "POST",
    path: "/v2/posting/fbs/package-label",
    body: { posting_number: [externalId] },
  }),
  // Стикер WB — только для задания в поставке (`confirm`), см. `assembleWb`.
  wildberries: (externalId) =>
    // До 15 цифр: номер уходит числом, длиннее Number(...) округлит.
    /^\d{1,15}$/.test(externalId)
      ? {
          method: "POST",
          path: "/api/v3/orders/stickers",
          qs: "?type=png&width=58&height=40",
          body: { orders: [Number(externalId)] },
          mime: "image/png",
          file: (data) => {
            const st = list(data?.stickers).find((x) => String(x?.orderId) === externalId);
            return st?.file;
          },
        }
      : null,
  "yandex-market": (externalId) =>
    /^\d{1,20}$/.test(externalId)
      ? { method: "GET", path: `/v2/campaigns/{campaignId}/orders/${externalId}/delivery/labels` }
      : null,
};

/**
 * Ярлык Ozon новым способом (с 05.10.2026 этикетка scanit, старый
 * `/v2/posting/fbs/package-label` Ozon объявил отключённым с 02.11.2026):
 *   1. `/v3/posting/fbs/package-label/create` — задание, Ozon отдаёт по
 *      заданию на каждый размер: `small_label` (58×40, лента стола) и
 *      `big_label`; берём маленький, нет его — первый;
 *   2. `/v2/posting/fbs/package-label/get` — статус задания, пока не появится
 *      `file_url`; ждём не дольше `OZON_WAIT_MS`, дальше стол повторит сам;
 *   3. файл по `file_url` — без ключа Ozon, только https и только с доменов
 *      Ozon и его хранилища (`FILE_HOSTS`), без переадресаций, только PDF,
 *      не больше 5 МБ (читаем потоком).
 * Возвращает `{ ok: true, file }` или `{ ok: false, error, detail?, pending? }`.
 * `ask(call)` — запрос к Ozon от имени подключения (`askPlatform`).
 */
const OZON_CREATE = "/v3/posting/fbs/package-label/create";
const OZON_GET = "/v2/posting/fbs/package-label/get";
const OZON_WAIT_MS = 12_000;
const OZON_POLL_MS = 1_500;
// Файлы Ozon — его CDN и хранилище Яндекс Облака; остальные сервисы облака
// (функции, сайты в бакетах) — нет.
const FILE_HOSTS = ["ozon.ru", "ozone.ru", "ozonusercontent.com"];
const FILE_HOSTS_EXACT = ["storage.yandexcloud.net"];
const MAX_FILE = 5 * 1024 * 1024;
const FAILED = new Set(["error", "failed", "cancelled", "canceled"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Задание маленького ярлыка (58×40) или первое, если маленького нет. */
function pickTask(data) {
  const tasks = list(data?.tasks ?? data?.result?.tasks).filter(
    (t) => isObject(t) && Number.isSafeInteger(t.task_id) && t.task_id > 0,
  );
  return tasks.find((t) => t.task_type === "small_label") ?? tasks[0] ?? null;
}

/** Ссылка на файл ярлыка годится: https, без логина и порта, домен Ozon. */
function fileUrlOk(raw) {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  const ok =
    FILE_HOSTS_EXACT.includes(host) || FILE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  return ok ? u.href : null;
}

/** Тело ответа не больше `max` байт, читая поток: без content-length не копим лишнее. */
async function readUpTo(res, max) {
  if (!res.body) return null;
  const parts = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > max) return null;
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}

/** PDF по ссылке Ozon в base64 или `null`. Ждём не дольше 10 с: стол ждёт ответа. */
async function downloadPdf(url, fetchImpl, log) {
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/pdf" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    if (Number(res.headers.get("content-length") ?? 0) > MAX_FILE) return null;
    const buf = await readUpTo(res, MAX_FILE);
    if (!buf || buf.subarray(0, 4).toString("latin1") !== "%PDF") return null;
    return buf.toString("base64");
  } catch (err) {
    log.error("[uklad] ярлык Ozon: файл не скачался", err.name);
    return null;
  }
}

async function ozonLabel({ ask, externalId, fetchImpl, log, wait = sleep, waitMs = OZON_WAIT_MS }) {
  const made = await ask({
    method: "POST",
    path: OZON_CREATE,
    body: { posting_numbers: [externalId] },
  });
  if (!made.ok) return made;
  const task = pickTask(made.data);
  if (!task) return { ok: false, error: "upstream" };
  for (let waited = 0; ; waited += OZON_POLL_MS) {
    const got = await ask({ method: "POST", path: OZON_GET, body: { task_id: task.task_id } });
    if (!got.ok) return got;
    const d = isObject(got.data) ? got.data : {};
    const code = String(d.status?.code ?? "").toLowerCase();
    const url = fileUrlOk(d.file_url);
    if (url) {
      const file = await downloadPdf(url, fetchImpl, log);
      return file ? { ok: true, file } : { ok: false, error: "upstream" };
    }
    if (d.file_url) {
      log.error("[uklad] ярлык Ozon: чужая ссылка на файл");
      return { ok: false, error: "upstream" };
    }
    if (FAILED.has(code) || d.error?.code || d.error?.message) {
      const why = list(d.status?.unprinted_postings)[0]?.message ?? d.error?.message ?? "";
      return { ok: false, error: "upstream", detail: String(why).slice(0, 200) };
    }
    // Ещё готовится: стол покажет «подождите минуту» и повторит.
    if (waited + OZON_POLL_MS > waitMs) return { ok: false, error: "upstream", pending: true };
    await wait(OZON_POLL_MS);
  }
}

/**
 * Подключение заявки: та же площадка, тот же партнёр, склад стола. Без склада
 * (до миграции 050) — только когда склад у компании один: ключ другого склада
 * столу не положен (Кирилл 22.11).
 */
function connectionFor(rows, partnerId, warehouseRef, single = false) {
  const fit = rows.filter((r) => {
    const p = isObject(r.params) ? r.params : {};
    return (
      (p.partnerId ?? null) === partnerId &&
      (p.warehouseId ? p.warehouseId === warehouseRef : single)
    );
  });
  return fit.length === 1 ? fit[0] : null;
}

// То же право, что у операций упаковки (`OP_PERM` в `deskOps.js`).
const PACK_PERM = "packing.do";

function createLabelRoutes({
  withDesk,
  deskHash,
  readJson,
  send,
  gone,
  limited,
  log,
  secretKey,
  fetchImpl,
  wait = sleep,
}) {
  const sealer = createSealer(secretKey);
  // Ярлык — раз на посылку; перепечатка и «ещё не готов» — с запасом.
  const perDesk = createRateLimit({ capacity: 20, refillPerMinute: 20 });

  async function platformLabel(req, res) {
    const b = await readJson(req, res, 1024);
    if (!b) return;
    if (typeof b.requestId !== "string" || b.requestId.length > 100)
      return send(res, 400, { ok: false, error: "bad_input" });
    if (!sealer) return send(res, 503, { ok: false, error: "not_configured" });
    const out = await withDesk(req, async (c, d) => {
      if (!perDesk.take(d.deskId)) return { limited: true };
      // Кто за столом сейчас (смена не истекла) и может ли он упаковывать.
      const { rows: at } = await c.query(`SELECT staff_ref FROM auth.desk_staff_times($1)`, [
        deskHash(req),
      ]);
      const staffRef = at[0]?.staff_ref;
      if (!may({ perms: await loadDeskPerms(c, [staffRef]) }, staffRef, PACK_PERM))
        return { error: "no_staff", status: 409 };
      // Заявки лежат строками (ADR 0010) — снимок целиком, как у стола.
      const { rows: snap } = await c.query(
        `SELECT data FROM uklad.cabinet_snapshots WHERE org_id = uklad.current_org()`,
      );
      const full = snap[0] ? await loadCabinet(c, snap[0].data) : null;
      const place = full ? deskPlace(full, d.deviceRef) : null;
      if (!place) return { error: "desk_warehouse", status: 409 };
      const r = list(place.data.requests).find((x) => isObject(x) && x.id === b.requestId);
      const make = r && LABEL[r.source];
      if (!make || !r.externalId) return { error: "not_marketplace", status: 404 };
      if (r.status !== "done" && r.status !== "shipped")
        return { error: "not_picked", status: 409 };
      const product = list(place.data.products).find((p) => isObject(p) && p.id === r.productId);
      const partnerId = typeof product?.partnerId === "string" ? product.partnerId : null;
      const { rows } = await c.query(
        `SELECT id, params, secret FROM uklad.connector_accounts
         WHERE system = $1 AND deleted_at IS NULL`,
        [r.source],
      );
      const account = connectionFor(rows, partnerId, place.ref, warehousesOf(full).length === 1);
      if (!account) return { error: "no_connection", status: 404 };
      return { orgId: d.orgId, system: r.source, externalId: String(r.externalId), account };
    });
    if (!out) return gone(res);
    if (out.limited) return limited(res);
    if (out.error) return send(res, out.status, { ok: false, error: out.error });
    const ask = LABEL[out.system](out.externalId);
    if (!ask || !allowed(out.system, ask.method, ask.path, "server"))
      return send(res, 404, { ok: false, error: "not_marketplace" });
    let key;
    try {
      key = sealer.open(out.account.secret, `${out.orgId}:${out.account.id}`);
    } catch {
      log.error("[uklad] ярлык: ключ не расшифровался", out.account.id);
      return send(res, 500, { ok: false, error: "key" });
    }
    const params = isObject(out.account.params) ? out.account.params : {};
    const askThis = (call) =>
      allowed(out.system, call.method, call.path, "server")
        ? askPlatform(
            { system: out.system, key, params, log, fetchImpl },
            { ...call, qs: call.qs ?? "" },
          )
        : { ok: false, error: "upstream" };
    const { mime = "application/pdf", file: fileOf = pdfFile, ...call } = ask;
    if (out.system === "ozon") {
      const fresh = await ozonLabel({
        ask: askThis,
        externalId: out.externalId,
        fetchImpl,
        log,
        wait,
      });
      if (fresh.ok) return send(res, 200, { ok: true, mime, file: fresh.file });
      // Ещё готовится — ждать, а не стучаться в отключённый старый способ.
      if (fresh.pending) return send(res, 502, { ok: false, error: "upstream", detail: "" });
      const old = await askThis(call);
      const file = old.ok ? fileOf(old.data) : null;
      if (typeof file === "string" && file) return send(res, 200, { ok: true, mime, file });
      return send(res, 502, { ok: false, error: fresh.error, detail: fresh.detail ?? "" });
    }
    const got = await askThis(call);
    if (!got.ok) {
      // Чаще всего — «ещё не собран» на площадке: стол предложит повторить.
      return send(res, 502, { ok: false, error: got.error, detail: got.detail ?? "" });
    }
    const file = fileOf(got.data);
    // Стикера нет — чаще всего задание ещё не в поставке WB: повторить позже.
    if (typeof file !== "string" || !file) return send(res, 502, { ok: false, error: "upstream" });
    return send(res, 200, { ok: true, mime, file });
  }

  return { "POST /api/desk/platform-label": platformLabel };
}

module.exports = { createLabelRoutes, connectionFor, LABEL, ozonLabel, fileUrlOk };
