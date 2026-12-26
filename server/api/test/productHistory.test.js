/** Какой товар нельзя убрать или передать: правило `productHistory.js`. */
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { riskyProducts, withHistory } = require("../src/cabinet/productHistory");

const row = (d, data, ref = data.id) => ({ d, ref, data });
const hist = (...rows) => withHistory(rows, ["p1"]);

test("остаток и история держат товар", () => {
  const line = (qty, productId = "p1") => ({ id: "b", lines: [{ productId, qty }] });
  assert.deepEqual(hist(row("boxes", line(1))), ["p1"]);
  assert.deepEqual(hist(row("outboundBoxes", line(1))), ["p1"]);
  assert.deepEqual(hist(row("placements", {}, "p1")), ["p1"]);
  assert.deepEqual(hist(row("requests", { id: "r", productId: "p1" })), ["p1"]);
  assert.deepEqual(hist(row("receivingEvents", { id: "e", productId: "p1", qty: 1 })), ["p1"]);
  // Пустая строка тары и чужой товар — не история.
  assert.deepEqual(hist(row("boxes", line(0)), row("boxes", line(5, "p2"))), []);
});

test("отменённая приёмка и ввод остатка — не история", () => {
  const e = { id: "e1", productId: "p1", qty: 2 };
  const undo = { id: "e2", productId: "p1", qty: 2, undoes: "e1" };
  assert.deepEqual(hist(row("receivingEvents", e), row("receivingEvents", undo)), []);
  assert.deepEqual(hist(row("receivingEvents", { ...e, opening: true })), []);
});

test("под проверку идут убранные и отданные другому продавцу", () => {
  const was = new Map([
    ["gone", { partner: null }],
    ["moved", { partner: "s1" }],
    ["orphan", { partner: "s1" }],
    ["given", { partner: null }],
    ["same", { partner: "s1" }],
  ]);
  const now = new Map([
    ["moved", { partner: "s2" }],
    ["orphan", { partner: null }],
    ["given", { partner: "s1" }],
    ["same", { partner: "s1" }],
    ["new", { partner: "s1" }],
  ]);
  assert.deepEqual(riskyProducts(was, now), ["gone", "moved", "orphan"]);
});
