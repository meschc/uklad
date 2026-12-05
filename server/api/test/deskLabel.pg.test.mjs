// Ярлык площадки на столе упаковки (`deskLabel.js`) на настоящем Postgres:
// стол получает PDF ярлыка своей собранной заявки, ключ площадки не видит;
// несобранное, не заказ площадки и чужое — отказ; отказ площадки — с причиной.
// Без PG_ADMIN_URL тест пропускается.
/* global process, fetch, setTimeout, Buffer, Response */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import http from "node:http";

const require = createRequire(import.meta.url);
const SKIP = !process.env.PG_ADMIN_URL && "нет PG_ADMIN_URL";

const ORIGIN = "https://u-klad.ru";
const PW = "очень-длинный-пароль";
const PDF = Buffer.from("%PDF-1.4 ярлык");
let db, server, base, cookieName, deskCookieName;
const sent = [];
const hits = [];
let reply = null;

before(async () => {
  if (SKIP) return;
  const helpers = await import("../../db/test/helpers.js");
  const { createApp, send, readBody } = require("../src/server.js");
  const { createAuth } = require("../src/cabinet/auth.js");
  const { createSnapshot } = require("../src/cabinet/snapshot.js");
  const { createDesks } = require("../src/cabinet/desks.js");
  const { createConnectors } = require("../src/cabinet/connectors.js");
  const { createDeskBadges } = require("../src/cabinet/deskBadges.js");
  db = await helpers.setupDb();
  const cfg = { publicUrl: ORIGIN, allowedOrigins: [ORIGIN], trustProxy: true };
  const quiet = { error() {}, warn() {} };
  const mail = { sendTo: async (m) => void sent.push(m) };
  const auth = createAuth({ pool: db.pool, cfg, send, readBody, log: quiet, mail });
  const snapshot = createSnapshot({ auth, send, log: quiet });
  const badges = createDeskBadges({ auth, send, log: quiet });
  const secretKey = Buffer.alloc(32, 9);
  const fetchImpl = async (u, o) => {
    hits.push({ u, h: o.headers, body: o.body });
    if (reply)
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "content-type": "application/json" },
      });
    // Ozon новым способом: задание → готово, ссылка на файл → PDF.
    const json = (body) =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    if (u.endsWith("/v3/posting/fbs/package-label/create"))
      return json({ tasks: [{ task_id: 7, task_type: "small_label" }] });
    if (u.endsWith("/v2/posting/fbs/package-label/get"))
      return json({ status: { code: "completed" }, file_url: "https://cdn1.ozone.ru/l/7.pdf" });
    return new Response(PDF, { headers: { "content-type": "application/pdf" } });
  };
  const desks = createDesks({ auth, cfg, send, log: quiet, secretKey, fetchImpl });
  const conn = createConnectors({ auth, send, log: quiet, secretKey, fetchImpl });
  cookieName = auth.cookieName;
  deskCookieName = desks.cookieName;
  const cabinet = {
    handle: async (req, res, url) =>
      (await desks.handle(req, res, url)) ||
      (await auth.handle(req, res, url)) ||
      (await snapshot.handle(req, res, url)) ||
      (await badges.handle(req, res, url)) ||
      (await conn.handle(req, res, url)),
  };
  server = http.createServer(
    createApp({
      cfg: { ...cfg, rateCapacity: 500, ratePerMinute: 500 },
      db: {},
      mail: {},
      cabinet,
      log: quiet,
    }),
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (SKIP) return;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await db.teardown();
});

async function call(path, { body, cookie, desk, org, ip = "10.0.7.1" } = {}) {
  const res = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: ORIGIN,
      "X-Forwarded-For": ip,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: `${cookieName}=${cookie}` } : {}),
      ...(desk ? { Cookie: `${deskCookieName}=${desk}` } : {}),
      ...(org ? { "X-Uklad-Org": org } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    json: await res.json().catch(() => null),
    cookies: res.headers.getSetCookie(),
  };
}

const tokenOf = (cookies, name) =>
  new RegExp(`^${name}=([^;]*)`).exec(cookies.find((c) => c.startsWith(`${name}=`)) ?? "")?.[1];

async function owner(email, ip) {
  const body = { email, password: PW, kind: "warehouse", consent: true };
  assert.equal((await call("/api/auth/register", { body, ip })).status, 202);
  let code;
  for (let i = 0; i < 50 && !code; i++) {
    const m = sent.findLast((x) => x.to === email);
    if (m) code = /^(\d{6})/.exec(m.subject)[1];
    else await new Promise((r) => setTimeout(r, 10));
  }
  const r = await call("/api/auth/verify", { body: { email, code }, ip });
  return { cookie: tokenOf(r.cookies, cookieName), org: r.json.orgId };
}

const req = (id, over) => ({ id, productId: "pr1", qty: 1, createdAt: 1, updatedAt: 1, ...over });
const cabinet = () => ({
  warehouse: {
    id: "wh_a",
    name: "Склад",
    staff: [{ id: "stf-ivan", name: "Иван", role: "Упаковщик", hourlyRate: 300 }],
    partners: [{ id: "p1", name: "ИП Иванов" }],
  },
  devices: [{ id: "dev-a", name: "Стол", station: "pack", createdAt: 1 }],
  products: [{ id: "pr1", sku: "A-1", name: "Кружка", partnerId: "p1" }],
  boxes: [],
  outboundBoxes: [],
  staffEvents: [],
  requests: [
    req("r-oz", { source: "ozon", externalId: "123-1", status: "done" }),
    req("r-new", { source: "ozon", externalId: "123-2", status: "new" }),
    req("r-own", { status: "done", note: "Тула" }),
    req("r-wb", { source: "wildberries", externalId: "777", status: "done" }),
  ],
});

