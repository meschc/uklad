/**
 * Сортировка по местам отгрузки (`sort_place`, `sort_close`): сервер не даёт
 * положить посылку в место другого направления или в закрытую отгрузку и
 * переложить уже разложенную посылку молча.
 */
/* global require, structuredClone */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { applySortClose, applySortPlace, applySortUndo } = require("../src/cabinet/deskSort");

/** Как `targetCode` стола: хеш направления. */
function key(dest) {
  let h = 5381;
  for (const ch of dest.trim().toLowerCase()) h = (Math.imul(h, 33) + ch.charCodeAt(0)) >>> 0;
  return h.toString(36).toUpperCase().padStart(6, "0").slice(-6);
}
const KOL = `UK-SORT-${key("WB Коледино")}-1`;

const data = () => ({
  requests: [
    { id: "r1", note: "WB Коледино" },
    { id: "r2", note: "WB Коледино" },
    { id: "r3", note: "Ozon Хоругвино" },
  ],
  outboundBoxes: [
    { id: "o1", code: "UK-ORD-1", requestIds: ["r1"] },
    { id: "o2", code: "UK-LBL-2", requestIds: ["r2"] },
    { id: "o3", code: "UK-OUT-3", requestIds: ["r3"] },
    { id: "o4", code: "UK-ORD-4", requestIds: ["r1"], shipmentId: "sh1" },
  ],
});
const put = (outboundCode, sortCode) => ({ outboundCode, sortCode, at: 5 });

test("посылка ложится в место своего направления, повтор ничего не меняет", () => {
  const r = applySortPlace(data(), put("uk-ord-1", KOL));
  assert.equal(r.data.outboundBoxes[0].sortCode, KOL);
  assert.equal(applySortPlace(r.data, put("UK-ORD-1", KOL)).data, r.data);
  assert.ok(applySortPlace(r.data, put("UK-LBL-2", KOL)).data);
});

test("место другого направления и переложить разложенную — отказ", () => {
  assert.equal(applySortPlace(data(), put("UK-OUT-3", KOL)).flag, "mixed");
  const r = applySortPlace(data(), put("UK-ORD-1", KOL));
  assert.equal(
    applySortPlace(r.data, put("UK-ORD-1", `UK-SORT-${key("WB Коледино")}-2`)).flag,
    "mixed",
  );
});

test("уехавшая и неизвестная посылка, кривой код места — отказ", () => {
  assert.equal(applySortPlace(data(), put("UK-ORD-4", KOL)).flag, "bad");
  assert.equal(applySortPlace(data(), put("UK-ORD-9", KOL)).flag, "bad");
  assert.equal(applySortPlace(data(), put("UK-ORD-1", "UK-PLT-A")).flag, "bad");
});

test("закрытие заводит места; закрытая отгрузка новых посылок не берёт", () => {
  const placed = applySortPlace(data(), put("UK-ORD-1", KOL)).data;
  const close = { sortCode: KOL, pallets: 1, boxes: 2, placeIds: ["p1", "p2", "p3"], at: 9 };
  const r = applySortClose(placed, close);
  const places = r.data.outboundBoxes.filter((b) => b.place);
  assert.deepEqual(
    places.map((p) => p.place),
    ["pallet", "box", "box"],
  );
  assert.ok(places.every((p) => p.code.startsWith("UK-OUT-") && p.lines.length === 0));
  assert.equal(applySortClose(r.data, close).data, r.data);
  assert.equal(applySortClose(r.data, { ...close, placeIds: ["x1", "x2", "x3"] }).flag, "mixed");
  assert.equal(applySortPlace(r.data, put("UK-LBL-2", KOL)).flag, "mixed");
});

test("пустую отгрузку и кривое число мест не закрыть", () => {
  const close = { sortCode: KOL, pallets: 1, boxes: 0, placeIds: ["p1"] };
  assert.equal(applySortClose(data(), close).flag, "bad");
  const placed = applySortPlace(data(), put("UK-ORD-1", KOL)).data;
  assert.equal(applySortClose(placed, { ...close, placeIds: [] }).flag, "bad");
  assert.equal(applySortClose(placed, { ...close, pallets: 0 }).flag, "bad");
});

