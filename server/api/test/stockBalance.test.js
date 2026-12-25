// Сверка товара в записи кабинета (`src/cabinet/stockBalance.js`): что сходится
// и что нет — на данных, без базы.
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { stockRows, stockMismatch, deskOnly, unplacedIn } = require("../src/cabinet/stockBalance");

const line = (productId, qty) => ({ productId, qty });
const box = (id, ...lines) => ({ id, lines });
const came = (id, qty, productId = "p1") => ({ id, productId, qty, boxId: "b1" });
const base = {
  warehouse: { id: "w1" },
  boxes: [box("b1", line("p1", 7)), box("b2")],
  outboundBoxes: [],
  requests: [{ id: "r1", productId: "p1", qty: 3, status: "new" }],
  receivingEvents: [came("e1", 7)],
  disputes: [],
};
const check = (before, after) =>
  stockMismatch(
    stockRows(before),
    stockRows(after),
    unplacedIn(before.placements, after.placements),
  );
const ok = (before, after) => assert.deepEqual(check(before, after), []);
const bad = (before, after) => assert.notDeepEqual(check(before, after), []);
const next = (over) => ({ ...base, ...over });

test("обычная работа кабинета сходится", () => {
  ok(base, base);
  ok(base, next({ boxes: [box("b1", line("p1", 4)), box("b2", line("p1", 3))] }));
  // Приёмка, ввод остатка, отмена скана.
  ok(
    base,
    next({
      boxes: [box("b1", line("p1", 9)), box("b2")],
      receivingEvents: [came("e1", 7), came("e2", 2)],
    }),
  );
  ok(
    base,
    next({
      boxes: [box("b1"), box("b2")],
      receivingEvents: [came("e1", 7), { ...came("e2", 7), undoes: "e1" }],
    }),
  );
  // Сборка в тару, без тары, упаковка и рейс.
  const picked = { ...base.requests[0], pickedQty: 3 };
  const inTote = next({
    boxes: [box("b1", line("p1", 4)), box("b2", line("p1", 3))],
    requests: [{ ...picked, toteId: "b2" }],
  });
  ok(base, inTote);
  const packed = next({
    ...inTote,
    boxes: [box("b1", line("p1", 4)), box("b2")],
    outboundBoxes: [box("o1", line("p1", 3))],
  });
  ok(inTote, packed);
  ok(packed, { ...packed, outboundBoxes: [{ ...packed.outboundBoxes[0], shipmentId: "s1" }] });
  const loose = next({ boxes: [box("b1", line("p1", 4)), box("b2")], requests: [picked] });
  ok(base, loose);
  ok(loose, { ...loose, requests: [{ ...picked, status: "shipped" }] });
  // Списание и оприходование — решением.
  const lost = { id: "d1", kind: "shortage", productId: "p1", qty: 2 };
  ok(
    next({ disputes: [lost] }),
    next({
      disputes: [{ ...lost, resolution: "written_off" }],
      boxes: [box("b1", line("p1", 5)), box("b2")],
    }),
  );
});

test("товар нельзя стереть, нарисовать и спрятать", () => {
  bad(base, next({ boxes: [box("b2")] }));
  bad(base, next({ boxes: [box("b1", line("p1", 8)), box("b2")] }));
  bad(base, next({ boxes: [box("b1", line("p2", 7)), box("b2")] }));
  // Минус в одной таре под лишнее в другой.
  bad(base, next({ boxes: [box("b1", line("p1", 10)), box("b2", line("p1", -3))] }));
  // Короб вместе со своей приёмкой и приёмка, переписанная задним числом.
  bad(base, next({ boxes: [box("b2")], receivingEvents: [] }));
  bad(
    base,
    next({ boxes: [box("b1", line("p1", 2)), box("b2")], receivingEvents: [came("e1", 2)] }),
  );
  // Уехавшее не возвращается правкой записи.
  const gone = next({
    boxes: [box("b1", line("p1", 4))],
    outboundBoxes: [{ ...box("o1", line("p1", 3)), shipmentId: "s1" }],
  });
  bad(gone, base);
  // Короб с тем же id второй раз.
  bad(base, next({ boxes: [...base.boxes, base.boxes[0]] }));
  // «Собрано», которое не ушло с полки.
  bad(base, next({ requests: [{ ...base.requests[0], pickedQty: 1 }] }));
});

test("склады сверяются отдельно, открытый склад на счёт не влияет", () => {
  const work = (d) => ({
    boxes: d.boxes,
    receivingEvents: d.receivingEvents,
    requests: d.requests,
  });
  const two = { ...base, warehouseData: { w2: { boxes: [box("c1")] } } };
  const swapped = {
    warehouse: { id: "w2" },
    boxes: [box("c1")],
    warehouseData: { w1: work(base) },
  };
  ok(two, swapped);
  bad(two, {
    ...two,
    boxes: [box("b1", line("p1", 6)), box("b2")],
    warehouseData: { w2: { boxes: [box("c1", line("p1", 1))] } },
  });
});

test("назначенное место: ставится свободно, сборка с него — одна штука", () => {
  const placed = { ...base, placements: { p1: { floorId: "f" }, p2: { floorId: "f" } } };
  ok(base, placed);
  ok(placed, base);
  const pick = (n) => ({
    ...placed,
    placements: { p2: placed.placements.p2 },
    requests: [{ ...base.requests[0], pickedQty: n }],
  });
  ok(placed, pick(1));
  bad(placed, pick(2));
});

test("старое расхождение и плохое количество рядом работать не мешают", () => {
  const old = next({ boxes: [box("b1", line("p1", 99)), box("b2", line("p1", -1))] });
  ok(old, { ...old, requests: [...old.requests, { id: "r2", productId: "p1", qty: 1 }] });
});

test("рейс и отмену приёмки кабинет не заводит, прежние не мешают", () => {
  const forged = (before, after) => deskOnly(stockRows(before), stockRows(after)).length;
  const undo = next({
    boxes: [box("b1"), box("b2")],
    receivingEvents: [came("e1", 7), { ...came("e2", 7), undoes: "нет такой" }],
  });
  ok(base, undo); // книга сходится — поэтому и нужна отдельная проверка
  assert.equal(forged(base, undo), 1);
  assert.equal(forged(undo, undo), 0);
  const gone = next({
    boxes: [box("b1"), box("b2")],
    outboundBoxes: [{ ...box("o1", line("p1", 7)), shipmentId: "выдуман" }],
  });
  ok(base, gone);
  assert.equal(forged(base, gone), 1);
  const loose = next({
    boxes: [box("b1", line("p1", 4)), box("b2")],
    requests: [{ ...base.requests[0], pickedQty: 3, status: "shipped" }],
  });
  assert.equal(forged(base, loose), 1);
  // Списывает и оприходует старший — это его решение, со своими правилами.
  const off = { id: "d1", kind: "shortage", productId: "p1", qty: 2, resolution: "written_off" };
  assert.equal(forged(base, next({ disputes: [off] })), 0);
});
