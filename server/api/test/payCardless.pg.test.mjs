// Лазейка в «четырёх глазах» оплаты (узел l-pay-self-guard): руководитель,
// которого позвали без карточки сотрудника, обходил запрет править свою
// ставку, часы и отметки смены — сервер не знал, какая карточка его.
/* global process, structuredClone */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStand } from "./stand.mjs";

const SKIP = !process.env.PG_ADMIN_URL && "нет PG_ADMIN_URL";
let s;
before(async () => {
  if (!SKIP) s = await startStand({ origin: "https://u-klad.ru" });
});
after(async () => {
  if (!SKIP) await s.stop();
});

const START = { id: "e1", staffId: "st-1", type: "shift_start", at: 1000 };
const HOURS = {
  id: "pa1",
  staffId: "st-1",
  kind: "hours",
  amount: 0,
  minutes: 60,
  reason: "работал после смены",
  at: 1,
  createdAt: 1,
};
const cabinet = () => ({
  warehouse: {
    id: "w1",
    name: "Склад",
    floors: [{ id: "fl-1", name: "Этаж 1", modules: [] }],
    staff: [
      { id: "st-1", name: "Олег", role: "Начальник склада", hourlyRate: 400 },
      { id: "st-2", name: "Иван", role: "Кладовщик", hourlyRate: 300 },
    ],
    partners: [],
  },
  activeFloorId: "fl-1",
  products: [],
  placements: {},
  staffEvents: [START],
  payAdjustments: [HOURS],
});

/** Владелец с кабинетом и начальник, позванный без карточки сотрудника. */
async function world(n) {
  const own = await s.owner(`own${n}@pay.ru`, `10.8.${n}.1`);
  await s.writeCabinet(own, cabinet());
  const team = (await s.call("GET", "/api/team", own)).json;
  const roleId = team.roles.find((r) => r.name === "Начальник склада").id;
  const chief = await s.join(own, `chief${n}@pay.ru`, { roleId, warehouseRef: "w1" });
  const memberId = (await s.call("GET", "/api/team", chief)).json.me;
  const link = (who, staffRef) =>
    s.post("/api/team/place", { ...who, body: { memberId, warehouseRef: "w1", staffRef } });
  return { own, chief, link };
}

/** Записать кабинет с правкой `edit` от имени `who` → код ответа. */
async function save(who, edit) {
  const cur = await s.snap(who);
  const data = structuredClone(cur.data);
  edit(data);
  const r = await s.post("/api/cabinet/snapshot", {
    ...who,
    body: { version: cur.version, format: 8, data },
  });
  return r.status;
}
const card = (d, id) => d.warehouse.staff.find((m) => m.id === id);

/** Всё, чем поднимают себе оплату; руководитель без карточки — ни одного. */
const PAY_EDITS = {
  "поднять ставку": (d) => (card(d, "st-1").hourlyRate = 900),
  "снять ставку": (d) => delete card(d, "st-1").hourlyRate,
  "новая карточка сразу со ставкой": (d) =>
    d.warehouse.staff.push({ id: "st-9", name: "Олег", role: "Начальник", hourlyRate: 900 }),
  "добавить часы": (d) => d.payAdjustments.push({ ...HOURS, id: "pa2", minutes: 600 }),
  "изменить часы": (d) => (d.payAdjustments[0].minutes = 600),
  "удалить поправку": (d) => (d.payAdjustments = []),
  "закрыть смену задним числом": (d) =>
    d.staffEvents.push({ id: "e2", staffId: "st-1", type: "shift_end", at: 14 * 3_600_000 }),
  "сдвинуть начало смены": (d) => (d.staffEvents[0].at = 1),
  "скан задним числом": (d) =>
    d.staffEvents.push({ id: "e3", staffId: "st-1", type: "pick_scan", at: 2000 }),
};

test("руководитель без карточки оплату не правит, остальное — правит", { skip: SKIP }, async () => {
  const { chief, own } = await world(1);
  for (const [name, edit] of Object.entries(PAY_EDITS)) {
    assert.equal(await save(chief, edit), 403, name);
  }
  // Кабинет при этом не заперт: сотрудник без ставки, имя, склад — можно.
  const work = (d) => {
    d.warehouse.staff.push({ id: "st-3", name: "Пётр", role: "Кладовщик" });
    card(d, "st-2").name = "Иван Петров";
  };
  assert.equal(await save(chief, work), 200);
  const after = (await s.snap(own)).data;
  assert.equal(card(after, "st-1").hourlyRate, 400);
  assert.equal(card(after, "st-2").name, "Иван Петров");
  assert.deepEqual(
    after.payAdjustments.map((a) => a.minutes),
    [60],
  );
});