test("отменённый после упаковки заказ на место сортировки не ложится (23.11)", () => {
  const d = data();
  d.requests[0].status = "cancelled";
  assert.equal(applySortPlace(d, put("UK-ORD-1", KOL)).flag, "cancelled");
  // Соседняя посылка того же направления ложится как обычно.
  assert.ok(applySortPlace(d, put("UK-LBL-2", KOL)).data);
});

test("вынуть свою посылку: только свою и пока место не закрыто", () => {
  const placed = applySortPlace(data(), put("UK-ORD-1", KOL), "stf-ivan").data;
  assert.equal(placed.outboundBoxes[0].sortedBy, "stf-ivan");
  const undo = { outboundCode: "UK-ORD-1", at: 6 };
  assert.equal(applySortUndo(placed, undo, "stf-olga").flag, "not_yours");
  assert.equal(applySortUndo(placed, { ...undo, outboundCode: "x" }, "stf-ivan").flag, "bad");
  const r = applySortUndo(placed, undo, "stf-ivan");
  assert.equal(r.data.outboundBoxes[0].sortCode, undefined);
  assert.equal(r.data.outboundBoxes[0].sortedBy, undefined);
  // Повтор — ничего не меняет; снова разложить можно.
  assert.equal(applySortUndo(r.data, undo, "stf-ivan").data, r.data);
  assert.ok(applySortPlace(r.data, put("UK-ORD-1", KOL), "stf-ivan").data);
  // Отгрузку закрыли — поздно.
  const close = { sortCode: KOL, pallets: 1, boxes: 0, placeIds: ["p1"], at: 9 };
  const closed = applySortClose(placed, close).data;
  assert.equal(applySortUndo(closed, undo, "stf-ivan").flag, "late");
  // Разложенная до 27.11 (кто клал — неизвестно) — исполнителю не вынуть.
  const old = structuredClone(placed);
  delete old.outboundBoxes[0].sortedBy;
  assert.equal(applySortUndo(old, undo, "stf-ivan").flag, "not_yours");
});

test("старший вынимает любую посылку, исполнитель — только свою", () => {
  const placed = applySortPlace(data(), put("UK-ORD-1", KOL), "stf-ivan").data;
  const undo = { outboundCode: "UK-ORD-1", at: 6 };
  const who = { perms: { "stf-boss": ["goods.decide"], "stf-olga": ["shipping.do"] } };
  assert.equal(applySortUndo(placed, undo, "stf-olga", who).flag, "not_yours");
  const r = applySortUndo(placed, undo, "stf-boss", who);
  assert.equal(r.data.outboundBoxes[0].sortCode, undefined);
  // И разложенную до 27.11 (кто клал — неизвестно), но не в закрытой отгрузке.
  const old = structuredClone(placed);
  delete old.outboundBoxes[0].sortedBy;
  assert.ok(applySortUndo(old, undo, "stf-boss", who).data);
  const close = { sortCode: KOL, pallets: 1, boxes: 0, placeIds: ["p1"], at: 9 };
  const closed = applySortClose(placed, close).data;
  assert.equal(applySortUndo(closed, undo, "stf-boss", who).flag, "late");
});

test("заказ площадки без направления сортируется по площадке и дню (прогон FBS 29.11)", () => {
  // 30.11 00:30 по Москве. Направление — как у стола: «Ozon · 30.11». Код
  // заказа из заявки продавца кончается на `_0` (id `…_0`) — сервер его берёт.
  const day = Date.UTC(2026, 10, 29, 21, 30);
  const d = {
    requests: [
      { id: "z1", source: "ozon", truckDate: day, note: "позвонить перед отгрузкой" },
      { id: "z2", source: "ozon", truckDate: day + 86_400_000 },
    ],
    outboundBoxes: [
      { id: "o1", code: "UK-ORD-C8D7_0", requestIds: ["z1"] },
      { id: "o2", code: "UK-ORD-Z2", requestIds: ["z2"] },
    ],
  };
  const place = `UK-SORT-${key("Ozon · 30.11")}-1`;
  assert.equal(
    applySortPlace(d, put("uk-ord-c8d7_0", place)).data.outboundBoxes[0].sortCode,
    place,
  );
  assert.equal(applySortPlace(d, put("UK-ORD-Z2", place)).flag, "mixed");
});
