/**
 * Приёмка операциями: сервер сам кладёт принятое в тару и ставит тару на
 * место. Ошибка здесь — принятое дважды (снимком и операцией), принятое в
 * тару сборки или на полку мимо приёмки: недостача всплывёт только на
 * инвентаризации.
 */
/* global require, structuredClone */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  applyRecvUnit,
  applyRecvOpen,
  applyRecvPlace,
  applyRecvAttach,
  applyRecvClose,
} = require("../src/cabinet/deskReceive");

const AT = 1_800_000_000_000;
const CELL = { floorId: "f1", moduleId: "m1", shelfIndex: 0, cellIndex: 1 };
const data = () => ({
  warehouse: { floors: [{ id: "f1", modules: [{ id: "m1" }] }] },
  products: [{ id: "p1" }, { id: "p2" }],
  boxes: [
    { id: "b1", barcode: "UK-BOX-1", lines: [] },
    { id: "b2", barcode: "UK-BOX-2", lines: [], sealed: true, shipmentId: "s1" },
    { id: "t1", barcode: "UK-BOX-7", lines: [{ productId: "p1", qty: 1 }] },
  ],
  pallets: [{ id: "pl1", barcode: "UK-PLT-1", boxIds: [] }],
  expectedShipments: [
    {
      id: "s1",
      status: "pending",
      lines: [{ id: "l1", productId: "p1", expectedQty: 5, receivedQty: 0 }],
    },
  ],
  receivingEvents: [],
  requests: [
    { id: "r1", productId: "p1", qty: 1, pickedQty: 1, status: "in_progress", toteId: "t1" },
  ],
});
const unit = (over = {}) => ({
  eventId: "rv-1",
  at: AT,
  productId: "p1",
  qty: 3,
  boxId: "b1",
  shipmentId: "s1",
  lineId: "l1",
  ...over,
});

