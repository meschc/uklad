/**
 * Отказ операции о сделанном руками → «Спорное» (правило Кирилла 05.12:
 * товар не может пропасть в никуда). Сломать здесь можно тихо: штука уже в
 * таре, сервер операцию отклонил, а старший об этом не узнал.
 */
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { applyDeskOps } = require("../src/cabinet/deskOps");
const { rejectedDispute } = require("../src/cabinet/deskRejected");
const { applyDisputeResolve } = require("../src/cabinet/deskShip");

const NOW = 1_800_000_000_000;
const CELL = { floorId: "f1", moduleId: "m1", shelfIndex: 0, cellIndex: 0 };
// Отменённая заявка, собранная без тары (кроссдок): сборку в тару сервер не
// проведёт (`late`), а штука у сотрудника уже в руках.
const data = (status = "cancelled") => ({
  products: [{ id: "p1", partnerId: "s1" }],
  boxes: [
    { id: "b1", barcode: "UK-BOX-1", address: CELL, lines: [{ productId: "p1", qty: 2 }] },
    { id: "t1", barcode: "UK-BOX-7", lines: [] },
  ],
  placements: {},
  requests: [
    status === "cancelled"
      ? { id: "r1", productId: "p1", qty: 2, status, pickedQty: 1 }
      : { id: "r1", productId: "p1", qty: 2, status },
  ],
  staffEvents: [],
});
const who = {
  staff: "ivan",
  staffSince: NOW - 60_000,
  prev: null,
  perms: { ivan: ["picking.do"], olga: ["goods.decide"] },
  station: "picking",
};
const pick = (key, eventId, over = {}) => ({
  key,
  kind: "pick_unit",
  body: {
    eventId,
    at: NOW - 1000,
    requestId: "r1",
    productId: "p1",
    toteId: "t1",
    cell: CELL,
    ...over,
  },
});
const rejected = (d) => (d.disputes ?? []).filter((x) => x.kind === "op_rejected");

test("отклонённая сборка заводит одно спорное: что, сколько, кто, тара", () => {
  const r = applyDeskOps(data(), [pick("k-000001", "ev1")], who, NOW);
  assert.equal(r.results[0].status, "flagged");
  assert.equal(r.changed, true);
  assert.deepEqual(rejected(r.data), [
    {
      id: "rej-k-000001",
      kind: "op_rejected",
      opKind: "pick_unit",
      opReason: r.results[0].reason,
      qty: 1,
      raisedBy: "ivan",
      raisedAt: NOW - 1000,
      productId: "p1",
      boxId: "t1",
    },
  ]);
  // Остатки не тронуты: спорное товар не двигает.
  assert.deepEqual(r.data.boxes, data().boxes);
});

test("повтор той же операции второго спорного не заводит", () => {
  const once = applyDeskOps(data(), [pick("k-000001", "ev1")], who, NOW).data;
  const twice = applyDeskOps(once, [pick("k-000001", "ev1")], who, NOW);
  assert.equal(rejected(twice.data).length, 1);
  assert.equal(twice.changed, false);
});

test("прошедшая сборка спорного не заводит", () => {
  const r = applyDeskOps(data("new"), [pick("k-000001", "ev1")], who, NOW);
  assert.equal(r.results[0].status, "applied");
  assert.deepEqual(rejected(r.data), []);
});

test("мусор, повтор, не та работа и отказ по праву спорного не заводят", () => {
  for (const reason of ["duplicate", "bad", "not_yours", "station", "nobody"]) {
    assert.equal(rejectedDispute(pick("k-1", "e"), reason, "ivan"), null, reason);
  }
  assert.equal(rejectedDispute({ key: "k-2", kind: "pick_done", body: {} }, "late", "ivan"), null);
  assert.equal(rejectedDispute(pick("k-3", "e"), "late", null), null);
  // Мусорная сборка (нет такой заявки) — пометка, но не спорное.
  const r = applyDeskOps(data(), [pick("k-000009", "ev9", { requestId: "nope" })], who, NOW);
  assert.equal(r.results[0].reason, "bad");
  assert.deepEqual(rejected(r.data), []);
});

