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
const data = (status = "cancelled") => ({
  products: [{ id: "p1", partnerId: "s1" }],
  boxes: [
    { id: "b1", barcode: "UK-BOX-1", address: CELL, lines: [{ productId: "p1", qty: 2 }] },
    { id: "t1", barcode: "UK-BOX-7", lines: [] },
  ],
  placements: {},
  requests: [{ id: "r1", productId: "p1", qty: 2, status }],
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
  // Заявку отменили, а стол без связи уже снял штуку: сервер сборку не провёл.
  const r = applyDeskOps(data("returned"), [pick("k-000001", "ev1")], who, NOW);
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
  const once = applyDeskOps(data("returned"), [pick("k-000001", "ev1")], who, NOW).data;
  const twice = applyDeskOps(once, [pick("k-000001", "ev1")], who, NOW);
  assert.equal(rejected(twice.data).length, 1);
  assert.equal(twice.changed, false);
});

test("прошедшая сборка спорного не заводит", () => {
  const r = applyDeskOps(data("new"), [pick("k-000001", "ev1")], who, NOW);
  assert.equal(r.results[0].status, "applied");
  assert.deepEqual(rejected(r.data), []);
});

test("отказ не о сделанном руками (повтор, не та работа) спорного не заводит", () => {
  assert.equal(rejectedDispute(pick("k-1", "e"), "duplicate", "ivan"), null);
  assert.equal(rejectedDispute({ key: "k-2", kind: "pick_done", body: {} }, "bad", "ivan"), null);
  assert.equal(rejectedDispute(pick("k-3", "e"), "bad", null), null);
});

test("старший закрывает только «сверил»: списать или переложить по нему нельзя", () => {
  const d = applyDeskOps(data("returned"), [pick("k-000001", "ev1")], who, NOW).data;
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
