import { describe, expect, test } from "vitest";
import type { Box, ExpectedShipment, FulfillmentRequest, GuideTote, Product } from "@/lib/types";
import { checkToteScan, guideUnit, isLarge, missingUnits, openTotes } from "@/lib/receivingGuide";

/** Какой товар в какую тару: решает программа, приёмщик не выбирает. */
const product = (id: string, over: Partial<Product> = {}) =>
  ({ id, sku: id, name: id, barcode: id, ...over }) as Product;
const shirt = product("shirt", { widthCm: 30, heightCm: 5, depthCm: 20, weightKg: 0.3 });
const shelf = product("shelf", { widthCm: 20, heightCm: 90, depthCm: 30, weightKg: 4 });
const shipment = {
  id: "s1",
  status: "receiving",
  lines: [
    { id: "l1", productId: "shirt", expectedQty: 10, receivedQty: 0 },
    { id: "l2", productId: "shelf", expectedQty: 10, receivedQty: 0 },
  ],
} as unknown as ExpectedShipment;
const req = (id: string, over: Partial<FulfillmentRequest> = {}) =>
  ({
    id,
    productId: "shirt",
    qty: 1,
    status: "new",
    createdAt: 1,
    updatedAt: 1,
    source: "ozon",
    externalId: id,
    ...over,
  }) as FulfillmentRequest;
const box = (id: string, over: Partial<Box> = {}) =>
  ({ id, barcode: id.toUpperCase(), lines: [], ...over }) as unknown as Box;
const tote = (kind: GuideTote["kind"], boxId: string, target?: string): GuideTote => ({
  kind,
  boxId,
  shipmentId: "s1",
  ...(target ? { target } : {}),
});
const data = (over: Partial<Parameters<typeof guideUnit>[1]> = {}) => ({
  shipment,
  requests: [] as FulfillmentRequest[],
  boxes: [box("b1"), box("b2")],
  totes: [] as GuideTote[],
  ...over,
});

describe("крупный товар", () => {
  test("не влезает в ящик 60 × 40 × 40 или тяжелее 15 кг; без размеров — мелкий", () => {
    expect(isLarge(shirt)).toBe(false);
    expect(isLarge(shelf)).toBe(true);
    expect(isLarge(product("x", { weightKg: 16 }))).toBe(true);
    expect(isLarge(product("x"))).toBe(false);
    // Стороны повёрнуты иначе — тот же ящик.
    expect(isLarge(product("x", { widthCm: 40, heightCm: 40, depthCm: 60 }))).toBe(false);
  });
});

describe("куда класть", () => {
  test("есть заказ — на упаковку по размеру, нет — на хранение", () => {
    const requests = [req("o1"), req("o2", { productId: "shelf" })];
    expect(guideUnit(shirt, data({ requests }))).toMatchObject({ kind: "small", requestId: "o1" });
    expect(guideUnit(shelf, data({ requests }))).toMatchObject({ kind: "large", requestId: "o2" });
    expect(guideUnit(shirt, data()).kind).toBe("store");
  });

  test("заказ больше чем из одной штуки — мультизаказ, даже если товар крупный", () => {
    const two = [
      req("a", { externalId: "77" }),
      req("b", { externalId: "77", productId: "shelf" }),
    ];
    expect(guideUnit(shelf, data({ requests: two })).kind).toBe("multi");
    expect(guideUnit(shirt, data({ requests: [req("a", { qty: 2 })] })).kind).toBe("multi");
    // FBO и ручная заявка — не заказ покупателя: по размеру.
    const fbo = req("a", { qty: 12, source: undefined, externalId: undefined, note: "Склад" });
    expect(guideUnit(shirt, data({ requests: [fbo] })).kind).toBe("small");
    // Вторую строку отменили — осталась одна штука.
    const one = [two[0], { ...two[1], status: "cancelled" as const }];
    expect(guideUnit(shirt, data({ requests: one })).kind).toBe("small");
  });

  test("брак, без кода ЧЗ, сверх поставки и не из поставки — на хранение", () => {
    const requests = [req("o1"), req("o2", { productId: "other" })];
    expect(guideUnit(shirt, data({ requests }), { held: true }).kind).toBe("store");
    const full = { ...shipment, lines: [{ ...shipment.lines[0], receivedQty: 10 }] };
    expect(guideUnit(shirt, data({ requests, shipment: full })).kind).toBe("store");
    expect(guideUnit(product("other"), data({ requests })).kind).toBe("store");
  });

  test("у тары на упаковку одно назначение: другое — просим пустую", () => {
    const totes = [tote("small", "b1", "Ozon")];
    const same = guideUnit(shirt, data({ requests: [req("o1")], totes }));
    expect(same.boxId).toBe("b1");
    const other = guideUnit(shirt, data({ requests: [req("o1", { truckDate: 0 })], totes }));
    expect(other).toMatchObject({ kind: "small", target: "Ozon · 01.01", boxId: undefined });
  });

  test("начатую заявку кладём в ту же тару, а начатую у другого не трогаем", () => {
    const started = req("o1", { qty: 2, pickedQty: 1, toteId: "b1", status: "in_progress" });
    const b1 = box("b1", { lines: [{ productId: "shirt", qty: 1 }] });
    const boxes = [b1, box("b2")];
    const totes = [tote("multi", "b1", "Ozon")];
    expect(guideUnit(shirt, data({ requests: [started], boxes, totes })).boxId).toBe("b1");
    expect(guideUnit(shirt, data({ requests: [started], boxes })).kind).toBe("store");
  });
});