test("ссылки — только на своё: чужая тара и выдуманный товар не попадают", () => {
  const d = rejectedDispute(
    pick("k-1", "e", { toteId: "tx-other", productId: "p-fake", at: "x" }),
    "late",
    "ivan",
    data(),
    NOW,
  );
  assert.equal(d.boxId, undefined);
  assert.equal(d.productId, undefined);
  assert.equal(d.raisedAt, NOW);
});

test("пятнадцать отклонённых сканов — одна строка на пятнадцать штук", () => {
  const many = Array.from({ length: 15 }, (_, i) => pick(`k-${100000 + i}`, `e${i}`));
  const r = applyDeskOps(data(), many, who, NOW);
  assert.equal(r.results.filter((x) => x.status === "flagged").length, 15);
  assert.deepEqual(
    rejected(r.data).map((x) => x.qty),
    [15],
  );
  // Решённая строка больше не растёт: новая штука — новое спорное.
  const solved = {
    ...r.data,
    disputes: r.data.disputes.map((x) => ({ ...x, resolution: "returned" })),
  };
  const next = applyDeskOps(solved, [pick("k-200000", "e99")], who, NOW).data;
  assert.deepEqual(
    rejected(next).map((x) => x.qty),
    [15, 1],
  );
});

test("потолок: сверх него число копится в «прочем», а не пропадает", () => {
  const old = (n, raisedBy) =>
    Array.from({ length: n }, (_, i) => ({
      id: `rej-old-${i}`,
      kind: "op_rejected",
      opKind: "pack_done",
      qty: 1,
      raisedBy,
      raisedAt: NOW,
    }));
  const ops = [pick("k-000001", "ev1"), pick("k-000002", "ev2")];
  for (const [n, by] of [
    [50, "ivan"],
    [200, "petr"],
  ]) {
    const rows = rejected(applyDeskOps({ ...data(), disputes: old(n, by) }, ops, who, NOW).data);
    assert.equal(rows.length, n + 1);
    assert.deepEqual([rows[n].opKind, rows[n].qty, rows[n].raisedBy], ["other", 2, "ivan"]);
  }
});

test("приёмка в закрытую поставку, в убранную тару и сборка уехавшего — в «Спорное»", () => {
  const recv = (over) => ({
    key: "k-000001",
    kind: "recv_unit",
    body: { eventId: "e1", at: NOW - 1000, productId: "p1", boxId: "t1", qty: 4, ...over },
  });
  const receiver = { ...who, perms: { ivan: ["receiving.do"] }, station: "receiving" };
  const d = { ...data(), expectedShipments: [{ id: "s1", status: "closed", lines: [] }] };
  const row = (r) => rejected(r.data).map((x) => [x.opKind, x.opReason, x.productId, x.qty]);
  assert.deepEqual(row(applyDeskOps(d, [recv({ shipmentId: "s1" })], receiver, NOW)), [
    ["recv_unit", "late", "p1", 4],
  ]);
  assert.deepEqual(row(applyDeskOps(d, [recv({ boxId: "t-gone" })], receiver, NOW)), [
    ["recv_unit", "gone", "p1", 4],
  ]);
  assert.deepEqual(row(applyDeskOps(data("shipped"), [pick("k-000001", "ev1")], who, NOW)), [
    ["pick_unit", "late", "p1", 1],
  ]);
});

test("старший закрывает только «сверил»: списать или переложить по нему нельзя", () => {
  const d = applyDeskOps(data(), [pick("k-000001", "ev1")], who, NOW).data;
  const olga = { staff: "olga", perms: who.perms };
  const res = (resolution) =>
    applyDisputeResolve(
      d,
      { disputeId: "rej-k-000001", resolution, at: NOW, toBoxId: "b1" },
      "olga",
      olga,
    );
  assert.equal(res("written_off").flag, "bad");
  assert.equal(res("moved").flag, "bad");
  const ok = res("returned");
  assert.equal(ok.flag, undefined);
  assert.equal(rejected(ok.data)[0].resolution, "returned");
  assert.deepEqual(ok.data.boxes, d.boxes);
});
