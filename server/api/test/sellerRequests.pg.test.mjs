// Заявка продавца на отгрузку через сервер (п. 2.1а «До запуска»).
//
// «Как сломать» до кода: чужой товар, товар другого склада, плохое
// количество, повтор с тем же ключом, ключ чужой заявки, больше свободного,
// повтор номера заказа площадки, склад вместо продавца. Здесь — на настоящем
// Postgres. Без PG_ADMIN_URL тест пропускается.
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
  const { createSellerRequests } = require("../src/cabinet/sellerRequests.js");
  const { createSellerJournal } = require("../src/cabinet/sellerJournal.js");
  db = await helpers.setupDb();
  const cfg = { publicUrl: ORIGIN, allowedOrigins: [ORIGIN], trustProxy: true };
  const quiet = { error() {}, warn() {} };
  const mail = { sendTo: async (m) => void sent.push(m) };
  const auth = createAuth({ pool: db.pool, cfg, send, readBody, log: quiet, mail });
  const team = createTeam({ auth, cfg, send, log: quiet });
  const snapshot = createSnapshot({ auth, send, log: quiet });
  const requests = createSellerRequests({ auth, send, log: quiet });
  const journal = createSellerJournal({ auth, send, log: quiet });
  cookieName = auth.cookieName;
  const cabinet = {
    handle: async (req, res, url) =>
      (await auth.handle(req, res, url)) ||
      (await team.handle(req, res, url)) ||
      (await snapshot.handle(req, res, url)) ||
      (await requests.handle(req, res, url)) ||
      (await journal.handle(req, res, url)),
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

/** Два склада, два продавца. На складе A: 10 мыла Ромашки, 5 шампуня Лютика. */
function cabinet() {
  const wh = (id, name) => ({
    id,
    name,
    floors: [{ id: `fl-${id}`, name: "Этаж 1", modules: [] }],
    staff: [],
    partners: [
      { id: "ptr-r", name: "Ромашка" },
      { id: "ptr-l", name: "Лютик" },
    ],
  });
  return {
    warehouse: wh("wh-a", "Складская 5"),
    otherWarehouses: [wh("wh-b", "Промзона 2")],
    activeFloorId: "fl-wh-a",
    products: [
      { id: "p-r", name: "Мыло", sku: "R-1", warehouseId: "wh-a", partnerId: "ptr-r" },
      { id: "p-l", name: "Шампунь", sku: "L-1", warehouseId: "wh-a", partnerId: "ptr-l" },
      { id: "p-rb", name: "Мыло Б", sku: "R-2", warehouseId: "wh-b", partnerId: "ptr-r" },
    ],
    placements: {},
    boxes: [
      { id: "box-1", lines: [{ productId: "p-r", qty: 10 }] },
      { id: "box-2", lines: [{ productId: "p-l", qty: 5 }] },
    ],
    requests: [
      {
        id: "req-ozon",
        productId: "p-r",
        qty: 1,
        source: "ozon",
        externalId: "OZ-77",
        status: "shipped",
        createdAt: 1,
        updatedAt: 1,
      },
    ],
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

const KEY = "k-0001-aaaa";

test(
  "продавец заводит заявку только на свой товар и в пределах свободного",
  { skip: SKIP },
  async () => {
    const boss = await owner("boss-requests@example.com", "10.6.0.1");
    await writeCabinet(boss, cabinet());
    const romashka = await invite(boss, "romashka-r@example.com", "ptr-r");
    const lyutik = await invite(boss, "lyutik-r@example.com", "ptr-l");
    const ask = (who, body) => post("/api/requests", { ...who, body });
    const one = (productId, qty, key = KEY) => ({ key, items: [{ productId, qty }] });

    // Плохое тело — 400 до всякой базы.
    for (const qty of [0, -5, 1.5, 2_000_000, "3"]) {
      assert.equal((await ask(romashka, one("p-r", qty))).status, 400, `qty ${qty}`);
    }
    assert.equal((await ask(romashka, one("p-r", 1, "short"))).status, 400);
    assert.equal((await ask(romashka, { key: KEY, items: [] })).status, 400);

    // Чужой товар и свой товар другого склада для продавца не существуют.
    assert.equal((await ask(romashka, one("p-l", 1, "k-other-0001"))).json.error, "not_found");
    assert.equal((await ask(romashka, one("p-rb", 1, "k-other-0002"))).json.error, "not_found");

    // Больше свободного — отказ с числом свободного.
    const big = await ask(romashka, one("p-r", 11, "k-big-00001"));
    assert.equal(big.status, 409);
    assert.deepEqual([big.json.error, big.json.free], ["short", 10]);

    // Своё: статус и поля склада из тела не берутся.
    const made = await ask(romashka, {
      ...one("p-r", 3),
      note: "  Коледино ",
      status: "done",
      pickedQty: 3,
      warehouseId: "wh-b",
    });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    const [r] = made.json.requests;
    assert.deepEqual(
      [r.productId, r.qty, r.status, r.by, r.note, r.pickedQty],
      ["p-r", 3, "new", "seller", "Коледино", undefined],
    );
    // Кто из людей продавца завёл — в заявке.
    assert.equal(typeof r.byMember, "string");

    // Повтор с тем же ключом — те же заявки, второй не заводится.
    const again = await ask(romashka, one("p-r", 3));
    assert.equal(again.status, 200);
    assert.equal(again.json.duplicate, true);
    assert.equal(again.json.requests[0].id, r.id);
    // Тот же ключ у другого продавца чужую заявку не отдаёт.
    const stolen = await ask(lyutik, one("p-l", 1));
    assert.deepEqual([stolen.status, stolen.json.error], [409, "key_taken"]);

    // Склад видит одну заявку продавца, на своём складе; свободного стало 7.
    const all = (await snap(boss)).data.requests.filter((x) => x.by === "seller");
    assert.deepEqual(
      all.map((x) => [x.id, x.qty]),
      [[r.id, 3]],
    );
    const over = await ask(romashka, one("p-r", 8, "k-over-0001"));
    assert.deepEqual([over.json.error, over.json.free], ["short", 7]);

    // Номер заказа площадки, который уже был заявкой, второй раз не заводится.
    const dup = await ask(romashka, {
      ...one("p-r", 1, "k-ozon-0001"),
      source: "ozon",
      externalId: "oz-77",
    });
    assert.deepEqual([dup.status, dup.json.error], [409, "duplicate_order"]);
    // Тот же номер у другого продавца — его заказ, не «уже есть».
    const hers = await ask(lyutik, {
      ...one("p-l", 1, "k-ozon-0002"),
      source: "ozon",
      externalId: "OZ-77",
    });
    assert.equal(hers.status, 200, JSON.stringify(hers.json));

    // Продавец видит свою заявку в своём кабинете, Лютик — нет.
    const mine = (await snap(romashka)).data.requests.map((x) => x.id);
    assert.ok(mine.includes(r.id));
    assert.ok(!(await snap(lyutik)).data.requests.some((x) => x.id === r.id));

    // Склад этим маршрутом не пишет: у него правка кабинета.
    assert.equal((await ask(boss, one("p-r", 1, "k-boss-0001"))).status, 403);

    // Частота: не больше 30 заявок в минуту на человека, дальше 429.
    const codes = [];
    for (let i = 0; i < 31; i++) {
      const key = `k-rate-${String(i).padStart(4, "0")}`;
      codes.push((await ask(lyutik, one("p-l", 1, key))).status);
    }
    assert.equal(codes.at(-1), 429);
  },
);

test("продавец отменяет только свою новую заявку", { skip: SKIP }, async () => {
  const boss = await owner("boss-cancel@example.com", "10.6.1.1");
  const data = cabinet();
  data.requests.push(
    { id: "req-wh", productId: "p-r", qty: 1, status: "new", createdAt: 1, updatedAt: 1 },
    {
      id: "req-going",
      productId: "p-r",
      qty: 2,
      by: "seller",
      status: "in_progress",
      pickedQty: 1,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "req-gone",
      productId: "p-r",
      qty: 1,
      by: "seller",
      status: "shipped",
      shipmentId: "sh-1",
      createdAt: 1,
      updatedAt: 1,
    },
  );
  await writeCabinet(boss, data);
  const romashka = await invite(boss, "romashka-c@example.com", "ptr-r");
  const lyutik = await invite(boss, "lyutik-c@example.com", "ptr-l");
  const cancel = (who, id) => post("/api/requests/cancel", { ...who, body: { id } });

  const made = await post("/api/requests", {
    ...romashka,
    body: { key: "k-cancel-0001", items: [{ productId: "p-r", qty: 2 }] },
  });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const id = made.json.requests[0].id;

  // Чужой продавец заявку не видит и не отменит; склад этим маршрутом — тоже.
  assert.equal((await cancel(lyutik, id)).status, 404);
  assert.equal((await cancel(boss, id)).status, 403);
  // Заведённую складом и уехавшую продавец не отменяет; начатую сборщиком —
  // отменяет, как площадка (Кирилл 05.12): собранное остаётся в таре.
  assert.equal((await cancel(romashka, "req-wh")).json.error, "not_yours");
  assert.equal((await cancel(romashka, "req-gone")).json.error, "shipped");
  const going = await cancel(romashka, "req-going");
  assert.equal(going.status, 200, JSON.stringify(going.json));
  assert.deepEqual([going.json.request.status, going.json.request.pickedQty], ["cancelled", 1]);
  assert.equal((await cancel(romashka, "../x")).status, 400);

  const done = await cancel(romashka, id);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.request.status, "cancelled");
  // Повтор — тот же ответ, не ошибка.
  assert.equal((await cancel(romashka, id)).status, 200);
  const seen = (await snap(boss)).data.requests.find((x) => x.id === id);
  assert.deepEqual([seen.status, typeof seen.cancelledBy], ["cancelled", "string"]);
});

test(
  "продавец сообщает «Везу товар»: только свой товар, повтор не задваивает",
  { skip: SKIP },
  async () => {
    const boss = await owner("boss-supply@example.com", "10.6.2.1");
    await writeCabinet(boss, cabinet());
    const romashka = await invite(boss, "romashka-s@example.com", "ptr-r");
    const lyutik = await invite(boss, "lyutik-s@example.com", "ptr-l");
    const bring = (who, body) => post("/api/supplies", { ...who, body });
    const body = {
      key: "k-supply-0001",
      title: " Партия 1 ",
      items: [{ productId: "p-r", qty: 40 }],
      status: "closed",
      crossDock: true,
    };

    assert.equal(
      (await bring(romashka, { ...body, items: [{ productId: "p-r", qty: 0 }] })).status,
      400,
    );
    const foreign = await bring(romashka, {
      ...body,
      key: "k-supply-0002",
      items: [{ productId: "p-l", qty: 1 }],
    });
    assert.deepEqual([foreign.status, foreign.json.error], [404, "not_found"]);

    const made = await bring(romashka, body);
    assert.equal(made.status, 200, JSON.stringify(made.json));
    const s = made.json.supply;
    assert.deepEqual(
      [s.status, s.by, s.title, s.crossDock, s.lines[0].expectedQty, s.lines[0].receivedQty],
      ["pending", "seller", "Партия 1", undefined, 40, 0],
    );
    const again = await bring(romashka, body);
    assert.deepEqual([again.status, again.json.duplicate, again.json.supply.id], [200, true, s.id]);
    assert.equal(
      (await bring(lyutik, { ...body, items: [{ productId: "p-l", qty: 1 }] })).json.error,
      "key_taken",
    );

    // Склад видит одну поставку продавца; Лютик — нет.
    const at = (await snap(boss)).data.expectedShipments.filter((x) => x.by === "seller");
    assert.deepEqual(
      at.map((x) => x.id),
      [s.id],
    );
    assert.ok(!(await snap(lyutik)).data.expectedShipments.some((x) => x.id === s.id));
    assert.equal((await bring(boss, { ...body, key: "k-supply-0003" })).status, 403);
  },
);

test("продавец пишет складу только в свою переписку", { skip: SKIP }, async () => {
  const boss = await owner("boss-chat@example.com", "10.6.0.4");
  await writeCabinet(boss, {
    ...cabinet(),
    chats: {
      "ptr-r": [{ id: "m-r", from: "warehouse", text: "Здравствуйте", at: 1 }],
      "ptr-l": [{ id: "m-l", from: "warehouse", text: "Лютику: тариф", at: 2 }],
    },
  });
  const romashka = await invite(boss, "romashka-chat@example.com", "ptr-r");
  const colleague = await invite(boss, "romashka-chat2@example.com", "ptr-r");
  const lyutik = await invite(boss, "lyutik-chat@example.com", "ptr-l");
  const say = (who, path, body) => post(`/api/seller-chat/${path}`, { ...who, body });

  // В своей копии — только своя переписка.
  assert.deepEqual(Object.keys((await snap(romashka)).data.chats), ["ptr-r"]);

  // Плохое тело — 400: без ключа, пустой текст, чужой вид темы.
  assert.equal((await say(romashka, "send", { text: "a" })).status, 400);
  assert.equal((await say(romashka, "send", { key: KEY, text: "   " })).status, 400);
  const badTopic = { key: KEY, text: "a", topic: { kind: "zzz" } };
  assert.equal((await say(romashka, "send", badTopic)).status, 400);

  // Ответ на сообщение чужой переписки и тема по чужому товару — «нет такого».
  const reply = await say(romashka, "send", { key: "k-chat-0001", text: "a", replyTo: "m-l" });
  assert.deepEqual([reply.status, reply.json.error], [404, "not_found"]);
  const topic = { kind: "product", productId: "p-l" };
  const foreign = await say(romashka, "send", { key: "k-chat-0002", text: "a", topic });
  assert.equal(foreign.json.error, "not_found");
  // Тема по чужой заявке — тоже «нет такого».
  const byReq = { kind: "request", refId: "req-ozon-lyutik" };
  const notMine = await say(romashka, "send", { key: "k-chat-0003", text: "a", topic: byReq });
  assert.equal(notMine.json.error, "not_found");

  // Своё: автор — продавец из сессии, партнёр — из сессии, а не из тела.
  const sent1 = await say(romashka, "send", {
    key: KEY,
    text: " Когда приёмка? ",
    replyTo: "m-r",
    from: "warehouse",
    partnerId: "ptr-l",
  });
  assert.equal(sent1.status, 200, JSON.stringify(sent1.json));
  const m = sent1.json.message;
  assert.deepEqual(
    [m.from, m.text, m.replyTo, m.byMember],
    ["seller", "Когда приёмка?", "m-r", undefined],
  );
  // Повтор с тем же ключом — то же сообщение.
  const again = await say(romashka, "send", { key: KEY, text: "Когда приёмка?" });
  assert.deepEqual([again.json.duplicate, again.json.message.id], [true, m.id]);

  // Чужое не правится и не удаляется: ни склада, ни коллеги продавца.
  for (const [who, id] of [
    [romashka, "m-r"],
    [colleague, m.id],
  ]) {
    const r = await say(who, "edit", { id, text: "подмена" });
    assert.deepEqual([r.status, r.json.error], [409, "not_yours"]);
  }
  assert.equal((await say(lyutik, "delete", { id: m.id })).json.error, "not_found");

  // Своё правится и удаляется; удалённое больше не правится.
  assert.equal((await say(romashka, "edit", { id: m.id, text: "Во сколько?" })).status, 200);
  assert.equal((await say(romashka, "delete", { id: m.id })).status, 200);
  const late = await say(romashka, "edit", { id: m.id, text: "ещё" });
  assert.deepEqual([late.status, late.json.error], [409, "deleted"]);

  // Прочитано — только входящее своей переписки.
  assert.equal((await say(romashka, "read", {})).json.marked, 1);
  assert.equal((await say(romashka, "read", {})).json.marked, 0);

  // Склад видит у себя: своё прочитано, сообщение продавца удалено, Лютик не тронут.
  const chats = (await snap(boss)).data.chats;
  assert.equal(typeof chats["ptr-r"][0].readAt, "number");
  const mine = chats["ptr-r"][1];
  assert.deepEqual([mine.from, mine.text, typeof mine.deletedAt], ["seller", "", "number"]);
  assert.equal(typeof mine.byMember, "string");
  assert.deepEqual(chats["ptr-l"], [
    { id: "m-l", from: "warehouse", text: "Лютику: тариф", at: 2 },
  ]);
  // Отметка, кто из людей писал, продавцу не приходит.
  const seen = (await snap(colleague)).data.chats["ptr-r"];
  assert.ok(seen.every((x) => !("byMember" in x)));

  // Склад этим маршрутом не пишет: у него правка кабинета.
  assert.equal((await say(boss, "send", { key: "k-boss-0002", text: "a" })).status, 403);
});

test("продавец видит историю только своего товара и без людей склада", { skip: SKIP }, async () => {
  const boss = await owner("boss-journal@example.com", "10.6.0.5");
  await writeCabinet(boss, cabinet());
  const romashka = await invite(boss, "romashka-j@example.com", "ptr-r");
  const member = (
    await db.root.query(
      `SELECT id FROM uklad.members WHERE org_id = $1 ORDER BY created_at LIMIT 1`,
      [boss.org],
    )
  ).rows[0].id;
  const desk = (
    await db.root.query(
      `INSERT INTO auth.desk_sessions (token_hash, org_id, device_ref, name, created_by, expires_at)
       VALUES (decode(repeat('ab', 32), 'hex'), $1, 'dev-1', 'ТСД Петрова', $2, now() + interval '1 day')
       RETURNING id`,
      [boss.org, member],
    )
  ).rows[0].id;
  const t0 = Date.now() - 3_600_000;
  const put = (key, kind, status, body, i) =>
    db.root.query(
      `INSERT INTO uklad.desk_ops (org_id, op_key, desk_id, kind, body, status, staff_ref,
                                   warehouse_ref, happened_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'stf-petrov', 'wh-a', $7)`,
      [boss.org, key, desk, kind, JSON.stringify(body), status, new Date(t0 + i * 60_000)],
    );
  const cell = { floorId: "fl-wh-a", moduleId: "m1", shelfIndex: 0, cellIndex: 2 };
  await put("key-sj-0001", "recv_place", "applied", { productId: "p-r", qty: 10, cell }, 1);
  await put("key-sj-0002", "recv_place", "applied", { productId: "p-l", qty: 5, cell }, 2);
  await put("key-sj-0003", "recv_place", "flagged", { productId: "p-r", qty: 99, cell }, 3);
  await put(
    "key-sj-0004",
    "pack_event",
    "applied",
    {
      type: "pack_done",
      toteId: "t-1",
      lines: [
        { productId: "p-r", qty: 2 },
        { productId: "p-l", qty: 7 },
      ],
    },
    4,
  );
  const story = (who, q) => call("GET", `/api/seller/journal?${q}`, who);

  // Чужой товар, свой товар другого склада и плохой запрос.
  assert.deepEqual([(await story(romashka, "product=p-l")).json.error], ["not_found"]);
  assert.equal((await story(romashka, "product=p-rb")).status, 404);
  assert.equal((await story(romashka, "product=../x")).status, 400);
  assert.equal((await story(romashka, "product=p-r&before=abc")).status, 400);

  const r = await story(romashka, "product=p-r");
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const desks = r.json.entries.filter((e) => e.step !== "cabinet");
  // Принятое — со штуками и ячейкой, отклонённое — нет, общая тара — без чужих штук.
  assert.deepEqual(
    desks.map((e) => [e.kind, e.refs.qty]),
    [
      ["pack_event", undefined],
      ["recv_place", 10],
    ],
  );
  const text = JSON.stringify(r.json);
  for (const leak of ["stf-petrov", "ТСД Петрова", "dev-1", "t-1", '"qty":7', '"qty":99']) {
    assert.ok(!text.includes(leak), leak);
  }
  // Правка остатка складом — только движения этого товара, без человека.
  const edits = r.json.entries.filter((e) => e.step === "cabinet");
  assert.ok(edits.length > 0);
  for (const e of edits) {
    assert.ok(e.moves.length > 0);
    assert.ok(e.moves.every((m) => m.productId === "p-r" && typeof m.delta === "number"));
    assert.ok(!("member" in e) && e.staffRef === null);
  }
  assert.ok(!text.includes("boss-journal"));
  // Ни имени, ни id людей склада — даже внутри id строки правки.
  const { rows: people } = await db.root.query(`SELECT id FROM uklad.members WHERE org_id = $1`, [
    boss.org,
  ]);
  for (const p of people) assert.ok(!text.includes(p.id), "id человека склада");

  // Склад этим маршрутом не ходит: у него свой журнал.
  assert.equal((await story(boss, "product=p-r")).status, 403);
});
