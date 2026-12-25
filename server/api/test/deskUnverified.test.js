/**
 * Вход не подтверждён → «Спорное» от имени стола. Сломать здесь можно тихо:
 * стол работал без связи, бейдж за это время истёк, сервер ответил `nobody`,
 * а стол снял операции с очереди. Товар переложен, и не знает об этом никто.
 */
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { applyDeskOps } = require("../src/cabinet/deskOps");
const { applyDisputeResolve } = require("../src/cabinet/deskShip");
const { MAX_DESK_ROWS } = require("../src/cabinet/deskRejected");

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const data = () => ({
  warehouse: { id: "w1", staff: [{ id: "ivan" }, { id: "olga" }] },
  products: Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, partnerId: "s1" })),
  boxes: [{ id: "t1", barcode: "UK-BOX-7", lines: [] }],
  requests: [{ id: "r1", productId: "p1", qty: 9, status: "new" }],
  staffEvents: [],
});
const nobody = { staff: null, prev: null, perms: {}, device: "dev-1" };
let n = 0;
const op = (kind, body = {}) => {
  n += 1;
  return {
    key: `k-${100000 + n}`,
    kind,
    body: { eventId: `e${n}`, staffId: "ivan", at: NOW - 6 * HOUR, ...body },
  };
};
const pick = (body = {}) => op("pick_unit", { productId: "p1", toteId: "t1", ...body });
const open = (d) => (d.disputes ?? []).filter((x) => !x.resolution);

test("бейдж истёк: работа в «Спорном» с временем и столом, а не на имени Ивана", () => {
  const o = pick();
  const r = applyDeskOps(data(), [o], nobody, NOW);
  assert.deepEqual([r.results[0].status, r.results[0].reason], ["flagged", "nobody"]);
  assert.deepEqual(open(r.data), [
    {
      id: `rej-${o.key}`,
      kind: "op_rejected",
      opKind: "pick_unit",
      opReason: "nobody",
      raisedBy: "desk",
      raisedAt: NOW - 6 * HOUR,
      deskRef: "dev-1",
      claimedBy: "ivan",
      productId: "p1",
      boxId: "t1",
      qty: 1,
    },
  ]);
  // Учёт не тронут: ни остатка, ни строки в журнале смен и выработки.
  assert.deepEqual(r.data.boxes, data().boxes);
  assert.deepEqual(r.data.staffEvents, []);
});

test("за столом уже другой, отметился заново, прошли сутки, спешат часы", () => {
  const olga = {
    ...nobody,
    staff: "olga",
    staffSince: NOW - HOUR,
    perms: { olga: ["picking.do"] },
  };
  const again = { ...olga, staff: "ivan", perms: { ivan: ["picking.do"] } };
  for (const [who, body, reason] of [
    [olga, {}, "not_present"],
    [again, {}, "backdated"],
    [again, { at: NOW - 30 * HOUR }, "time"],
    [again, { at: NOW + HOUR }, "time"],
  ]) {
    const r = applyDeskOps(data(), [pick(body)], who, NOW);
    const [d] = open(r.data);
    assert.deepEqual([d.opReason, d.raisedBy, d.claimedBy], [reason, "desk", "ivan"]);
    assert.ok(d.raisedAt <= NOW);
    assert.deepEqual(r.data.staffEvents, []);
  }
});

test("сотни сканов — одна строка, ни одна штука не потеряна", () => {
  let d = data();
  for (let b = 0; b < 6; b++) {
    d = applyDeskOps(
      d,
      Array.from({ length: 50 }, () => pick()),
      nobody,
      NOW,
    ).data;
  }
  assert.deepEqual(
    open(d).map((x) => x.qty),
    [300],
  );
});

test("потолок строк на стол: дальше копится «прочее», число сходится", () => {
  const many = Array.from({ length: 60 }, (_, i) => pick({ productId: `p${i}`, qty: 2 }));
  const d = applyDeskOps(data(), many, nobody, NOW).data;
  assert.equal(open(d).length, MAX_DESK_ROWS + 1);
  assert.equal(
    open(d).reduce((s, x) => s + x.qty, 0),
    120,
  );
  assert.equal(open(d).at(-1).opKind, "other");
  // Другой стол своё место не теряет, обычный отказ — тоже.
  const two = applyDeskOps(d, [pick()], { ...nobody, device: "dev-2" }, NOW).data;
  assert.equal(open(two).at(-1).deskRef, "dev-2");
});

test("решённая строка не растёт: опоздавшая работа заводит новую", () => {
  const olga = { staff: "olga", perms: { olga: ["goods.decide"] } };
  const d = applyDeskOps(data(), [pick()], nobody, NOW).data;
  const closed = applyDisputeResolve(
    d,
    { disputeId: d.disputes[0].id, resolution: "returned", at: NOW },
    "olga",
    olga,
  ).data;
  const next = applyDeskOps(closed, [pick()], nobody, NOW).data;
  assert.deepEqual(
    next.disputes.map((x) => [x.resolution, x.qty]),
    [
      ["returned", 1],
      [undefined, 1],
    ],
  );
});

test("рейс, ушедший без связи, тоже виден старшему", () => {
  const r = applyDeskOps(data(), [op("ship_run", { units: ["UK-BOX-7", "X"] })], nobody, NOW);
  assert.deepEqual([open(r.data)[0].opKind, open(r.data)[0].qty], ["ship_run", 2]);
});

test("отметки смены, мусор и выдуманные ссылки в «Спорное» не попадают", () => {
  const shift = applyDeskOps(data(), [op("shift_mark", { type: "shift_start" })], nobody, NOW);
  assert.equal(shift.results[0].reason, "nobody");
  assert.equal(shift.changed, false);
  const bad = applyDeskOps(data(), [pick({ eventId: "<b>" })], nobody, NOW);
  assert.equal(bad.changed, false);
  const fake = applyDeskOps(
    data(),
    [pick({ staffId: "boss-x", productId: "zz", toteId: "zz", qty: 1e15, at: 5 })],
    nobody,
    NOW,
  );
  const [d] = open(fake.data);
  assert.deepEqual([d.claimedBy, d.productId, d.boxId], [undefined, undefined, undefined]);
  assert.deepEqual([d.qty, d.raisedAt], [100_000, NOW]);
});

test("рейс из очереди отклонён, когда машина уехала, — спорное; свежий отказ — нет", () => {
  const packed = () => ({
    ...data(),
    boxes: [{ id: "t1", barcode: "UK-BOX-7", lines: [{ productId: "p1", qty: 1 }] }],
    requests: [{ id: "r1", productId: "p1", qty: 1, pickedQty: 1, status: "done", toteId: "t1" }],
  });
  const ivan = {
    staff: "ivan",
    staffSince: NOW - 8 * HOUR,
    prev: null,
    perms: { ivan: ["shipping.do"] },
  };
  const run = (at) =>
    applyDeskOps(
      packed(),
      [op("ship_run", { at, units: ["UK-BOX-7"], requestIds: ["r1"], vehicle: "А123ВС" })],
      ivan,
      NOW,
    );
  const late = run(NOW - HOUR);
  assert.equal(late.results[0].reason, "unpacked");
  assert.deepEqual(
    open(late.data).map((d) => [d.opKind, d.opReason, d.qty, d.toteCode, d.raisedBy]),
    [["ship_run", "unpacked", 1, "UK-BOX-7", "ivan"]],
  );
  const now = run(NOW - 1000);
  assert.equal(now.results[0].reason, "unpacked");
  assert.deepEqual(open(now.data), []);
});