test("принятое в тару: строка короба, прирост поставки, событие за сотрудником", () => {
  const r = applyRecvUnit(data(), unit(), "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 3 }]);
  const sh = r.data.expectedShipments[0];
  assert.deepEqual([sh.status, sh.lines[0].receivedQty], ["receiving", 3]);
  assert.deepEqual(r.data.receivingEvents, [
    {
      id: "rv-1",
      productId: "p1",
      qty: 3,
      boxId: "b1",
      staffId: "stf-ivan",
      timestamp: AT,
      expectedShipmentLineId: "l1",
    },
  ]);
  // Повтор того же события (пришло снимком) ничего не меняет.
  assert.equal(applyRecvUnit(r.data, unit(), "stf-ivan").data, r.data);
});

test("в невскрытое место, тару на полке и тару сборки не принимается", () => {
  assert.equal(applyRecvUnit(data(), unit({ boxId: "b2" }), "stf-ivan").flag, "tote");
  assert.equal(applyRecvUnit(data(), unit({ boxId: "t1" }), "stf-ivan").flag, "tote");
  const placed = data();
  placed.boxes[0].address = CELL;
  assert.equal(applyRecvUnit(placed, unit(), "stf-ivan").flag, "tote");
});

test("чужой товар строки, закрытая поставка, ноль и неизвестный товар — нельзя", () => {
  assert.equal(applyRecvUnit(data(), unit({ productId: "p2" }), "stf-ivan").flag, "bad");
  assert.equal(applyRecvUnit(data(), unit({ qty: 0 }), "stf-ivan").flag, "bad");
  assert.equal(applyRecvUnit(data(), unit({ qty: 1.5 }), "stf-ivan").flag, "bad");
  assert.equal(
    applyRecvUnit(data(), unit({ productId: "p9", lineId: undefined }), "stf-ivan").flag,
    "bad",
  );
  const closed = data();
  closed.expectedShipments[0].status = "closed";
  assert.equal(applyRecvUnit(closed, unit(), "stf-ivan").flag, "late");
  // Без поставки — свободная приёмка.
  const free = applyRecvUnit(
    data(),
    unit({ shipmentId: undefined, lineId: undefined }),
    "stf-ivan",
  );
  assert.deepEqual(free.data.boxes[0].lines, [{ productId: "p1", qty: 3 }]);
});

test("кроссдок решает поставка: принятое закрывает ждущие заявки, тара становится тарой заказов", () => {
  const d = data();
  d.expectedShipments[0].crossDock = true;
  d.requests = [
    { id: "r2", productId: "p1", qty: 2, status: "new", createdAt: 2 },
    { id: "r3", productId: "p1", qty: 2, status: "new", createdAt: 1, reservedShipmentId: "s1" },
  ];
  const r = applyRecvUnit(d, unit(), "stf-ivan").data;
  const req = Object.fromEntries(r.requests.map((x) => [x.id, [x.pickedQty, x.status]]));
  // Сначала забронированная под эту поставку, потом по старшинству.
  assert.deepEqual(req, { r2: [1, "in_progress"], r3: [2, "done"] });
  assert.deepEqual(r.boxes[0].lines, [{ productId: "p1", qty: 3 }]);
  assert.deepEqual(
    r.requests.map((x) => x.toteId),
    ["b1", "b1"],
  );
  assert.equal(r.receivingEvents[0].qty, 3);
  // Дальше по той же поставке в эту тару принимают, вне её — нет.
  const more = applyRecvUnit(r, unit({ eventId: "rv-2", qty: 1 }), "stf-ivan");
  assert.equal(more.data.requests.find((x) => x.id === "r2").status, "done");
  assert.equal(
    applyRecvUnit(
      r,
      unit({ eventId: "rv-3", shipmentId: undefined, lineId: undefined }),
      "stf-ivan",
    ).flag,
    "tote",
  );
  // Больше, чем ждут заказы, и брак в тару заказов не кладут.
  for (const over of [{ qty: 2 }, { qty: 1, defect: true }]) {
    assert.equal(applyRecvUnit(r, unit({ eventId: "rv-4", ...over }), "stf-ivan").flag, "tote");
  }
  // Ушедшее в заказы отменой скана не забрать.
  const { applyRecvUndo } = require("../src/cabinet/deskReceive");
  const undo = { eventId: "un-1", undoes: "rv-1", at: AT };
  assert.equal(applyRecvUndo(r, undo, "stf-ivan").flag, "late");
});

test("кроссдок не трогает заказ, начатый в другой таре, и другое назначение", () => {
  const d = data();
  d.expectedShipments[0].crossDock = true;
  d.requests = [
    { id: "r1", productId: "p1", qty: 5, pickedQty: 1, toteId: "b9", status: "in_progress" },
    { id: "r2", productId: "p1", qty: 1, status: "new", note: "Тула", createdAt: 1 },
    { id: "r3", productId: "p1", qty: 1, status: "new", note: "Орёл", createdAt: 2 },
  ];
  const r = applyRecvUnit(d, unit({ qty: 1 }), "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(
    r.data.requests.map((x) => [x.pickedQty, x.toteId]),
    [
      [1, "b9"],
      [1, "b1"],
      [undefined, undefined],
    ],
  );
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 1 }]);
});

test("вскрытие места: печать снимается, повтор — то же самое", () => {
  const r = applyRecvOpen(data(), { unitId: "b2", at: AT }).data;
  assert.equal(r.boxes[1].sealed, undefined);
  assert.equal(applyRecvOpen(r, { unitId: "b2", at: AT }).data, r);
  assert.equal(applyRecvOpen(data(), { unitId: "nope", at: AT }).flag, "bad");
});

