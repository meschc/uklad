import { describe, expect, it } from "vitest";
import {
  classifySortScan,
  currentSortPoint,
  lastSorted,
  placeCodes,
  planSortUndo,
  shipmentOfPlace,
  sortPointCode,
  sortPoints,
  unsorted,
} from "../sorting";
import { requestDestination } from "../destination";
import type { FulfillmentRequest, OutboundBox } from "../types";

/**
 * Сортировка по местам отгрузки (UK-SORT): посылка не должна лечь в место
 * чужого направления или в закрытую отгрузку, а повторный скан — пройти молча.
 */
const req = (id: string, note: string) => ({ id, note }) as unknown as FulfillmentRequest;
const box = (code: string, requestIds: string[], over: Partial<OutboundBox> = {}) =>
  ({ id: code, code, requestIds, lines: [], ...over }) as unknown as OutboundBox;

const KOL = "WB Коледино";
const requests = [req("r1", KOL), req("r2", KOL), req("r3", "Ozon Хоругвино")];
const P1 = sortPointCode(KOL, 1);

describe("classifySortScan", () => {
  const list = [
    box("UK-ORD-1", ["r1"], { sortCode: P1 }),
    box("UK-ORD-2", ["r2"]),
    box("UK-LBL-3", ["r3"]),
    box("UK-OUT-4", ["r1", "r3"]),
  ];

  it("посылка показывает направление и текущее место, место своего направления принимает", () => {
    expect(classifySortScan(list, requests, null, "uk-ord-2")).toMatchObject({
      kind: "parcel",
      destination: KOL,
      point: P1,
    });
    expect(classifySortScan(list, requests, "UK-ORD-2", P1).kind).toBe("placed");
  });

  it("место другого направления — отказ с его направлением", () => {
    expect(classifySortScan(list, requests, "UK-LBL-3", P1)).toMatchObject({
      kind: "wrong_point",
      pointDestination: KOL,
    });
  });

  it("повтор, порядок сканов и посылка в два места", () => {
    expect(classifySortScan(list, requests, null, "UK-ORD-1").kind).toBe("dup");
    expect(classifySortScan(list, requests, null, P1).kind).toBe("point_first");
    expect(classifySortScan(list, requests, "UK-ORD-2", "UK-LBL-3").kind).toBe("parcel_pending");
    expect(classifySortScan(list, requests, null, "UK-OUT-4").kind).toBe("no_destination");
    expect(classifySortScan(list, requests, null, "UK-OUT-9").kind).toBe("unknown");
  });

  it("закрытая отгрузка не принимает: следующая — новый номер", () => {
    const closed = [...list, box("UK-OUT-X-1", [], { sortCode: P1, place: "pallet" })];
    expect(currentSortPoint(closed, KOL)).toBe(sortPointCode(KOL, 2));
    expect(classifySortScan(closed, requests, "UK-ORD-2", P1)).toMatchObject({
      kind: "point_closed",
      next: sortPointCode(KOL, 2),
    });
    expect(classifySortScan(closed, requests, "UK-ORD-2", sortPointCode(KOL, 2)).kind).toBe(
      "placed",
    );
  });

  it("списки: места и что ещё не разложено", () => {
    expect(sortPoints(list, requests)).toMatchObject([
      { code: P1, destination: KOL, parcels: 1, places: [] },
    ]);
    expect(unsorted(list, requests).map((x) => x.box.code)).toEqual(["UK-ORD-2", "UK-LBL-3"]);
  });
});

describe("грузовые места", () => {
  it("сначала паллеты, потом коробки; ярлык места грузит всю отгрузку", () => {
    const places = placeCodes(P1, 2, 1);
    expect(places.map((p) => p.place)).toEqual(["pallet", "pallet", "box"]);
    expect(places[0].code.startsWith("UK-OUT-")).toBe(true);
    const list = [
      box("UK-ORD-1", ["r1"], { sortCode: P1 }),
      ...places.map((p) => box(p.code, [], { sortCode: P1, place: p.place })),
      box("UK-ORD-2", ["r2"]),
    ];
    expect(shipmentOfPlace(list, places[1].code).map((b) => b.code)).toEqual([
      "UK-ORD-1",
      ...places.map((p) => p.code),
    ]);
  });
});

