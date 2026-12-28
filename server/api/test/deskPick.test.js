/**
 * Сборка операциями: сервер сам снимает штуку с места и кладёт в тару.
 * Ошибка здесь — штука, снятая с полки дважды (снимком и операцией), или
 * тара, в которой смешались два продавца: и то и другое всплывает только
 * на упаковке или на претензии.
 */
/* global require, structuredClone */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  applyPickUnit,
  applyPickDone,
  applyPickUndo,
  applyPickMissing,
  applyCancelPutBack,
} = require("../src/cabinet/deskPick");

const AT = 1_800_000_000_000;
const CELL = { floorId: "f1", moduleId: "m1", shelfIndex: 0, cellIndex: 0 };
const data = () => ({
  products: [
    { id: "p1", partnerId: "s1" },
    { id: "p9", partnerId: "s2" },
  ],
  boxes: [
    { id: "b1", barcode: "UK-BOX-1", address: CELL, lines: [{ productId: "p1", qty: 2 }] },
    { id: "t1", barcode: "UK-BOX-7", lines: [] },
    { id: "t9", barcode: "UK-BOX-9", lines: [{ productId: "p9", qty: 1 }] },
  ],
  placements: {},
  requests: [{ id: "r1", productId: "p1", qty: 2, status: "new", note: "Тула" }],
  staffEvents: [],
});
const unit = (over = {}) => ({
  eventId: "ev-1",
  at: AT,
  requestId: "r1",
  productId: "p1",
  toteId: "t1",
  cell: CELL,
  ...over,
});