test("тара в ячейку: только существующая ячейка, переставить стоящую нельзя", () => {
  const r = applyRecvPlace(data(), { boxId: "b1", cell: CELL, at: AT }).data;
  assert.deepEqual(r.boxes[0].address, CELL);
  assert.equal(applyRecvPlace(r, { boxId: "b1", cell: CELL, at: AT }).data, r);
  assert.equal(
    applyRecvPlace(r, { boxId: "b1", cell: { ...CELL, cellIndex: 2 }, at: AT }).flag,
    "tote",
  );
  assert.equal(
    applyRecvPlace(data(), { boxId: "b1", cell: { ...CELL, moduleId: "m9" }, at: AT }).flag,
    "bad",
  );
  assert.equal(
    applyRecvPlace(data(), { boxId: "b1", cell: { ...CELL, floorId: "f9" }, at: AT }).flag,
    "bad",
  );
  // Тару сборки приёмка на полку не ставит.
  assert.equal(applyRecvPlace(data(), { boxId: "t1", cell: CELL, at: AT }).flag, "tote");
});

test("тара на паллету и закрытие поставки — с повтором", () => {
  const a = applyRecvAttach(data(), { boxId: "b1", palletId: "pl1", at: AT }).data;
  assert.deepEqual([a.boxes[0].palletId, a.pallets[0].boxIds], ["pl1", ["b1"]]);
  assert.equal(applyRecvAttach(a, { boxId: "b1", palletId: "pl1", at: AT }).data, a);
  a.pallets.push({ id: "pl2", boxIds: [] });
  assert.equal(applyRecvAttach(a, { boxId: "b1", palletId: "pl2", at: AT }).flag, "bad");
  const c = applyRecvClose(data(), { shipmentId: "s1", at: AT }).data;
  assert.deepEqual(
    [c.expectedShipments[0].status, c.expectedShipments[0].closedAt],
    ["closed", AT],
  );
  assert.equal(applyRecvClose(c, { shipmentId: "s1", at: AT }).data, c);
});

test("один продавец: в поставке — её товар, в таре приёмки — товар одного продавца", () => {
  const d = data();
  d.products = [
    { id: "p1", partnerId: "s1" },
    { id: "p2", partnerId: "s2" },
  ];
  // Без строки, но в поставку продавца s1 — товар s2 нельзя.
  assert.equal(
    applyRecvUnit(d, unit({ productId: "p2", lineId: undefined }), "stf-ivan").flag,
    "mixed",
  );
  // Свободная приёмка в тару, где уже лежит товар другого продавца.
  d.boxes[0].lines = [{ productId: "p1", qty: 1 }];
  assert.equal(
    applyRecvUnit(
      d,
      unit({ productId: "p2", shipmentId: undefined, lineId: undefined }),
      "stf-ivan",
    ).flag,
    "mixed",
  );
});

test("ячейка — на указанном этаже или у источника этажа-алиаса", () => {
  const d = data();
  d.warehouse.floors.push(
    { id: "f2", modules: [{ id: "m2" }] },
    { id: "f3", aliasOf: "f1", modules: [] },
  );
  // Модуль другого этажа под этим этажом не найдётся на плане.
  assert.equal(
    applyRecvPlace(d, { boxId: "b1", cell: { ...CELL, moduleId: "m2" }, at: AT }).flag,
    "bad",
  );
  const alias = { ...CELL, floorId: "f3" };
  assert.deepEqual(
    applyRecvPlace(d, { boxId: "b1", cell: alias, at: AT }).data.boxes[0].address,
    alias,
  );
});