test("та же правка строками — тоже отказ", { skip: SKIP }, async () => {
  const { chief } = await world(2);
  const cur = await s.snap(chief);
  const { splitRecords } = await import("../src/cabinet/records.js");
  const changes = (edit, pick) => {
    const d = structuredClone(cur.data);
    edit(d);
    const split = splitRecords(d);
    return s.post("/api/cabinet/snapshot/changes", {
      ...chief,
      body: {
        version: cur.version,
        format: 8,
        doc: Object.fromEntries(Object.entries(split.doc).filter(([k]) => k !== "products")),
        slots: split.slots,
        upsert: split.items.filter((i) => i.ref === pick),
        remove: [],
      },
    });
  };
  const status = async (name, pick) => (await changes(PAY_EDITS[name], pick)).status;
  assert.equal(await status("поднять ставку"), 403);
  assert.equal(await status("новая карточка сразу со ставкой"), 403);
  assert.equal(await status("добавить часы", "pa2"), 403);
  assert.equal(await status("закрыть смену задним числом", "e2"), 403);
});

test("привязали карточку: чужая оплата открыта, своя — нет", { skip: SKIP }, async () => {
  const { own, chief, link } = await world(3);
  // Сам себе карточку не привяжет — иначе привязал бы чужую.
  assert.equal((await link(chief, "st-2")).status, 403);
  assert.equal((await link(own, "st-1")).status, 200);
  assert.equal(await save(chief, PAY_EDITS["поднять ставку"]), 403);
  assert.equal(await save(chief, PAY_EDITS["добавить часы"]), 403);
  assert.equal(await save(chief, (d) => (card(d, "st-2").hourlyRate = 350)), 200);
  // Удалил свою карточку, чтобы завести новую, — снова как без карточки.
  assert.equal(
    await save(chief, (d) => {
      d.warehouse.staff = d.warehouse.staff.filter((m) => m.id !== "st-1");
    }),
    200,
  );
  assert.equal(await save(chief, PAY_EDITS["новая карточка сразу со ставкой"]), 403);
  assert.equal(await save(chief, (d) => (card(d, "st-2").hourlyRate = 900)), 403);
});

test("владелец без карточки правит оплату людей", { skip: SKIP }, async () => {
  const { own } = await world(4);
  assert.equal(await save(own, PAY_EDITS["поднять ставку"]), 200);
  assert.equal(await save(own, PAY_EDITS["добавить часы"]), 200);
});

// То же правило у спорного: за столом он работает по бейджу и заводит брак
// сам, а в кабинете без карточки сервер не видит, что спорное его.
const OPEN = [
  { id: "d1", kind: "not_packable", qty: 1, raisedBy: "st-1", raisedAt: 1 },
  { id: "d2", kind: "not_packable", qty: 1, raisedBy: "st-2", raisedAt: 1 },
  { id: "d3", kind: "inventory_over", qty: 1, raisedBy: "st-2", raisedAt: 1 },
];
const decide = (id, resolution, extra) => (d) =>
  Object.assign(
    d.disputes.find((x) => x.id === id),
    { resolution, resolvedBy: "manager", resolvedAt: 2, note: "x" },
    extra,
  );
const raiseAll = (own) => save(own, (d) => (d.disputes = structuredClone(OPEN)));

test(
  "без карточки остаток решением не меняют, вернуть на место можно",
  { skip: SKIP },
  async () => {
    const { own, chief, link } = await world(5);
    assert.equal(await raiseAll(own), 200);
    assert.equal(await save(chief, decide("d1", "written_off")), 403);
    assert.equal(await save(chief, decide("d2", "written_off")), 403);
    assert.equal(await save(chief, decide("d2", "written_off", { resolvedBy: "st-1" })), 403);
    assert.equal(await save(chief, decide("d3", "accepted")), 403);
    assert.equal(await save(chief, decide("d1", "returned")), 200);
    // Карточку привязали: чужое списывает.
    assert.equal((await link(own, "st-1")).status, 200);
    assert.equal(await save(chief, decide("d2", "written_off")), 200);
    // Удалил свою карточку — снова нельзя.
    const drop = (d) => (d.warehouse.staff = d.warehouse.staff.filter((m) => m.id !== "st-1"));
    assert.equal(await save(chief, drop), 200);
    assert.equal(await save(chief, decide("d3", "accepted")), 403);
  },
);

test(
  "своё спорное не списать и с карточкой; владелец без карточки — может",
  { skip: SKIP },
  async () => {
    const { own, chief, link } = await world(6);
    assert.equal(await raiseAll(own), 200);
    assert.equal((await link(own, "st-1")).status, 200);
    assert.equal(await save(chief, decide("d1", "written_off")), 403);
    assert.equal(await save(own, decide("d1", "written_off")), 200);
  },
);