const label = (desk, requestId) => call("/api/desk/platform-label", { desk, body: { requestId } });

test("живой: стол получает ярлык площадки своей собранной заявки", { skip: SKIP }, async () => {
  const a = await owner("label-a@sklad.ru", "10.0.7.2");
  const w = await call("/api/cabinet/snapshot", {
    ...a,
    body: { version: 0, format: 8, data: cabinet() },
  });
  assert.equal(w.status, 200, JSON.stringify(w.json));
  const d = await call("/api/cabinet/desks", { ...a, body: { deviceRef: "dev-a", name: "Стол" } });
  assert.equal(d.status, 200, JSON.stringify(d.json));
  const desk = tokenOf(d.cookies, deskCookieName);
  // Браузер, на котором открыли стол, стал столом: руководитель входит заново.
  const r = await call("/api/auth/login", {
    body: { email: "label-a@sklad.ru", password: PW },
    ip: "10.0.7.9",
  });
  a.cookie = tokenOf(r.cookies, cookieName);

  // За столом никого: на ярлыке имя и город получателя — не отдаём.
  const empty = await label(desk, "r-oz");
  assert.deepEqual([empty.status, empty.json.error], [409, "no_staff"]);
  const ivan = (await call("/api/cabinet/badges/issue", { ...a, body: { staffRef: "stf-ivan" } }))
    .json.code;
  const at = await call("/api/cabinet/badges/check", { desk, body: { code: ivan } });
  assert.equal(at.status, 200, JSON.stringify(at.json));

  // Подключения ещё нет — ярлыка нет, а не чужой ключ.
  assert.deepEqual([(await label(desk, "r-oz")).status], [404]);

  const save = await call("/api/connectors/save", {
    ...a,
    body: { system: "ozon", label: "Иванов", token: "OZ-SECRET", clientId: "42", partnerId: "p1" },
  });
  assert.equal(save.status, 200, JSON.stringify(save.json));

  const ok = await label(desk, "r-oz");
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.mime, "application/pdf");
  assert.deepEqual(Buffer.from(ok.json.file, "base64"), PDF);
  // Новый способ: задание, его статус, файл по ссылке — уже без ключа Ozon.
  const [made, task, file] = hits.slice(-3);
  assert.equal(made.u, "https://api-seller.ozon.ru/v3/posting/fbs/package-label/create");
  assert.deepEqual(JSON.parse(made.body), { posting_numbers: ["123-1"] });
  assert.equal(made.h["Api-Key"], "OZ-SECRET");
  assert.deepEqual(JSON.parse(task.body), { task_id: 7 });
  assert.equal(file.u, "https://cdn1.ozone.ru/l/7.pdf");
  assert.ok(!JSON.stringify(file.h).includes("OZ-SECRET"));
  assert.ok(!JSON.stringify(ok.json).includes("OZ-SECRET"));

  // Несобранное, не заказ площадки, нет такой заявки — отказ без запроса площадке.
  const before = hits.length;
  assert.deepEqual([(await label(desk, "r-new")).json.error], ["not_picked"]);
  assert.deepEqual([(await label(desk, "r-own")).json.error], ["not_marketplace"]);
  assert.equal((await label(desk, "нет-такой")).status, 404);
  assert.equal(hits.length, before);

  // Площадка отказала (ещё не «собран») — причина доходит до стола.
  reply = { status: 400, body: { message: "POSTING_NOT_AWAITING_DELIVER" } };
  const no = await label(desk, "r-oz");
  assert.deepEqual([no.status, no.json.detail], [502, "POSTING_NOT_AWAITING_DELIVER"]);
  reply = null;

  // WB: стикер картинкой из JSON-ответа, номер — числом в теле.
  const wbSave = await call("/api/connectors/save", {
    ...a,
    body: { system: "wildberries", label: "Иванов WB", token: "WB-SECRET", partnerId: "p1" },
  });
  assert.equal(wbSave.status, 200, JSON.stringify(wbSave.json));
  reply = { status: 200, body: { stickers: [{ orderId: 777, file: "iVBORw0K" }] } };
  const wb = await label(desk, "r-wb");
  reply = null;
  assert.deepEqual([wb.status, wb.json.mime, wb.json.file], [200, "image/png", "iVBORw0K"]);
  const wbHit = hits.at(-1);
  assert.equal(
    wbHit.u,
    "https://marketplace-api.wildberries.ru/api/v3/orders/stickers?type=png&width=58&height=40",
  );
  assert.deepEqual(JSON.parse(wbHit.body), { orders: [777] });
  assert.equal(wbHit.h.Authorization, "WB-SECRET");

  // Кабинет руководителя этот маршрут не обслуживает: он только для стола.
  const boss = await call("/api/desk/platform-label", { ...a, body: { requestId: "r-oz" } });
  assert.notEqual(boss.status, 200);
});