test("расхождение ставит сервер: сверх строки и без поставки — overage, что бы ни прислал стол", () => {
  const { markReceived } = require("../src/cabinet/deskStock");
  const shipments = [
    { id: "s1", lines: [{ id: "l1", productId: "p1", expectedQty: 10, receivedQty: 0 }] },
  ];
  const ev = (id, qty, over = {}) => ({
    id,
    productId: "p1",
    qty,
    expectedShipmentLineId: "l1",
    ...over,
  });
  const out = markReceived(
    shipments,
    [
      ev("old", 5),
      ev("e1", 12, { discrepancy: "shortage" }),
      ev("e2", 3, { expectedShipmentLineId: undefined }),
      ev("e3", 1, { expectedShipmentLineId: "nope" }),
    ],
    new Map([["old", {}]]),
  );
  assert.deepEqual(
    out.map((e) => [e.id, e.discrepancy ?? null]),
    [
      ["old", null],
      ["e1", "overage"],
      ["e2", "overage"],
      ["e3", "overage"],
    ],
  );
  // В пределах строки: недостачу стол отмечает сам, «лишнее» — нет.
  const within = markReceived(
    shipments,
    [ev("a", 4, { discrepancy: "overage" }), ev("b", 6, { discrepancy: "shortage" })],
    new Map(),
  );
  assert.deepEqual(
    within.map((e) => e.discrepancy ?? null),
    [null, "shortage"],
  );
  // Уже принятое на сервере идёт в счёт строки.
  const later = markReceived(
    [{ id: "s1", lines: [{ id: "l1", productId: "p1", expectedQty: 10, receivedQty: 9 }] }],
    [ev("c", 2)],
    new Map(),
  );
  assert.equal(later[0].discrepancy, "overage");
});

test("тара в ячейку: занятую другим товаром — нельзя, к тому же товару — можно", () => {
  const busy = data();
  busy.boxes[0].lines = [{ productId: "p1", qty: 2 }];
  busy.boxes.push({ id: "b9", lines: [{ productId: "p2", qty: 1 }], address: CELL });
  const place = (d) => applyRecvPlace(d, { boxId: "b1", cell: CELL, at: AT });
  assert.equal(place(busy).flag, "busy");
  // Товар лежит прямо в ячейке, без тары.
  const direct = data();
  direct.boxes[0].lines = [{ productId: "p1", qty: 2 }];
  direct.placements = { p2: CELL };
  assert.equal(place(direct).flag, "busy");
  // Рядом тот же товар или пустая тара — докладка, не конфликт.
  const same = data();
  same.boxes[0].lines = [{ productId: "p1", qty: 2 }];
  same.boxes.push({ id: "b8", lines: [{ productId: "p1", qty: 4 }], address: CELL });
  same.boxes.push({ id: "b7", lines: [], address: CELL });
  assert.equal(place(same).flag, undefined);
});

test("кроссдок не отдаёт в заявки лишнее сверх строки: оно ждёт решения старшего", () => {
  const d = data();
  d.expectedShipments[0].crossDock = true;
  d.expectedShipments[0].lines[0].receivedQty = 4;
  d.requests = [{ id: "r2", productId: "p1", qty: 5, status: "new", createdAt: 1 }];
  // Ждали 5, приняли 4, сейчас ещё 3: две лишние, скан целиком остаётся в таре.
  const r = applyRecvUnit(d, unit(), "stf-ivan").data;
  assert.equal(r.requests[0].pickedQty, undefined);
  assert.deepEqual(r.boxes[0].lines, [{ productId: "p1", qty: 3 }]);
  // Без строки поставки карантина нет: принятое идёт в заявки, как раньше.
  const none = applyRecvUnit(d, unit({ lineId: undefined }), "stf-ivan").data;
  assert.equal(none.requests[0].pickedQty, 3);
});

