// Сквозная матрица прав: роль × объект × маршрут (п. 2.7 «До запуска»).
//
// Весь кабинет на настоящем Postgres (`stand.mjs`), мир с метками — в
// `roleWorld.mjs`: компания А — два склада со всеми ролями, компания Б —
// отдельно. Ответ, где метка видна не тому, кому положено, — дыра. Тот же мир
// проходит в браузере `e2e/server/roles.spec.ts`.
// Без PG_ADMIN_URL тест пропускается.
/* global process */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStand } from "./stand.mjs";
import { buildWorld, SEES, MARKS } from "./roleWorld.mjs";

const SKIP = !process.env.PG_ADMIN_URL && "нет PG_ADMIN_URL";

let stand, call, post, snap;

before(async () => {
  if (SKIP) return;
  stand = await startStand({ origin: "https://u-klad.ru" });
  ({ call, post, snap } = stand);
});

after(async () => {
  if (SKIP) return;
  await stand.stop();
});

let W;
/** Мир один на файл: две компании, все роли, метки во всех доменах. */
const world = () => (W ??= buildWorld(stand));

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
