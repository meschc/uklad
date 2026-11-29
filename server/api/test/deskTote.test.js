/**
 * Новая тара на приёмке (`recv_tote`): ярлык не напечатали заранее. Ошибка
 * здесь — два ярлыка с одним кодом или склад, засыпанный пустыми ярлыками.
 */
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { applyRecvTote, toteMade } = require("../src/cabinet/deskReceive");

const AT = 1_800_000_000_000;
const body = (eventId = "tote-1") => ({ eventId, at: AT, staffId: "stf-ivan" });

test("номер — после самого старшего выданного, даже если счётчик отстал", () => {
  const data = { boxes: [{ id: "b1", barcode: "uk-box-0021", lines: [] }], boxSeq: 3 };
  const r = applyRecvTote(data, body());
  assert.equal(r.flag, undefined);
  assert.deepEqual(toteMade(r.data, body()), { id: "tote-1-t", barcode: "UK-BOX-22" });
  assert.equal(r.data.boxSeq, 22);
  const t = r.data.boxes.at(-1);
  assert.deepEqual([t.lines, t.sealed, t.address, t.printedAt], [[], undefined, undefined, AT]);
});

test("тара этого события уже есть — отказ, а не вторая тара", () => {
  const r = applyRecvTote({ boxes: [], boxSeq: 0 }, body());
  assert.equal(applyRecvTote(r.data, body()).flag, "bad");
  assert.equal(applyRecvTote(r.data, body("x".repeat(81))).flag, "bad");
});

test("пустой тары без места больше 30 не заводят; с товаром, на месте и в сборке — не считается", () => {
  const empty = Array.from({ length: 29 }, (_, i) => ({
    id: `e${i}`,
    barcode: `UK-BOX-${i + 1}`,
    lines: [],
  }));
  const other = [
    { id: "full", barcode: "UK-BOX-100", lines: [{ productId: "p", qty: 1 }] },
    { id: "placed", barcode: "UK-BOX-101", lines: [], address: { floorId: "f" } },
    { id: "sealed", barcode: "UK-BOX-102", lines: [], sealed: true },
    { id: "pick", barcode: "UK-BOX-103", lines: [] },
  ];
  const data = {
    boxes: [...empty, ...other],
    boxSeq: 0,
    requests: [{ id: "r1", toteId: "pick", status: "in_progress" }],
  };
  const r = applyRecvTote(data, body());
  assert.equal(r.flag, undefined);
  assert.equal(applyRecvTote(r.data, body("tote-2")).flag, "busy");
  // Свою пустую тару поставили в ячейку — она всё равно в счёте.
  const placedOwn = r.data.boxes.map((b) =>
    b.id === "tote-1-t" ? { ...b, address: { floorId: "f" } } : b,
  );
  assert.equal(applyRecvTote({ ...r.data, boxes: placedOwn }, body("tote-2")).flag, "busy");
});