test("брак на приёмке: на учёт в таре, спорным «брак» старшему, не в кроссдок и не в сборку", () => {
  const { freeInBox } = require("../src/cabinet/overageHold");
  const d = data();
  d.expectedShipments[0].crossDock = true;
  d.requests.push({ id: "r2", productId: "p1", qty: 2, status: "new" });
  const r = applyRecvUnit(d, unit({ defect: true }), "stf-ivan");
  assert.equal(r.flag, undefined);
  // Товар на учёте: в таре, поставка получила свои штуки.
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 3 }]);
  assert.equal(r.data.expectedShipments[0].lines[0].receivedQty, 3);
  // Ждущую заявку брак не закрыл.
  assert.equal(r.data.requests.find((x) => x.id === "r2").status, "new");
  assert.deepEqual(r.data.disputes, [
    {
      id: "def-rv-1",
      kind: "not_packable",
      boxId: "b1",
      toteCode: "UK-BOX-1",
      productId: "p1",
      qty: 3,
      raisedBy: "stf-ivan",
      raisedAt: AT,
    },
  ]);
  // Собрать из этой тары нечего, пока старший не решит.
  assert.equal(freeInBox(r.data.disputes, r.data.boxes[0], "p1"), 0);
  // Повтор той же приёмки спорное не задваивает.
  assert.equal(applyRecvUnit(r.data, unit({ defect: true }), "stf-ivan").data, r.data);
  assert.equal(applyRecvUnit(data(), unit({ defect: "yes" }), "stf-ivan").flag, "bad");
});

test("отмена своего скана приёмки: целиком из тары, строка −N, скан остаётся", () => {
  const { applyRecvUndo } = require("../src/cabinet/deskReceive");
  const d = {
    products: [{ id: "p1", partnerId: "s1" }],
    boxes: [{ id: "t1", barcode: "UK-BOX-1", lines: [{ productId: "p1", qty: 10 }] }],
    expectedShipments: [
      {
        id: "sh1",
        status: "receiving",
        lines: [{ id: "l1", productId: "p1", expectedQty: 8, receivedQty: 10 }],
      },
    ],
    receivingEvents: [
      {
        id: "e1",
        productId: "p1",
        qty: 10,
        boxId: "t1",
        staffId: "stf-ivan",
        timestamp: 1,
        expectedShipmentLineId: "l1",
      },
    ],
    disputes: [],
  };
  const body = { eventId: "u1", at: 2, undoes: "e1" };
  assert.equal(applyRecvUndo(d, body, "stf-olga").flag, "not_yours");
  assert.equal(applyRecvUndo(d, { ...body, undoes: "zz" }, "stf-ivan").flag, "bad");
  const r = applyRecvUndo(d, body, "stf-ivan");
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.data.boxes[0].lines, []);
  assert.equal(r.data.expectedShipments[0].lines[0].receivedQty, 0);
  assert.deepEqual(
    r.data.receivingEvents.map((e) => [e.id, e.undoes ?? null, e.qty]),
    [
      ["e1", null, 10],
      ["u1", "e1", 10],
    ],
  );
  // Повтор — то же; второй раз другим ключом — уже отменён.
  assert.equal(applyRecvUndo(r.data, body, "stf-ivan").data, r.data);
  assert.equal(applyRecvUndo(r.data, { ...body, eventId: "u2" }, "stf-ivan").data, r.data);
  // Отмену не отменить.
  assert.equal(
    applyRecvUndo(r.data, { ...body, eventId: "u3", undoes: "u1" }, "stf-ivan").flag,
    "bad",
  );
  // Тара на полке, поставка закрыта, кроссдок увёл — поздно; лишнее у старшего — к нему.
  const placed = structuredClone(d);
  placed.boxes[0].address = { moduleId: "m1", shelfIndex: 0, cellIndex: 0 };
  assert.equal(applyRecvUndo(placed, body, "stf-ivan").flag, "late");
  const closed = structuredClone(d);
  closed.expectedShipments[0].status = "closed";
  assert.equal(applyRecvUndo(closed, body, "stf-ivan").flag, "late");
  const gone = structuredClone(d);
  gone.boxes[0].lines = [{ productId: "p1", qty: 3 }];
  assert.equal(applyRecvUndo(gone, body, "stf-ivan").flag, "late");
  const over = structuredClone(d);
  over.disputes = [
    { id: "ovr-e1", kind: "receive_overage", qty: 2, raisedBy: "stf-ivan", raisedAt: 1 },
  ];
  assert.equal(applyRecvUndo(over, body, "stf-ivan").flag, "disputed");
});

