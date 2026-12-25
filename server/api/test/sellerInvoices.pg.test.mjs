// Счёт и акт продавцу через сервер (миграция 080).
//
// «Как сломать» до кода: две вкладки выставляют один месяц, счёт за текущий
// месяц, услуга без цены, нет реквизитов, продавец выставляет сам или видит
// чужой счёт, отмена оплаченного, повторное использование номера, строки или
// сумма из браузера, работа ушла в архив и выпала из счёта, данные поменялись,
// пока окно было открыто. Здесь — на настоящем Postgres. Без PG_ADMIN_URL тест пропускается.
/* global process, fetch, setTimeout */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import http from "node:http";

const require = createRequire(import.meta.url);
const SKIP = !process.env.PG_ADMIN_URL && "нет PG_ADMIN_URL";

const ORIGIN = "https://u-klad.ru";
const PW = "очень-длинный-пароль";
let db, server, base, cookieName;
const sent = [];

before(async () => {
  if (SKIP) return;
  const helpers = await import("../../db/test/helpers.js");
  const { createApp, send, readBody } = require("../src/server.js");
  const { createAuth } = require("../src/cabinet/auth.js");
  const { createTeam } = require("../src/cabinet/team.js");
  const { createSnapshot } = require("../src/cabinet/snapshot.js");
  const { createSellerInvoices } = require("../src/cabinet/sellerInvoices.js");
  db = await helpers.setupDb();
  const cfg = { publicUrl: ORIGIN, allowedOrigins: [ORIGIN], trustProxy: true };
  const quiet = { error() {}, warn() {} };
  const mail = { sendTo: async (m) => void sent.push(m) };
  const auth = createAuth({ pool: db.pool, cfg, send, readBody, log: quiet, mail });
  const team = createTeam({ auth, cfg, send, log: quiet });
  const snapshot = createSnapshot({ auth, send, log: quiet });
  const invoices = createSellerInvoices({ auth, send, log: quiet });
  cookieName = auth.cookieName;
  const cabinet = {
    handle: async (req, res, url) =>
      (await auth.handle(req, res, url)) ||
      (await team.handle(req, res, url)) ||
      (await snapshot.handle(req, res, url)) ||
      (await invoices.handle(req, res, url)),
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

async function call(method, path, { body, cookie, org, ip = "10.0.6.1" } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      Origin: ORIGIN,
      "X-Forwarded-For": ip,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: `${cookieName}=${cookie}` } : {}),
      ...(org ? { "X-Uklad-Org": org } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null), res };
}
const post = (path, o) => call("POST", path, o);
const cookieOf = (res) =>
  new RegExp(`${cookieName}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];

async function lastMail(to) {
  for (let i = 0; i < 50; i++) {
    const m = sent.findLast((x) => x.to === to);
    if (m) return m;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`письма для ${to} нет`);
}
const tokenIn = (mail) => /#invite=([A-Za-z0-9_-]{43})/.exec(mail.text)[1];

async function owner(email, ip) {
  const body = { email, password: PW, kind: "warehouse", consent: true };
  assert.equal((await post("/api/auth/register", { body, ip })).status, 202);
  const code = /^(\d{6})/.exec((await lastMail(email)).subject)[1];
  const r = await post("/api/auth/verify", { body: { email, code }, ip });
  return { cookie: cookieOf(r.res), org: r.json.orgId, ip };
}

async function invite(boss, email, partnerRef) {
  await post("/api/team/invite", {
    ...boss,
    body: { email, warehouseRef: "wh-a", partnerRef },
  });
  const token = tokenIn(await lastMail(email));
  const acc = await post("/api/auth/invite/accept", {
    body: { token, password: PW, consent: true },
    ip: boss.ip,
  });
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  return { cookie: cookieOf(acc.res), org: acc.json.orgId, ip: boss.ip };
}

const snap = async (who) => (await call("GET", "/api/cabinet/snapshot", who)).json?.snapshot;

const ACCOUNT = {
  type: "company",
  name: "Иван",
  org: "ООО Склад",
  inn: "7700000000",
  bik: "044525225",
  bankName: "Банк",
  bankAccount: "40702810000000000000",
  vatRate: 22,
  signerName: "Иванов И. И.",
  signerTitle: "Директор",
};

function cabinet(account = ACCOUNT) {
  return {
    account,
    warehouse: {
      id: "wh-a",
      name: "Складская 5",
      floors: [{ id: "fl-a", name: "Этаж 1", modules: [] }],
      staff: [],
      partners: [
        { id: "ptr-r", name: "Ромашка", legalName: "ООО Ромашка", inn: "5000000001" },
        { id: "ptr-l", name: "Лютик", legalName: "ООО Лютик", inn: "5000000002" },
        { id: "ptr-n", name: "Без ИНН" },
      ],
    },
    activeFloorId: "fl-a",
    products: [],
    placements: {},
    boxes: [],
  };
}

async function writeCabinet(who, data) {
  const cur = await snap(who);
  const r = await post("/api/cabinet/snapshot", {
    ...who,
    body: { version: cur?.version ?? 0, format: 8, data },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
}

const JAN = Date.UTC(2026, 0, 10, 9);
const task = (id, kind, qty, partnerId, doneAt = JAN) => ({
  id,
  kind,
  qty,
  partnerId,
  status: "done",
  createdAt: doneAt,
  doneAt,
});

/** Услуги января: задания (часть — в архиве) и сутки хранения, цены — с нуля. */
async function seedWork(who) {
  await writeCabinet(who, {
    ...cabinet(),
    serviceSettings: { enabled: {}, prices: {} },
    tasks: [
      task("t-1", "marking", 3, "ptr-r"),
      task("t-2", "marking", 4, "ptr-r", JAN + 86_400_000),
      task("t-3", "marking", 1, "ptr-l"),
      task("t-n", "marking", 1, "ptr-n"),
      // Чужой месяц в январский счёт не попадает.
      task("t-feb", "marking", 100, "ptr-r", Date.UTC(2026, 0, 31, 21)),
      task("t-p", "returns", 1, "ptr-l", Date.UTC(2025, 11, 5)),
    ],
  });
  // Прошлую цену через кабинет не поставить (`servicePrices.js`) — кладём в базу.
  await db.root.query(
    `UPDATE uklad.cabinet_records SET data = $2
     WHERE org_id = $1 AND domain = 'warehouseSettings' AND ref = 'serviceSettings'`,
    [
      who.org,
      {
        id: "serviceSettings",
        value: { enabled: {}, prices: { marking: 10.5, storage_box: 2 } },
      },
    ],
  );
  await db.root.query(
    `UPDATE uklad.cabinet_records SET archived_at = now()
     WHERE org_id = $1 AND domain = 'tasks' AND ref = 't-1'`,
    [who.org],
  );
  await db.root.query(
    `INSERT INTO uklad.storage_days (org_id, warehouse_ref, day, partner_ref, pallets, boxes)
     VALUES ($1, 'wh-a', '2026-01-30', 'ptr-r', 0, 5), ($1, 'wh-a', '2026-02-01', 'ptr-r', 0, 0)`,
    [who.org],
  );
}

// Ромашка: 7 × 10,50 маркировка + 2 суток × 5 коробов × 2 ₽; Лютик: 1 × 10,50.
const ROMASHKA = 7350 + 2000;
const LYUTIK = 1050;
const ask = (partner, period = "2026-01", total = ROMASHKA) => ({
  warehouse: "wh-a",
  partner,
  period,
  total,
});

test(
  "счёт: закрытый месяц, свои суммы, один живой, отмена без повтора номера",
  { skip: SKIP },
  async () => {
    const boss = await owner("boss-invoices@example.com", "10.8.0.1");
    await seedWork(boss);
    const romashka = await invite(boss, "romashka-i@example.com", "ptr-r");
    const lyutik = await invite(boss, "lyutik-i@example.com", "ptr-l");
    const issue = (who, body) => post("/api/cabinet/seller-invoices", { ...who, body });

    // Продавец счёт не выставляет и чужие маршруты не видит.
    assert.equal((await issue(romashka, ask("ptr-r"))).status, 403);
    assert.equal(
      (await call("GET", "/api/cabinet/seller-invoices?warehouse=wh-a", romashka)).status,
      403,
    );

    // Текущий месяц открыт; без цены и на ноль — отказ; продавец без ИНН — отказ.
    const month = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 7);
    assert.equal((await issue(boss, ask("ptr-r", month))).json.error, "period_open");
    // Возвраты без цены — отказ, а не ноль; в марте работы не было.
    assert.equal((await issue(boss, ask("ptr-l", "2025-12"))).json.error, "unpriced");
    assert.equal((await issue(boss, ask("ptr-r", "2025-03", 0))).json.error, "empty");
    assert.equal((await issue(boss, ask("ptr-n"))).json.error, "customer_requisites");
    assert.equal((await issue(boss, ask("ptr-x"))).json.error, "not_found");

    // Услуги месяца — те же строки, что уйдут в счёт; продавцу маршрут закрыт.
    const path = "/api/cabinet/seller-bills?warehouse=wh-a&period=2026-01";
    assert.equal((await call("GET", path, romashka)).status, 403);
    const bills = (await call("GET", path, boss)).json.bills;
    assert.deepEqual(
      bills.map((x) => x.partnerId),
      ["ptr-r", "ptr-l", "ptr-n"],
    );
    // Сумма не та, что видел человек, — отказ; свои строки сервер не берёт.
    assert.equal((await issue(boss, ask("ptr-r", "2026-01", 1))).json.error, "changed");
    const forged = { ...ask("ptr-r", "2026-01", 100), lines: [{ name: "x", qty: 1, price: 1 }] };
    assert.equal((await issue(boss, forged)).json.error, "changed");

    // Выставлен: номер 1, строки (архив и хранение тоже), суммы — сервера, реквизиты и НДС — из кабинета.
    const first = await issue(boss, ask("ptr-r"));
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const inv = first.json.invoice;
    assert.equal(inv.number, 1);
    assert.equal(inv.totalKopecks, ROMASHKA);
    assert.deepEqual(
      inv.doc.lines.map((l) => [l.name, l.unit, l.qty, l.amountKopecks, l.days]),
      [
        [
          "Хранение короба",
          "box_day",
          10,
          2000,
          [
            { day: "2026-01-30", qty: 5 },
            { day: "2026-01-31", qty: 5 },
          ],
        ],
        [
          "Маркировка штрихкодом",
          "unit",
          7,
          7350,
          [
            { day: "2026-01-10", qty: 3 },
            { day: "2026-01-11", qty: 4 },
          ],
        ],
      ],
    );
    assert.equal(inv.doc.vatRate, 22);
    assert.equal(inv.doc.executor.bank.account, "40702810000000000000");
    assert.equal(inv.doc.customer.name, "ООО Ромашка");
    assert.equal(inv.doc.signer.name, "Иванов И. И.");

    // Второй за тот же месяц — отказ, другой продавец — следующий номер.
    assert.equal((await issue(boss, ask("ptr-r"))).json.error, "exists");
    const second = await issue(boss, ask("ptr-l", "2026-01", LYUTIK));
    assert.equal(second.json.invoice.number, 2);

    // Реквизиты сменили после выставления — счёт прежний.
    await db.root.query(
      `UPDATE uklad.cabinet_records
       SET data = jsonb_set(data, '{value,bankAccount}', '"40702810999999999999"')
       WHERE org_id = $1 AND domain = 'companySettings' AND ref = 'account'`,
      [boss.org],
    );
    const listed = await call("GET", "/api/cabinet/seller-invoices?warehouse=wh-a", boss);
    const kept = listed.json.invoices.find((x) => x.id === inv.id);
    assert.equal(kept.doc.executor.bank.account, "40702810000000000000");

    // Продавец видит только свои.
    const mine = await call("GET", "/api/seller/invoices", romashka);
    assert.deepEqual(
      mine.json.invoices.map((x) => x.partnerId),
      ["ptr-r"],
    );
    const theirs = await call("GET", "/api/seller/invoices", lyutik);
    assert.deepEqual(
      theirs.json.invoices.map((x) => x.number),
      [2],
    );

    // Отмена — с причиной; новый счёт за месяц — новый номер, старый остаётся.
    const mark = (path, body) => post(`/api/cabinet/seller-invoices/${path}`, { ...boss, body });
    assert.equal((await mark("cancel", { id: inv.id })).status, 400);
    assert.equal((await mark("cancel", { id: inv.id, reason: "опечатка в цене" })).status, 200);
    assert.equal((await mark("paid", { id: inv.id })).json.error, "cancelled");
    const again = await issue(boss, ask("ptr-r"));
    assert.equal(again.json.invoice.number, 3);
    assert.equal(again.json.invoice.doc.executor.bank.account, "40702810999999999999");

    // Оплаченный не отменить; оплату второй раз не отметить.
    assert.equal((await mark("paid", { id: again.json.invoice.id })).status, 200);
    assert.equal((await mark("paid", { id: again.json.invoice.id })).json.error, "paid");
    const late = await mark("cancel", { id: again.json.invoice.id, reason: "передумали" });
    assert.equal(late.json.error, "paid");
  },
);

test("без реквизитов склада счёт не выставить", { skip: SKIP }, async () => {
  const boss = await owner("boss-noreq@example.com", "10.8.0.2");
  await writeCabinet(boss, cabinet({ type: "company", name: "Иван", org: "ООО Склад" }));
  const r = await post("/api/cabinet/seller-invoices", { ...boss, body: ask("ptr-r") });
  assert.equal(r.json.error, "requisites");
});
