// Сквозная матрица прав: роль × объект × маршрут (п. 2.7 «До запуска»).
//
// Весь кабинет, как в `server.js`, на настоящем Postgres. Компания А — два
// склада: на первом владелец, начальник, старший смены, старший участка,
// кладовщик и продавец; на втором — свой начальник. Компания Б — отдельно.
// В данных второго склада и компании Б — метки `MARKW2` и `MARKB`: ответ,
// где метка видна не тому, кому положено, — дыра.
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
let db, server, base, cookieName;
const sent = [];

before(async () => {
  if (SKIP) return;
  const helpers = await import("../../db/test/helpers.js");
  const { createApp, send, readBody } = require("../src/server.js");
  const mod = (name) => require(`../src/cabinet/${name}.js`);
  db = await helpers.setupDb();
  const cfg = { publicUrl: ORIGIN, allowedOrigins: [ORIGIN], trustProxy: true };
  const log = { error() {}, warn() {}, log() {} };
  const mail = { sendTo: async (m) => void sent.push(m) };
  const auth = mod("auth").createAuth({ pool: db.pool, cfg, send, readBody, log, mail });
  const secretKey = Buffer.alloc(32, 7);
  const fetchImpl = async () =>
    new Response(JSON.stringify({ orders: [] }), {
      headers: { "content-type": "application/json" },
    });
  const pull = mod("orderPull").createOrderPull({ auth, log, secretKey, fetchImpl });
  const realtime = { notify: async () => {} };
  const admin = require("../src/db.js").openDb(":memory:").raw;
  const limits = mod("planLimits").createPlanLimits({ db: admin, auth, send });
  const parts = [
    limits,
    mod("desks").createDesks({ auth, cfg, send, log, secretKey }),
    auth,
    mod("team").createTeam({
      auth,
      cfg,
      send,
      log,
      limits,
      inviteRate: { capacity: 500, refillPerMinute: 500 },
    }),
    mod("account").createAccount({ pool: db.pool, auth, send, cfg, log }),
    mod("snapshot").createSnapshot({ auth, send, log, limits }),
    mod("journal").createJournal({ auth, send, log }),
    mod("goodsPath").createGoodsPath({ auth, send, log }),
    mod("receivingAnswers").createReceivingAnswers({ auth, send, log }),
    mod("sellerRequests").createSellerRequests({ auth, send, log }),
    mod("sellerJournal").createSellerJournal({ auth, send, log }),
    mod("deskBadges").createDeskBadges({ auth, send, log, limits }),
    mod("company").createCompanyLookup({ auth, send, log, token: undefined }),
    mod("orgName").createOrgName({ auth, send }),
    mod("plan").createPlan({ auth, db: admin, send, log }),
    mod("connectors").createConnectors({ auth, send, log, secretKey, pull, fetchImpl }),
    mod("chat").createChat({ auth, realtime, send, log }),
  ];
  cookieName = auth.cookieName;
  const cabinet = {
    handle: async (req, res, url) => {
      for (const p of parts) if (await p.handle(req, res, url)) return true;
      return false;
    },
  };
  server = http.createServer(
    createApp({
      cfg: { ...cfg, rateCapacity: 5000, ratePerMinute: 5000 },
      db: {},
      mail: {},
      cabinet,
      log,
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

async function call(method, path, { body, cookie, org, ip = "10.9.0.1" } = {}) {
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
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // не JSON — оставим текст
  }
  return { status: res.status, json, text, res };
}
const post = (path, o) => call("POST", path, o);
const cookieOf = (res) =>
  new RegExp(`${cookieName}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];

async function lastMail(to) {
  for (let i = 0; i < 100; i++) {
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
  return { cookie: cookieOf(r.res), org: r.json.orgId, ip, email };
}

async function join(boss, email, body) {
  const inv = await post("/api/team/invite", { ...boss, body: { email, ...body } });
  assert.equal(inv.status, 200, `${email}: ${inv.text}`);
  const token = tokenIn(await lastMail(email));
  const acc = await post("/api/auth/invite/accept", {
    body: { token, password: PW, consent: true },
    ip: boss.ip,
  });
  assert.equal(acc.status, 200, `${email}: ${acc.text}`);
  return { cookie: cookieOf(acc.res), org: acc.json.orgId, ip: boss.ip, email };
}

const wh = (id, name, partners, staff) => ({
  id,
  name,
  floors: [{ id: `fl-${id}`, name: "Этаж 1", modules: [] }],
  staff,
  partners,
});

/**
 * Компания А. Метки: `MARKW1` — первый склад, `MARKW2` — второй, `MARKP` —
 * другой продавец первого склада (не тот, что вошёл), `MARKB` — компания Б.
 */
const cabinetA = () => ({
  warehouse: wh(
    "w1",
    "Склад MARKW1",
    [
      { id: "ptr-r", name: "Ромашка" },
      { id: "ptr-p", name: "Партнёр MARKP" },
    ],
    [{ id: "st-w1", name: "Сотрудник MARKW1" }],
  ),
  otherWarehouses: [
    wh(
      "w2",
      "Склад MARKW2",
      [{ id: "ptr-x", name: "Партнёр MARKW2" }],
      [{ id: "st-w2", name: "Сотрудник MARKW2" }],
    ),
  ],
  activeFloorId: "fl-w1",
  account: { name: "ООО Своё", inn: "7700000000" },
  products: [
    { id: "p1", name: "Мыло", sku: "R-1", warehouseId: "w1", partnerId: "ptr-r" },
    { id: "p3", name: "Товар MARKP", sku: "MARKP-1", warehouseId: "w1", partnerId: "ptr-p" },
    { id: "p2", name: "Товар MARKW2", sku: "MARKW2-1", warehouseId: "w2", partnerId: "ptr-x" },
  ],
  placements: {},
  boxes: [{ id: "box-1", lines: [{ productId: "p1", qty: 5 }] }],
});

const cabinetB = () => ({
  warehouse: wh(
    "wb",
    "Склад MARKB",
    [{ id: "ptr-b", name: "Партнёр MARKB" }],
    [{ id: "st-b", name: "Сотрудник MARKB" }],
  ),
  activeFloorId: "fl-wb",
  account: { name: "ООО MARKB", inn: "7800000000" },
  products: [{ id: "pb", name: "Товар MARKB", sku: "MARKB-1", warehouseId: "wb" }],
  placements: {},
});

const snap = async (who) => (await call("GET", "/api/cabinet/snapshot", who)).json?.snapshot;

async function writeCabinet(who, data) {
  const cur = await snap(who);
  const r = await post("/api/cabinet/snapshot", {
    ...who,
    body: { version: cur?.version ?? 0, format: 8, data },
  });
  assert.equal(r.status, 200, r.text);
}

/** Подключение площадки: метка — в названии. */
async function connector(who, label, warehouseId) {
  const body = { system: "wildberries", label, token: "t-0123456789", warehouseId };
  const r = await post("/api/connectors/save", { ...who, body });
  assert.equal(r.status, 200, r.text);
  return r.json.id;
}

/** Переписка владельца с одним человеком: метка — в названии и сообщении. */
async function conversation(who, memberId, title) {
  const r = await post("/api/chat/conversations", {
    ...who,
    body: { title, memberIds: [memberId] },
  });
  assert.equal(r.status, 201, r.text);
  const { id } = r.json;
  const m = await post("/api/chat/messages", {
    ...who,
    body: { conversationId: id, body: `Текст ${title}` },
  });
  assert.ok(m.status === 200 || m.status === 201, m.text);
  return id;
}

let W;
/** Мир один на файл: две компании, все роли, метки во всех доменах. */
const world = () => (W ??= build());
async function build() {
  const own = await owner("own-a@example.com", "10.9.1.1");
  await writeCabinet(own, cabinetA());
  const team = (await call("GET", "/api/team", own)).json;
  const role = (name, ref) => team.roles.find((r) => r.name === name && r.warehouseRef === ref).id;
  const at = (name, ref = "w1") => ({ roleId: role(name, ref), warehouseRef: ref });
  const people = {
    owner: own,
    chief: await join(own, "chief-a@example.com", at("Начальник склада")),
    shift: await join(own, "shift-a@example.com", at("Старший смены")),
    area: await join(own, "area-a@example.com", at("Старший участка")),
    keeper: await join(own, "keeper-a@example.com", at("Кладовщик / оператор")),
    seller: await join(own, "seller-a@example.com", { warehouseRef: "w1", partnerRef: "ptr-r" }),
    chief2: await join(own, "chief2-a@example.com", at("Начальник склада", "w2")),
  };
  const ownB = await owner("own-b@example.com", "10.9.2.1");
  await writeCabinet(ownB, cabinetB());
  const members = (await call("GET", "/api/team", own)).json.members;
  const memberId = (email) => members.find((m) => m.email === email).id;
  const conn = {
    w1: await connector(own, "Магазин MARKW1", "w1"),
    w2: await connector(own, "Магазин MARKW2", "w2"),
    b: await connector(ownB, "Магазин MARKB"),
  };
  const membersB = (await call("GET", "/api/team", ownB)).json.members;
  const chats = {
    w2: await conversation(own, memberId("chief2-a@example.com"), "MARKW2"),
    b: await conversation(ownB, membersB[0].id, "MARKB"),
  };
  // Правка второго склада его начальником — строки журнала с меткой.
  const v2 = await snap(people.chief2);
  const edited = {
    ...v2.data,
    products: v2.data.products.map((x) => (x.id === "p2" ? { ...x, name: "Товар MARKW2 v2" } : x)),
  };
  const put = await post("/api/cabinet/snapshot", {
    ...people.chief2,
    body: { version: v2.version, format: 8, data: edited },
  });
  assert.equal(put.status, 200, put.text);
  const roleB = (await call("GET", "/api/team", ownB)).json.roles[0].id;
  // Копия кабинета для «загрузить копию» — настоящая, а не пустая.
  const copy = (await snap(own)).data;
  return { people, ownB, memberId, conn, chats, roleB, role, copy };
}

/**
 * Итог прогона по строкам — для отчёта «проверенные сочетания»:
 * `MATRIX_OUT=файл.json` запишет его после тестов.
 */
const report = [];
after(async () => {
  if (process.env.MATRIX_OUT) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(process.env.MATRIX_OUT, JSON.stringify(report, null, 1));
  }
});

/** Какие метки кому видны: остальные — утечка. */
const SEES = {
  owner: ["MARKW1", "MARKW2", "MARKP"],
  chief: ["MARKW1", "MARKP"],
  shift: ["MARKW1", "MARKP"],
  area: ["MARKW1", "MARKP"],
  keeper: ["MARKW1", "MARKP"],
  // Продавец видит свой склад, но не чужого продавца на нём.
  seller: ["MARKW1"],
  chief2: ["MARKW2"],
  ownB: ["MARKB"],
};
const MARKS = ["MARKW1", "MARKW2", "MARKP", "MARKB"];

/** Все маршруты чтения кабинета; у кого нужен склад — с ним. */
const READS = [
  "/api/auth/me",
  "/api/auth/account",
  "/api/cabinet/snapshot",
  "/api/cabinet/snapshot/version",
  "/api/cabinet/history",
  "/api/cabinet/storage?from=2026-01-01&to=2026-12-31&warehouse=w1",
  "/api/cabinet/storage?from=2026-01-01&to=2026-12-31&warehouse=w2",
  "/api/cabinet/inventory?from=2026-01-01&to=2026-12-31",
  "/api/cabinet/journal?warehouse=w1",
  "/api/cabinet/journal?warehouse=w2",
  "/api/cabinet/journal",
  "/api/cabinet/goods-path?warehouse=w2&code=MARKW2-1",
  "/api/cabinet/goods-path?code=MARKW2-1",
  "/api/cabinet/desks/journal?warehouse=w2",
  "/api/cabinet/switch-requests",
  "/api/team",
  "/api/receiving/answers",
  "/api/seller/journal?product=p1",
  "/api/seller/journal?product=p3",
  "/api/seller/journal?product=p2",
  "/api/connectors",
  "/api/chat/conversations",
  "/api/company/plan",
  "/api/company/features",
];

test(
  "чтение: ни одна роль не видит чужой склад, чужого продавца и чужую компанию",
  { skip: SKIP },
  async () => {
    const { people, ownB, chats } = await world();
    const all = { ...people, ownB };
    const leaks = [];
    const fails = [];
    for (const [who, p] of Object.entries(all)) {
      const foreignOrg = who === "ownB" ? people.owner.org : ownB.org;
      for (const path of READS) {
        // Свой запрос и тот же с чужой компанией в заголовке.
        for (const [how, o] of [
          ["", p],
          [" (X-Uklad-Org чужой)", { ...p, org: foreignOrg }],
        ]) {
          const r = await call("GET", path, o);
          report.push({ kind: "read", name: `GET ${path}${how}`, who, status: r.status });
          if (r.status >= 500) fails.push(`${who} ${r.status} GET ${path}${how}`);
          for (const m of MARKS) {
            if (!SEES[who].includes(m) && r.text.includes(m))
              leaks.push(`${who} видит ${m}: GET ${path}${how} → ${r.status}`);
          }
        }
      }
      // Чужая переписка — по прямой ссылке.
      for (const [key, id] of Object.entries(chats)) {
        const r = await call("GET", `/api/chat/messages?conversation=${id}`, p);
        const mine =
          (key === "w2" && ["owner", "chief2"].includes(who)) || (key === "b" && who === "ownB");
        if (!mine && r.text.includes("MARK")) leaks.push(`${who} читает переписку ${key}`);
      }
    }
    assert.deepEqual(fails, [], "сбой вместо отказа");
    assert.deepEqual(leaks, [], "утечки");
  },
);

/** Отказ: нет входа, нет права, нет такого (для этой роли) или чужое. */
const DENY = [401, 403, 404, 409];
const ok = (s) => s >= 200 && s < 300;

/**
 * Запись: кто может (`allow`), остальным — отказ. Тело — функция от мира,
 * чтобы брать настоящие id. `except` — роли, которых строка не касается
 * (отключить чужого — владелец может, проверено в team.pg.test.mjs).
 * `loose` — у кого право есть, допустим и 400 на пустое тело: тест
 * проверяет права, а не разбор.
 */
const WRITES = [
  {
    name: "пригласить на свой склад",
    path: "/api/team/invite",
    body: (w, who) => ({
      email: `inv-${who}@example.com`,
      roleId: w.role("Кладовщик / оператор", "w1"),
      warehouseRef: "w1",
    }),
    allow: ["owner", "chief"],
  },
  {
    name: "пригласить на чужой склад",
    path: "/api/team/invite",
    body: (w, who) => ({
      email: `inv2-${who}@example.com`,
      roleId: w.role("Кладовщик / оператор", "w2"),
      warehouseRef: "w2",
    }),
    allow: ["owner", "chief2"],
  },
  {
    name: "пригласить ролью чужой компании",
    path: "/api/team/invite",
    body: (w, who) => ({ email: `inv3-${who}@example.com`, roleId: w.roleB, warehouseRef: "w1" }),
    allow: [],
    except: ["ownB"],
  },
  {
    name: "сменить роль человеку чужого склада",
    path: "/api/team/role",
    body: (w) => ({
      memberId: w.memberId("chief2-a@example.com"),
      roleId: w.role("Начальник склада", "w2"),
    }),
    allow: ["owner"],
    except: ["chief2"],
  },
  {
    name: "отключить человека чужого склада",
    path: "/api/team/disable",
    body: (w) => ({ memberId: w.memberId("chief2-a@example.com"), disabled: true }),
    allow: [],
    except: ["owner", "chief2"],
  },
  {
    name: "перевести себя на чужой склад",
    path: "/api/team/place",
    body: (w, who, p) => ({ memberId: p.memberId, warehouseRef: "w2" }),
    allow: [],
    except: ["owner", "ownB", "chief2"],
  },
  {
    name: "бейдж сотруднику своего склада",
    path: "/api/cabinet/badges/issue",
    body: () => ({ staffRef: "st-w1" }),
    allow: ["owner", "chief"],
    except: ["ownB"],
  },
  {
    name: "бейдж сотруднику чужого склада",
    path: "/api/cabinet/badges/issue",
    body: () => ({ staffRef: "st-w2" }),
    allow: ["owner", "chief2"],
    except: ["ownB"],
  },
  {
    name: "бейдж сотруднику чужой компании",
    path: "/api/cabinet/badges/issue",
    body: () => ({ staffRef: "st-b" }),
    allow: ["ownB"],
  },
  {
    name: "подключить площадку на свой склад",
    path: "/api/connectors/save",
    body: (w, who) => ({
      system: "wildberries",
      label: `К ${who}`,
      token: "t-1",
      warehouseId: "w1",
    }),
    allow: ["owner", "chief"],
    except: ["ownB"],
  },
  {
    name: "подключить площадку на чужой склад",
    path: "/api/connectors/save",
    body: (w, who) => ({
      system: "wildberries",
      label: `К2 ${who}`,
      token: "t-1",
      warehouseId: "w2",
    }),
    allow: ["owner", "chief2"],
    except: ["ownB"],
  },
  {
    name: "переименовать подключение чужого склада",
    path: "/api/connectors/rename",
    body: (w) => ({ id: w.conn.w2, label: "Чужое" }),
    allow: ["owner", "chief2"],
  },
  {
    name: "удалить подключение чужой компании",
    path: "/api/connectors/delete",
    body: (w) => ({ id: w.conn.b }),
    allow: [],
    except: ["ownB"],
  },
  {
    name: "тариф: попросить другой",
    path: "/api/company/plan/request",
    body: () => ({ tariff: "warehouse" }),
    allow: [],
    // Просьбу владельца проверяет plan.test.js: здесь у админки нет его аккаунта.
    except: ["owner", "ownB"],
  },
  {
    name: "загрузить копию кабинета",
    path: "/api/cabinet/restore",
    body: (w) => ({ format: 8, data: w.copy }),
    allow: ["owner"],
    loose: true,
    // Владелец Б с копией компании А — не про права: копию Б он загрузил бы.
    except: ["ownB"],
  },
  {
    name: "записать кабинет без права «Персонал»",
    path: "/api/cabinet/snapshot",
    body: (w) => ({ version: 99, format: 8, data: w.copy }),
    allow: [],
    except: ["owner", "chief", "chief2", "ownB"],
  },
  {
    name: "заявка продавца на свой товар",
    path: "/api/requests",
    body: (w, who) => ({ key: `k-${who}-0000001`, items: [{ productId: "p1", qty: 1 }] }),
    allow: ["seller"],
  },
  {
    name: "заявка продавца на товар другого продавца",
    path: "/api/requests",
    body: (w, who) => ({ key: `k-${who}-0000002`, items: [{ productId: "p3", qty: 1 }] }),
    allow: [],
  },
  {
    name: "продавец: «Везу товар» по своему товару",
    path: "/api/supplies",
    body: (w, who) => ({ key: `s-${who}-0000001`, items: [{ productId: "p1", qty: 2 }] }),
    allow: ["seller"],
  },
  {
    name: "продавец: «Везу товар» по товару другого продавца",
    path: "/api/supplies",
    body: (w, who) => ({ key: `s-${who}-0000002`, items: [{ productId: "p3", qty: 2 }] }),
    allow: [],
  },
  {
    name: "переписка продавца со складом",
    path: "/api/seller-chat/send",
    body: (w, who) => ({ key: `c-${who}-0000001`, text: "Когда приёмка?" }),
    allow: ["seller"],
  },
  {
    name: "переписка продавца по товару другого продавца",
    path: "/api/seller-chat/send",
    body: (w, who) => ({
      key: `c-${who}-0000002`,
      text: "Про чужой",
      topic: { kind: "product", productId: "p3" },
    }),
    allow: [],
  },
  {
    name: "только изменённое: товары без права «Товары» (импорт с остатками)",
    path: "/api/cabinet/snapshot/changes",
    body: async (w, who, p) => {
      const cur = await snap(p);
      const doc = { ...(cur?.data ?? {}) };
      delete doc.products;
      const products = [
        ...(cur?.data?.products ?? []),
        { id: `imp-${who}`, name: "Импорт", sku: `IMP-${who}`, warehouseId: "w1", openingQty: 9 },
      ];
      return {
        version: cur?.version ?? 1,
        format: 8,
        doc,
        products,
        slots: [],
        upsert: [],
        remove: [],
      };
    },
    allow: [],
    // У кого «Товары» есть, импорт проверяют snapshot.pg.test.mjs и тесты импорта.
    except: ["owner", "chief", "chief2", "ownB"],
  },
  {
    name: "начальник заводит товар на чужой склад",
    path: "/api/cabinet/snapshot",
    body: async (w, who, p) => {
      const cur = await snap(p);
      const products = [
        ...cur.data.products,
        { id: `far-${who}`, name: "Чужой", sku: `FAR-${who}`, warehouseId: "w2" },
      ];
      return { version: cur.version, format: 8, data: { ...cur.data, products } };
    },
    allow: [],
    except: ["owner", "shift", "area", "keeper", "seller", "chief2", "ownB"],
  },
  {
    name: "написать в чужую переписку",
    path: "/api/chat/messages",
    body: (w) => ({ conversationId: w.chats.w2, body: "чужое" }),
    allow: ["owner", "chief2"],
  },
  {
    name: "вписать себя в переписку своей компании, где тебя нет",
    path: "/api/chat/members/add",
    body: (w, who, p) => ({ conversationId: w.chats.w2, memberId: p.memberId }),
    allow: [],
    except: ["owner", "chief2"],
  },
  {
    name: "позвать человека чужой компании в переписку",
    path: "/api/chat/conversations",
    body: (w) => ({ title: "Чужой", memberIds: [w.memberId("chief-a@example.com")] }),
    allow: [],
    except: ["owner", "chief", "shift", "area", "keeper", "seller", "chief2"],
  },
];

test(
  "запись: роль делает только своё, на своём складе и в своей компании",
  { skip: SKIP },
  async () => {
    const w = await world();
    const all = { ...w.people, ownB: w.ownB };
    for (const [who, p] of Object.entries(all)) {
      if (p.memberId) continue;
      const email = who === "ownB" ? w.ownB.email : p.email;
      const list = (await call("GET", "/api/team", who === "ownB" ? w.ownB : w.people.owner)).json;
      p.memberId = list.members.find((m) => m.email === email)?.id;
    }
    const wrong = [];
    for (const row of WRITES) {
      for (const [who, p] of Object.entries(all)) {
        if (row.except?.includes(who)) continue;
        // Свой адрес на каждый запрос: счётчик частоты приглашений — по адресу.
        const ip = `10.9.${WRITES.indexOf(row) + 10}.${Object.keys(all).indexOf(who) + 1}`;
        const r = await post(row.path, { ...p, ip, body: await row.body(w, who, p) });
        const may = row.allow.includes(who);
        const good = may
          ? ok(r.status) || (row.loose && !DENY.includes(r.status) && r.status < 500)
          : DENY.includes(r.status);
        if (!good) wrong.push(`${row.name}: ${who} → ${r.status} ${r.text.slice(0, 90)}`);
        report.push({
          kind: "write",
          name: row.name,
          who,
          status: r.status,
          may: Boolean(may),
          error: r.json?.error,
        });
      }
    }
    assert.deepEqual(wrong, []);
    // Отказ — не только код: на втором складе чужого товара нет.
    const all2 = (await snap(w.people.owner)).data.products;
    assert.deepEqual(
      all2.filter((x) => x.id.startsWith("far-")).map((x) => [x.id, x.warehouseId]),
      [],
    );
  },
);

// Последним: отключает начальника второго склада, остальные тесты он нужен.
test(
  "диалог не закрывается навсегда, когда его единственного участника уволили",
  { skip: SKIP },
  async () => {
    const w = await world();
    const { owner: own, chief2, area } = w.people;
    const made = await post("/api/chat/conversations", {
      ...chief2,
      body: { title: "Один", memberIds: [] },
    });
    assert.equal(made.status, 201, made.text);
    const conv = made.json.id;
    const me = async (p) =>
      (await call("GET", "/api/team", own)).json.members.find((m) => m.email === p.email).id;
    const join = (p, memberId) =>
      post("/api/chat/members/add", { ...p, body: { conversationId: conv, memberId } });
    const areaId = await me(area);
    // Пока участник на месте — сам не войти.
    assert.equal((await join(area, areaId)).status, 404);
    const off = await post("/api/team/disable", {
      ...own,
      body: { memberId: w.memberId(chief2.email), disabled: true },
    });
    assert.equal(off.status, 200, off.text);
    // Ушёл последний: история чужая, старший участка сам не войдёт...
    assert.equal((await join(area, areaId)).status, 404);
    // ...а владелец войдёт и позовёт кого нужно — диалог не потерян.
    assert.equal((await join(own, await me(own))).status, 201);
    assert.equal((await join(own, areaId)).status, 201);
  },
);