describe("classifySortScan — заказ отменили после упаковки (23.11)", () => {
  const gone = [{ ...req("r2", KOL), status: "cancelled" } as FulfillmentRequest, req("r1", KOL)];
  const list = [box("UK-ORD-1", ["r1"]), box("UK-ORD-2", ["r2"])];

  it("скан отменённой посылки — стоп, к старшему", () => {
    expect(classifySortScan(list, gone, null, "UK-ORD-2")).toEqual({
      kind: "cancelled",
      code: "UK-ORD-2",
    });
    expect(classifySortScan(list, gone, null, "UK-ORD-1").kind).toBe("parcel");
  });

  it("отмена пришла, пока посылка в руках: место её не принимает", () => {
    expect(classifySortScan(list, gone, "UK-ORD-2", P1).kind).toBe("cancelled");
  });
});

describe("planSortUndo / lastSorted — вынуть свою посылку", () => {
  const list = [
    box("UK-ORD-1", ["r1"], { sortCode: P1, sortedBy: "ivan", updatedAt: 1 }),
    box("UK-ORD-2", ["r2"], { sortCode: P1, sortedBy: "ivan", updatedAt: 2 }),
    box("UK-LBL-3", ["r3"], { sortCode: P1, sortedBy: "olga", updatedAt: 3 }),
  ];
  it("последняя своя, чужую не отдаёт", () => {
    expect(lastSorted(list, "ivan")?.code).toBe("UK-ORD-2");
    expect(planSortUndo(list, "UK-LBL-3", "ivan")).toEqual({ ok: false, problem: "not_yours" });
    expect(planSortUndo(list, "UK-ORD-9", "ivan")).toEqual({ ok: false, problem: "missing" });
    // Старший — любую (Кирилл 27.11).
    expect(planSortUndo(list, "UK-LBL-3", "ivan", true).ok).toBe(true);
  });
  it("закрытая отгрузка — поздно, предлагать нечего", () => {
    const closed = [...list, box("UK-OUT-P", [], { sortCode: P1, place: "pallet" })];
    expect(planSortUndo(closed, "UK-ORD-2", "ivan")).toEqual({ ok: false, problem: "late" });
    expect(lastSorted(closed, "ivan")).toBeUndefined();
  });
});

describe("заказ площадки без своего направления (прогон FBS 29.11)", () => {
  // Заказ Ozon из заявки продавца или из подкачки приходит без `note`: раньше
  // у посылки не было направления, сортировка её не видела, машина не уезжала.
  const ozon = (id: string, truckDate?: number) =>
    ({ id, source: "ozon", truckDate }) as unknown as FulfillmentRequest;
  // 30.11 00:30 по Москве — 29.11 21:30 UTC: день считается по Москве.
  const day = Date.UTC(2026, 10, 29, 21, 30);

  it("площадка и день отгрузки по Москве; комментарий продавца направлением не становится", () => {
    expect(requestDestination(ozon("a", day))).toBe("Ozon · 30.11");
    expect(requestDestination(ozon("a"))).toBe("Ozon");
    const note = { ...ozon("a", day), note: "позвонить перед отгрузкой" };
    expect(requestDestination(note)).toBe("Ozon · 30.11");
    const own = { id: "m", source: "manual", note: " Хоругвино " } as unknown as FulfillmentRequest;
    expect(requestDestination(own)).toBe("Хоругвино");
    expect(requestDestination({ id: "m", source: "manual" } as unknown as FulfillmentRequest)).toBe(
      null,
    );
  });

  it("упакованная посылка заказа Ozon ждёт сортировки, разные дни — разные места", () => {
    const list = [ozon("a", day), ozon("b", day + 86_400_000)];
    const left = unsorted([box("UK-ORD-A", ["a"]), box("UK-ORD-B", ["b"])], list);
    expect(left.map((x) => x.destination)).toEqual(["Ozon · 30.11", "Ozon · 01.12"]);
  });
});