describe("скан тары", () => {
  const ctx = (over = {}) => ({ ...data(over), events: [] });
  test("первый раз — любая пустая, потом только назначенная", () => {
    const requests = [req("o1")];
    const first = guideUnit(shirt, data({ requests }));
    expect(checkToteScan(box("b2"), first, ctx({ requests }))).toBeNull();
    const totes = [tote("small", "b1", "Ozon"), tote("store", "b2")];
    const next = guideUnit(shirt, data({ requests, totes }));
    expect(checkToteScan(box("b1"), next, ctx({ requests, totes }))).toBeNull();
    expect(checkToteScan(box("b2"), next, ctx({ requests, totes }))).toEqual({
      key: "recv.guide.wrongKind",
      kind: "store",
    });
    expect(checkToteScan(box("b9"), next, ctx({ requests, totes }))).toEqual({
      key: "recv.guide.wrongTote",
      code: "B1",
    });
  });

  test("чужая, стоящая на полке и непустая тара не подходят", () => {
    const hint = guideUnit(shirt, data());
    const full = box("b1", { lines: [{ productId: "x", qty: 1 }] });
    expect(checkToteScan(full, hint, ctx())).toEqual({ key: "recv.guide.notEmpty" });
    const placed = box("b1", { address: {} as Box["address"] });
    expect(checkToteScan(placed, hint, ctx())).toEqual({ key: "recv.box.placed" });
    const requests = [req("p", { toteId: "b1", pickedQty: 1, qty: 2, status: "in_progress" })];
    expect(checkToteScan(box("b1"), hint, ctx({ requests }))).toEqual({ key: "recv.box.picking" });
  });

  test("сменщик продолжает тару этой же поставки", () => {
    const b1 = box("b1", { lines: [{ productId: "shirt", qty: 1 }] });
    const events = [
      {
        id: "e",
        productId: "shirt",
        qty: 1,
        boxId: "b1",
        timestamp: 1,
        expectedShipmentLineId: "l1",
      },
    ];
    expect(checkToteScan(b1, { kind: "store" }, { ...data({ boxes: [b1] }), events })).toBeNull();
  });
});

test("уехавшая тара забывается, нехватка заказов видна", () => {
  const totes = [tote("store", "b1"), tote("store", "b2")];
  const boxes = [box("b1", { address: {} as Box["address"] }), box("b2")];
  expect(openTotes(data({ totes, boxes })).map((t) => t.boxId)).toEqual(["b2"]);
  const requests = [
    req("a", { externalId: "7", toteId: "b2", pickedQty: 1, status: "done" }),
    req("b", { externalId: "7", productId: "shelf", qty: 2 }),
  ];
  expect(missingUnits(requests, "b2")).toBe(2);
});