test("отмена скана: две строки одного товара в таре — снимается ровно N", () => {
  const { applyRecvUndo } = require("../src/cabinet/deskReceive");
  const d = {
    products: [{ id: "p1", partnerId: "s1" }],
    boxes: [
      {
        id: "t1",
        barcode: "UK-BOX-1",
        lines: [
          { productId: "p1", qty: 3 },
          { productId: "p1", qty: 4 },
        ],
      },
    ],
    expectedShipments: [],
    receivingEvents: [
      { id: "e1", productId: "p1", qty: 4, boxId: "t1", staffId: "stf-ivan", timestamp: 1 },
    ],
    disputes: [],
  };
  const r = applyRecvUndo(d, { eventId: "u1", at: 2, undoes: "e1" }, "stf-ivan");
  const left = r.data.boxes[0].lines.reduce((n, l) => n + l.qty, 0);
  assert.equal(left, 3);
});

test("приёмка с подсказкой: штука уходит названной заявке и без отметки «кроссдок»", () => {
  const d = data();
  d.requests = [
    { id: "r1", productId: "p1", qty: 2, status: "new", createdAt: 1, note: "Тула" },
    { id: "r2", productId: "p1", qty: 1, status: "new", createdAt: 2, note: "Тула" },
    { id: "r3", productId: "p1", qty: 1, status: "new", createdAt: 3, note: "Орёл" },
  ];
  const one = (id, over) => unit({ eventId: id, qty: 1, ...over });
  // Названа r2, хотя r1 старше: у мультизаказа своя тара.
  const a = applyRecvUnit(d, one("g-1", { requestId: "r2" }), "stf-ivan").data;
  const of = (x, id) => x.requests.find((r) => r.id === id);
  assert.deepEqual([of(a, "r2").status, of(a, "r2").toteId], ["done", "b1"]);
  assert.equal(of(a, "r1").toteId, undefined);
  // Заявку успел закрыть другой — берём подходящую того же назначения.
  const b = applyRecvUnit(a, one("g-2", { requestId: "r2" }), "stf-ivan").data;
  assert.deepEqual([of(b, "r1").pickedQty, of(b, "r1").toteId], [1, "b1"]);
  // Другое назначение в ту же тару и товар без заявки — отказ.
  const c = applyRecvUnit(b, one("g-3", { requestId: "r1" }), "stf-ivan").data;
  assert.equal(of(c, "r1").status, "done");
  assert.equal(applyRecvUnit(c, one("g-4", { requestId: "r3" }), "stf-ivan").flag, "tote");
  assert.equal(applyRecvUnit(c, one("g-5"), "stf-ivan").flag, "tote");
});

test("приёмка с подсказкой: в чужую тару сборки, без строки и с браком заявку не закрыть", () => {
  const d = data();
  d.requests.push({ id: "r2", productId: "p1", qty: 1, status: "new", createdAt: 2 });
  const body = unit({ qty: 1, requestId: "r2" });
  // t1 — тара сборки: по этой поставке в неё не принимали.
  assert.equal(applyRecvUnit(d, { ...body, boxId: "t1" }, "stf-ivan").flag, "tote");
  assert.equal(
    applyRecvUnit(d, { ...body, shipmentId: undefined, lineId: undefined }, "stf-ivan").flag,
    "bad",
  );
  assert.equal(applyRecvUnit(d, { ...body, requestId: { $ne: 1 } }, "stf-ivan").flag, "bad");
  const defect = applyRecvUnit(d, { ...body, defect: true }, "stf-ivan").data;
  assert.equal(defect.requests.find((r) => r.id === "r2").toteId, undefined);
  // Сверх строки поставки — на учёт, но не в заказ.
  d.expectedShipments[0].lines[0].receivedQty = 5;
  const over = applyRecvUnit(d, body, "stf-ivan").data;
  assert.equal(over.requests.find((r) => r.id === "r2").toteId, undefined);
});