test("штука с полки в тару: полка −1, тара +1, заявка в работе, запись в журнале", () => {
  const r = applyPickUnit(data(), unit(), "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 1 }]);
  assert.deepEqual(r.data.boxes[1].lines, [{ productId: "p1", qty: 1 }]);
  const req = r.data.requests[0];
  assert.deepEqual(
    [req.pickedQty, req.toteId, req.status, req.startedAt],
    [1, "t1", "in_progress", AT],
  );
  assert.deepEqual(r.data.staffEvents, [
    {
      id: "ev-1",
      staffId: "stf-ivan",
      type: "pick_scan",
      at: AT,
      station: "picking",
      productId: "p1",
      code: "UK-BOX-7",
      requestId: "r1",
      cell: CELL,
      boxId: "b1",
    },
  ]);
});

test("повтор той же штуки, уже пришедшей снимком, ничего не меняет", () => {
  const once = applyPickUnit(data(), unit(), "stf-ivan").data;
  assert.equal(applyPickUnit(once, unit(), "stf-ivan").data, once);
});

test("сверх заявки, с пустого места и в другую тару — нельзя", () => {
  let d = applyPickUnit(data(), unit(), "stf-ivan").data;
  d = applyPickUnit(d, unit({ eventId: "ev-2" }), "stf-ivan").data;
  assert.equal(applyPickUnit(d, unit({ eventId: "ev-3" }), "stf-ivan").flag, "stock");
  const empty = data();
  empty.boxes[0].lines = [];
  assert.equal(applyPickUnit(empty, unit(), "stf-ivan").flag, "stock");
  const started = applyPickUnit(data(), unit(), "stf-ivan").data;
  started.boxes.push({ id: "t2", barcode: "UK-BOX-8", lines: [] });
  assert.equal(
    applyPickUnit(started, unit({ eventId: "ev-2", toteId: "t2" }), "stf-ivan").flag,
    "tote",
  );
});

test("тара с чужим продавцом, другим назначением или на полке — нельзя", () => {
  const seller = data();
  seller.requests.push({
    id: "r9",
    productId: "p9",
    qty: 1,
    pickedQty: 1,
    status: "in_progress",
    toteId: "t9",
    note: "Тула",
  });
  assert.equal(applyPickUnit(seller, unit({ toteId: "t9" }), "stf-ivan").flag, "mixed");
  const d = data();
  d.requests.push({
    id: "r2",
    productId: "p1",
    qty: 1,
    status: "in_progress",
    toteId: "t1",
    note: "Казань",
  });
  assert.equal(applyPickUnit(d, unit(), "stf-ivan").flag, "mixed");
  assert.equal(applyPickUnit(data(), unit({ toteId: "b1" }), "stf-ivan").flag, "tote");
});

test("короб с принятым товаром без заявок — не тара сборки", () => {
  // Свой продавец, своё назначение, но лежит не собранное, а принятое:
  // в заказ оно уйти не должно, даже того же товара.
  const d = data();
  d.boxes[1].lines = [{ productId: "p1", qty: 3 }];
  assert.equal(applyPickUnit(d, unit(), "stf-ivan").flag, "tote");
  // Та же тара, когда в неё уже собирают открытую заявку, — можно.
  d.requests.push({
    id: "r0",
    productId: "p1",
    qty: 3,
    pickedQty: 3,
    status: "done",
    toteId: "t1",
    note: "Тула",
  });
  assert.equal(applyPickUnit(d, unit(), "stf-ivan").flag, undefined);
});

test("назначенная товару ячейка — не штука: без тары собирать нечего", () => {
  const d = data();
  d.boxes[0].lines = [];
  d.placements = { p1: CELL };
  assert.equal(applyPickUnit(d, unit(), "stf-ivan").flag, "stock");
  // Тара в той же ячейке — собирается, назначение остаётся.
  const full = { ...data(), placements: { p1: CELL } };
  assert.deepEqual(applyPickUnit(full, unit(), "stf-ivan").data.placements, { p1: CELL });
});

test("собрана: целиком — только всё, частично — хоть одну", () => {
  const d = data();
  assert.equal(applyPickDone(d, { requestId: "r1", at: AT }).flag, "stock");
  assert.equal(applyPickDone(d, { requestId: "r1", at: AT, partial: true }).flag, "stock");
  const one = applyPickUnit(d, unit(), "stf-ivan").data;
  const part = applyPickDone(one, { requestId: "r1", at: AT, partial: true }).data;
  assert.deepEqual([part.requests[0].status, part.requests[0].partial], ["done", true]);
  // Повтор того же — то же самое.
  assert.equal(applyPickDone(part, { requestId: "r1", at: AT, partial: true }).data, part);
});

const undo = (over = {}) => ({ eventId: "ev-u", at: AT + 1000, pickId: "ev-1", ...over });

test("отмена скана: штука из тары обратно в свой короб, собранное −1, скан остаётся", () => {
  let d = applyPickUnit(data(), unit(), "stf-ivan").data;
  d = applyPickUnit(d, unit({ eventId: "ev-2" }), "stf-ivan").data;
  const r = applyPickUndo(d, undo({ pickId: "ev-2" }), "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 1 }]);
  assert.deepEqual(r.data.boxes[1].lines, [{ productId: "p1", qty: 1 }]);
  const ev = r.data.staffEvents.at(-1);
  assert.deepEqual([ev.type, ev.undoes, ev.requestId], ["pick_undo", "ev-2", "r1"]);
  assert.equal(r.data.staffEvents.length, 3);
  // Ход заявки назад делает сервер после сверки — отдельным шагом.
  const req = r.post(r.data).requests[0];
  assert.deepEqual([req.pickedQty, req.status, req.toteId], [1, "in_progress", "t1"]);
});

test("отмена последней штуки: заявка снова новая и свободна от тары", () => {
  const d = applyPickUnit(data(), unit(), "stf-ivan").data;
  const r = applyPickUndo(d, undo(), "stf-ivan");
  const req = r.post(r.data).requests[0];
  assert.deepEqual([req.pickedQty, req.status, req.toteId], [0, "new", undefined]);
  assert.deepEqual(r.data.boxes[1].lines, []);
});

test("собранная, но не упакованная заявка после отмены снова собирается", () => {
  let d = applyPickUnit(data(), unit(), "stf-ivan").data;
  d = applyPickUnit(d, unit({ eventId: "ev-2" }), "stf-ivan").data;
  d = applyPickDone(d, { requestId: "r1", at: AT }).data;
  const r = applyPickUndo(d, undo({ pickId: "ev-2" }), "stf-ivan");
  const req = r.post(r.data).requests[0];
  assert.deepEqual([req.status, req.pickedQty, req.pickedAt], ["in_progress", 1, undefined]);
});

test("повтор отмены ничего не меняет, чужой скан и упакованное — нельзя", () => {
  const d = applyPickUnit(data(), unit(), "stf-ivan").data;
  const once = applyPickUndo(d, undo(), "stf-ivan").data;
  assert.equal(applyPickUndo(once, undo({ eventId: "ev-u2" }), "stf-ivan").data, once);
  assert.equal(applyPickUndo(d, undo(), "stf-olga").flag, "not_yours");
  const packed = structuredClone(d);
  packed.requests[0].packedAt = AT;
  assert.equal(applyPickUndo(packed, undo(), "stf-ivan").flag, "late");
  const gone = structuredClone(d);
  gone.boxes[1].lines = [];
  assert.equal(applyPickUndo(gone, undo(), "stf-ivan").flag, "late");
});

test("короб уехал с места или заморожен пересчётом — «moved», снято не из короба — «place»", () => {
  const d = applyPickUnit(data(), unit(), "stf-ivan").data;
  const moved = structuredClone(d);
  moved.boxes[0].address = { ...CELL, cellIndex: 5 };
  assert.equal(applyPickUndo(moved, undo(), "stf-ivan").flag, "moved");
  const frozen = structuredClone(d);
  frozen.disputes = [{ id: "d1", kind: "inventory_short", boxId: "b1" }];
  assert.equal(applyPickUndo(frozen, undo(), "stf-ivan").flag, "moved");
  const placed = structuredClone(d);
  delete placed.staffEvents[0].boxId;
  assert.equal(applyPickUndo(placed, undo(), "stf-ivan").flag, "place");
  const old = structuredClone(d);
  delete old.staffEvents[0].requestId;
  assert.equal(applyPickUndo(old, undo(), "stf-ivan").flag, "old");
});

test("излишек с приёмки в карантине: из тары берут только то, что сверх него", () => {
  const d = data();
  d.disputes = [
    {
      id: "ovr-1",
      kind: "receive_overage",
      boxId: "b1",
      productId: "p1",
      qty: 1,
      lineId: "l1",
      raisedAt: AT,
    },
  ];
  const first = applyPickUnit(d, unit(), "stf-ivan");
  assert.equal(first.data.boxes[0].lines[0].qty, 1);
  // Оставшаяся штука — лишняя: пока старший не решил, снять её нельзя.
  const second = applyPickUnit(first.data, unit({ eventId: "ev-2" }), "stf-ivan");
  assert.equal(second.flag, "stock");
  // Старший оставил излишек на складе — карантин снят.
  first.data.disputes[0].resolution = "accepted";
  const third = applyPickUnit(first.data, unit({ eventId: "ev-3" }), "stf-ivan");
  assert.equal(third.data.requests[0].pickedQty, 2);
});

test("брак на сборке: штука обратно в свой короб, спорным «брак» старшему и в карантин", () => {
  const d = applyPickUnit(data(), unit(), "stf-ivan").data;
  assert.equal(applyPickUndo(d, undo({ defect: 1 }), "stf-ivan").flag, "bad");
  const r = applyPickUndo(d, undo({ defect: true }), "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 2 }]);
  assert.deepEqual(
    r.data.disputes.map((x) => [x.id, x.kind, x.boxId, x.qty, x.raisedBy]),
    [["def-ev-u", "not_packable", "b1", 1, "stf-ivan"]],
  );
  // Следующую штуку сборщик берёт из того же короба, но не бракованную:
  // в коробе 2, одна в карантине — снять можно одну, вторую уже нет.
  const after = r.post(r.data);
  const one = applyPickUnit(after, unit({ eventId: "ev-3", at: AT + 2000 }), "stf-ivan");
  assert.equal(one.flag, undefined);
  const two = applyPickUnit(one.data, unit({ eventId: "ev-4", at: AT + 3000 }), "stf-ivan");
  assert.equal(two.flag, "stock");
  // Обычная отмена спорного не заводит.
  assert.equal(applyPickUndo(d, undo(), "stf-ivan").data.disputes, undefined);
});

const missing = (over = {}) => ({
  eventId: "ev-m",
  at: AT,
  requestId: "r1",
  productId: "p1",
  cell: CELL,
  ...over,
});

test("«нет на месте»: недостача на короб, короб заморожен, остатки не двигаются", () => {
  const d = data();
  const r = applyPickMissing(d, missing(), "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.data.boxes, d.boxes);
  assert.deepEqual(
    r.data.disputes.map((x) => [x.id, x.kind, x.boxId, x.qty, x.raisedBy]),
    [["mis-ev-m", "inventory_short", "b1", 2, "stf-ivan"]],
  );
  // Из замороженного короба не собрать; повтор — то же самое.
  assert.equal(applyPickUnit(r.data, unit(), "stf-ivan").flag, "stock");
  assert.equal(applyPickMissing(r.data, missing(), "stf-ivan").data, r.data);
  // Второй раз по тому же коробу (другим ключом) — уже заморожен, нечего.
  assert.equal(applyPickMissing(r.data, missing({ eventId: "ev-m2" }), "stf-ivan").flag, "stock");
});

test("«нет на месте»: только открытая своя заявка и товар в таре", () => {
  assert.equal(applyPickMissing(data(), missing({ requestId: "zz" }), "stf-ivan").flag, "bad");
  assert.equal(applyPickMissing(data(), missing({ productId: "p9" }), "stf-ivan").flag, "bad");
  assert.equal(applyPickMissing(data(), missing({ cell: { x: 1 } }), "stf-ivan").flag, "bad");
  const placed = data();
  placed.boxes[0].lines = [];
  placed.placements = { p1: CELL };
  assert.equal(applyPickMissing(placed, missing(), "stf-ivan").flag, "stock");
  // Карантин: брак в коробе не «пропал» — недостача только на свободное.
  const held = data();
  held.disputes = [
    {
      id: "def-1",
      kind: "not_packable",
      boxId: "b1",
      productId: "p1",
      qty: 1,
      raisedBy: "s",
      raisedAt: 1,
    },
  ];
  assert.equal(applyPickMissing(held, missing(), "stf-ivan").data.disputes.at(-1).qty, 1);
});

test("отменили, пока стол был без связи: снятое проводится, товар в таре, заявка отменена (прогон FBS 04.12)", () => {
  const { mergeDeskWrite } = require("../src/cabinet/desks");
  const d = data();
  d.warehouse = { staff: [{ id: "stf-ivan", role: "Кладовщик" }] };
  d.requests[0].status = "cancelled";
  const who = { staff: "stf-ivan", prev: null };
  let cur = d;
  for (const id of ["ev-1", "ev-2"]) {
    const r = applyPickUnit(cur, unit({ eventId: id }), "stf-ivan");
    assert.equal(r.flag, undefined);
    const w = mergeDeskWrite(cur, r.data, who);
    assert.deepEqual(w.mismatch, []);
    cur = w.data;
  }
  const req = cur.requests[0];
  assert.deepEqual([req.status, req.pickedQty, req.toteId], ["cancelled", 2, "t1"]);
  assert.deepEqual(cur.boxes[1].lines, [{ productId: "p1", qty: 2 }]);
  assert.deepEqual(cur.boxes[0].lines, []);
  // «Собрана» по отменённой — не пометка, а тихое «принято»: сборщик прав.
  const done = applyPickDone(cur, { requestId: "r1", at: AT });
  assert.equal(done.flag, undefined);
  assert.equal(done.data.requests[0].status, "cancelled");
});

test("в упакованную или уехавшую отменённую заявку собирать нельзя", () => {
  for (const over of [{ packedAt: AT }, { shipmentId: "s1" }]) {
    const d = data();
    Object.assign(d.requests[0], { status: "cancelled", ...over });
    assert.equal(applyPickUnit(d, unit(), "stf-ivan").flag, "late");
  }
});

test("сверка: отменённой заявке стол не уменьшит собранное и не сменит тару", () => {
  const { mergeDeskWrite } = require("../src/cabinet/desks");
  const d = data();
  d.warehouse = { staff: [{ id: "stf-ivan", role: "Кладовщик" }] };
  Object.assign(d.requests[0], { status: "cancelled", pickedQty: 1, toteId: "t1" });
  const forged = structuredClone(d);
  Object.assign(forged.requests[0], { pickedQty: 0, toteId: "t9", status: "new" });
  const w = mergeDeskWrite(d, forged, { staff: "stf-ivan", prev: null });
  const req = w.data.requests[0];
  assert.deepEqual([req.status, req.pickedQty, req.toteId], ["cancelled", 1, "t1"]);
});

test("сверка: отменённую заявку не положить в тару с товаром другого продавца", () => {
  const { mergeDeskWrite } = require("../src/cabinet/desks");
  const d = data();
  d.warehouse = { staff: [{ id: "stf-ivan", role: "Кладовщик" }] };
  d.requests[0].status = "cancelled";
  const forged = structuredClone(d);
  Object.assign(forged.requests[0], { pickedQty: 1, toteId: "t9" });
  const w = mergeDeskWrite(d, forged, { staff: "stf-ivan", prev: null });
  const req = w.data.requests[0];
  assert.deepEqual([req.pickedQty, req.toteId], [undefined, undefined]);
});

// Кирилл 05.12: товар не пропадает в никуда. Кроссдок отменили — товар без
// места, старший кладёт его в тару; сборка остаётся в счёте.
const loose = () => {
  const d = data();
  d.warehouse = { staff: [{ id: "stf-old", role: "Старший" }] };
  Object.assign(d.requests[0], { status: "cancelled", pickedQty: 2 });
  return d;
};
const senior = { staff: "stf-old", prev: null, perms: { "stf-old": ["goods.decide"] } };
const put = (over = {}) => ({ eventId: "cp-1", at: AT, requestId: "r1", toBoxId: "t1", ...over });

test("отменённое без места: старший кладёт в тару, сверка сходится, сборка не уменьшается", () => {
  const { mergeDeskWrite } = require("../src/cabinet/desks");
  const d = loose();
  const r = applyCancelPutBack(d, put());
  assert.equal(r.flag, undefined);
  const w = mergeDeskWrite(d, r.data, senior);
  assert.deepEqual(w.mismatch, []);
  const req = w.data.requests[0];
  assert.deepEqual([req.pickedQty, req.putBackQty, req.toteId], [2, 2, undefined]);
  assert.deepEqual(w.data.boxes[1].lines, [{ productId: "p1", qty: 2 }]);
  // Повтор другим ключом — то же решение, второй раз не кладёт.
  assert.equal(applyCancelPutBack(w.data, put({ eventId: "cp-2" })).data, w.data);
});

test("отменённое без места: не в тару на полке, не в чужую, не у собранной в тару и не у упакованной", () => {
  const onShelf = loose();
  assert.equal(applyCancelPutBack(onShelf, put({ toBoxId: "b1" })).flag, "place");
  assert.equal(applyCancelPutBack(loose(), put({ toBoxId: "t9" })).flag, "place");
  for (const over of [{ toteId: "t1" }, { packedAt: AT }, { status: "done" }]) {
    const d = loose();
    Object.assign(d.requests[0], over);
    assert.equal(applyCancelPutBack(d, put()).flag, "late");
  }
});

test("сверка: положить отменённое в тару снимком может только тот, кто решает по товару", () => {
  const { mergeDeskWrite } = require("../src/cabinet/desks");
  const d = loose();
  const forged = applyCancelPutBack(d, put()).data;
  const w = mergeDeskWrite(d, forged, { staff: "stf-old", prev: null });
  assert.equal(w.data.requests[0].putBackQty, undefined);
  assert.notDeepEqual(w.mismatch, []);
});

test("отменённое без места положили в тару — поздний скан не даёт заявке тару и не задваивает (замечание #369)", () => {
  const { mergeDeskWrite } = require("../src/cabinet/desks");
  const d = loose();
  d.requests[0].qty = 3;
  const w = mergeDeskWrite(d, applyCancelPutBack(d, put()).data, senior);
  assert.equal(applyPickUnit(w.data, unit(), "stf-ivan").flag, "late");
  const forged = structuredClone(w.data);
  Object.assign(forged.requests[0], { pickedQty: 3, toteId: "t9" });
  const req = mergeDeskWrite(w.data, forged, senior).data.requests[0];
  assert.deepEqual([req.pickedQty, req.putBackQty, req.toteId], [2, 2, undefined]);
});
