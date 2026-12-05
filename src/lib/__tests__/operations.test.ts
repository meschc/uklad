import { describe, expect, it } from "vitest";
import {
  customServiceName,
  customUnitLocked,
  isServiceOn,
  myStaffId,
  operationLog,
  serviceReport,
  taskKinds,
} from "../operations";
import type { OperationFacts } from "../operations";
import type { FulfillmentRequest, OutboundBox, ServiceSettings } from "../types";
import { makeProduct } from "./fixtures";

/**
 * Учёт услуг. Ошибка здесь не видна глазом: неверный отчёт выглядит как
 * обычный и всплывает только в споре с продавцом о счёте.
 */

const A = makeProduct({ id: "p-a", partnerId: "seller-a" });
const B = makeProduct({ id: "p-b", partnerId: "seller-b" });

function facts(over: Partial<OperationFacts> = {}): OperationFacts {
  return {
    tasks: [],
    pallets: [],
    boxes: [],
    receivingEvents: [],
    requests: [],
    shipments: [],
    products: [A, B],
    ...over,
  };
}

const SETTINGS: ServiceSettings = { enabled: {}, prices: {} };
const ALL = { from: 0, to: Number.MAX_SAFE_INTEGER };

describe("operationLog", () => {
  it("собирает приёмку по штукам и продавцу товара", () => {
    const log = operationLog(
      facts({
        receivingEvents: [
          { id: "e1", productId: "p-a", qty: 5, boxId: "b1", timestamp: 10, staffId: "s1" },
          { id: "e2", productId: "p-b", qty: 2, boxId: "b1", timestamp: 20 },
        ],
      }),
    );
    expect(log.map((e) => [e.kind, e.qty, e.partnerId])).toEqual([
      ["item_receiving", 2, "seller-b"],
      ["item_receiving", 5, "seller-a"],
    ]);
  });

  it("отменённый скан приёмки не идёт ни в счёт, ни в выработку (принял 10, отменил, принял 8)", () => {
    const base = { productId: "p-a", boxId: "b1", staffId: "s1" };
    const log = operationLog(
      facts({
        boxes: [
          { id: "b1", barcode: "UK-BOX-1", lines: [{ productId: "p-a", qty: 8 }], createdAt: 1 },
        ],
        receivingEvents: [
          { ...base, id: "e1", qty: 10, timestamp: 10 },
          { ...base, id: "u1", qty: 10, timestamp: 20, undoes: "e1" },
          { ...base, id: "e2", qty: 8, timestamp: 30 },
        ],
      }),
    );
    const rcv = log.filter((e) => e.kind === "item_receiving");
    expect(rcv.map((e) => [e.id, e.qty, e.staffId])).toEqual([["rcv:e2", 8, "s1"]]);
    // Первое принятое место берётся по живому скану, а не по отменённому.
    expect(log.find((e) => e.kind === "cargo_box")?.at).toBe(30);
  });

  it("сборку считает по собранному, а не по заказанному, и пропускает новую", () => {
    const base = { productId: "p-a", createdAt: 1, updatedAt: 5 };
    const log = operationLog(
      facts({
        requests: [
          { ...base, id: "r1", qty: 10, pickedQty: 7, status: "done", partial: true },
          { ...base, id: "r2", qty: 3, status: "new" },
          { ...base, id: "r3", qty: 4, status: "shipped" },
        ],
      }),
    );
    expect(
      log
        .filter((e) => e.kind === "picking")
        .map((e) => e.qty)
        .sort(),
    ).toEqual([4, 7]);
  });

  it("берёт только закрытые задания и датирует их закрытием", () => {
    const log = operationLog(
      facts({
        tasks: [
          { id: "t1", kind: "marking", status: "done", qty: 30, createdAt: 1, doneAt: 50 },
          { id: "t2", kind: "marking", status: "in_progress", qty: 99, createdAt: 1 },
          { id: "t3", kind: "packing", status: "cancelled", qty: 5, createdAt: 1 },
        ],
      }),
    );
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ kind: "marking", qty: 30, at: 50, source: "task" });
  });
});

describe("принятые места", () => {
  it("тара с ярлыком, напечатанным заранее, услугой не считается", () => {
    const log = operationLog(
      facts({
        pallets: [{ id: "pl", barcode: "x", createdAt: 1, boxIds: ["empty"] }],
        boxes: [{ id: "empty", barcode: "UK-BOX-1", createdAt: 1, lines: [] }],
      }),
    );
    expect(log).toEqual([]);
  });

  it("короб считается принятым в день приёмки и за продавцом принятого, даже когда уже пуст", () => {
    const log = operationLog(
      facts({
        boxes: [{ id: "b", barcode: "UK-BOX-2", createdAt: 1, lines: [] }],
        receivingEvents: [{ id: "e", productId: "p-a", qty: 2, boxId: "b", timestamp: 500 }],
      }),
    );
    const box = log.find((e) => e.kind === "cargo_box");
    expect(box?.at).toBe(500);
    expect(box?.partnerId).toBe(log.find((e) => e.kind === "item_receiving")?.partnerId);
  });
});

describe("serviceReport", () => {
  const log = operationLog(
    facts({
      pallets: [{ id: "pl", barcode: "x", createdAt: 100, boxIds: [], shipmentId: "sh" }],
      receivingEvents: [
        { id: "e1", productId: "p-a", qty: 5, boxId: "b", timestamp: 100 },
        { id: "e2", productId: "p-b", qty: 3, boxId: "b", timestamp: 200 },
      ],
      tasks: [{ id: "t", kind: "photo", status: "done", qty: 4, createdAt: 1, doneAt: 100 }],
    }),
  );

  it("умножает количество на цену и складывает итог", () => {
    const r = serviceReport(
      log,
      { enabled: {}, prices: { item_receiving: 2.5, cargo_pallet: 100 } },
      ALL,
    );
    expect(r.rows.map((x) => [x.kind, x.qty, x.sum])).toEqual([
      ["cargo_pallet", 1, 100],
      ["item_receiving", 8, 20],
    ]);
    expect(r.total).toBe(120);
    expect(r.unpriced).toBe(false);
  });

  it("без цены — сумма пустая, а не ноль, и итог помечен неполным", () => {
    const r = serviceReport(log, SETTINGS, ALL);
    expect(r.rows.every((x) => x.sum === null)).toBe(true);
    expect(r.unpriced).toBe(true);
    expect(r.total).toBe(0);
  });

  it("выключенную услугу не выставляет, даже если факт был", () => {
    // Фотофиксация по умолчанию выключена — задание есть, а в счёт оно не идёт.
    expect(serviceReport(log, SETTINGS, ALL).rows.some((x) => x.kind === "photo")).toBe(false);
    const on = serviceReport(log, { enabled: { photo: true }, prices: {} }, ALL);
    expect(on.rows.find((x) => x.kind === "photo")?.qty).toBe(4);
  });

  it("режет по периоду и продавцу", () => {
    const r = serviceReport(log, SETTINGS, { from: 150, to: 300, partnerId: "seller-b" });
    expect(r.rows.map((x) => [x.kind, x.qty])).toEqual([["item_receiving", 3]]);
  });
});

describe("настройка услуг", () => {
  it("явная настройка сильнее значения по умолчанию", () => {
    expect(isServiceOn(SETTINGS, "marking")).toBe(true);
    expect(isServiceOn({ enabled: { marking: false }, prices: {} }, "marking")).toBe(false);
  });

  it("в задания попадают только включённые и не автоматические", () => {
    const kinds = taskKinds(SETTINGS);
    expect(kinds).toContain("marking");
    expect(kinds).not.toContain("picking");
    expect(kinds).not.toContain("packing");
    expect(kinds).not.toContain("photo");
  });
});

describe("serviceSettings при загрузке", () => {
  it("битая настройка выбрасывается, целая остаётся", async () => {
    const { sanitizeDomains } = await import("../data/sanitize");
    expect("serviceSettings" in sanitizeDomains({ serviceSettings: "x" })).toBe(false);
    const ok = { enabled: { marking: true }, prices: {} };
    expect(sanitizeDomains({ serviceSettings: ok }).serviceSettings).toEqual(ok);
  });
});

describe("дата сборки", () => {
  it("услуга сборки датируется сборкой, а не упаковкой или погрузкой", () => {
    const log = operationLog(
      facts({
        requests: [
          {
            id: "r",
            productId: "p-a",
            qty: 2,
            pickedQty: 2,
            status: "shipped",
            createdAt: 1,
            pickedAt: 100,
            updatedAt: 900,
          },
        ],
      }),
    );
    expect(log.find((e) => e.kind === "picking")?.at).toBe(100);
  });
});

describe("отгрузка местами", () => {
  const base = { createdAt: 1, updatedAt: 5, status: "shipped" as const };
  const ship = (over: Record<string, unknown> = {}) => ({
    id: "t",
    destination: "ПВЗ",
    requestIds: ["r1", "r2", "r3"],
    shippedAt: 50,
    ...over,
  });
  const kinds = (log: ReturnType<typeof operationLog>) =>
    log
      .filter((e) => e.kind.startsWith("ship_"))
      .map((e) => [e.kind, e.partnerId])
      .sort();

  it("заказ площадки — одна посылка, сколько бы в нём ни было строк и штук", () => {
    const log = operationLog(
      facts({
        requests: [
          { ...base, id: "r1", productId: "p-a", qty: 1, source: "ozon", externalId: "Z-1" },
          { ...base, id: "r2", productId: "p-a", qty: 5, source: "ozon", externalId: "z-1" },
          { ...base, id: "r3", productId: "p-b", qty: 1, source: "wildberries", externalId: "W-9" },
        ],
        outboundBoxes: [
          {
            id: "ob",
            code: "UK-OUT-1",
            lines: [{ productId: "p-a", qty: 6 }],
            requestIds: ["r1", "r2", "r3"],
            packedBy: [],
            createdAt: 1,
            updatedAt: 1,
            shipmentId: "t",
          },
        ],
        shipments: [ship({ units: ["UK-OUT-1"] })],
      }),
    );
    expect(kinds(log)).toEqual([
      ["ship_parcel", "seller-a"],
      ["ship_parcel", "seller-b"],
    ]);
  });

  it("короб и паллета поставки — местами, продавец по составу", () => {
    const log = operationLog(
      facts({
        boxes: [
          { id: "b1", barcode: "UK-BOX-7", createdAt: 1, lines: [{ productId: "p-b", qty: 3 }] },
        ],
        pallets: [{ id: "pl", barcode: "UK-PLT-2", createdAt: 1, boxIds: ["b1"] }],
        requests: [
          { ...base, id: "r1", productId: "p-a", qty: 6 },
          { ...base, id: "r2", productId: "p-b", qty: 4 },
        ],
        shipments: [
          ship({ requestIds: ["r1", "r2"], units: ["UK-BOX-7", "uk-plt-2", "UK-BOX-99"] }),
        ],
      }),
    );
    expect(kinds(log)).toEqual(
      [
        ["ship_box", "seller-b"],
        // неизвестный короб в машине двух продавцов — без продавца, а не первому
        ["ship_box", undefined],
        ["ship_pallet", "seller-b"],
      ].sort(),
    );
  });

  it("место закрытой сортировки с одними посылками в счёт не идёт (прогон FBS 04.12)", () => {
    const parcel = {
      id: "ob",
      code: "UK-ORD-1",
      lines: [{ productId: "p-a", qty: 1 }],
      requestIds: ["r1"],
      packedBy: [],
      createdAt: 1,
      updatedAt: 1,
      sortCode: "UK-SORT-A-1",
      shipmentId: "t",
    };
    const place = (code: string, kind: "box" | "pallet") => ({
      id: code,
      code,
      lines: [],
      requestIds: [],
      packedBy: [],
      createdAt: 2,
      updatedAt: 2,
      sortCode: "uk-sort-a-1",
      place: kind,
      shipmentId: "t",
    });
    const log = operationLog(
      facts({
        requests: [
          { ...base, id: "r1", productId: "p-a", qty: 1, source: "ozon", externalId: "1" },
        ],
        outboundBoxes: [parcel, place("UK-OUT-A-1-1", "box"), place("UK-OUT-A-1-2", "pallet")],
        shipments: [ship({ requestIds: ["r1"], units: ["UK-OUT-A-1-1", "UK-OUT-A-1-2"] })],
      }),
    );
    expect(kinds(log)).toEqual([["ship_parcel", "seller-a"]]);
  });

  it("место сортировки служит каждый день: вчерашний короб поставки не делает сегодняшнее место платным", () => {
    const box = (over: Partial<OutboundBox> & { id: string; code: string }): OutboundBox => ({
      lines: [],
      requestIds: [],
      packedBy: [],
      createdAt: 1,
      updatedAt: 1,
      sortCode: "UK-SORT-A-1",
      ...over,
    });
    const log = operationLog(
      facts({
        requests: [
          { ...base, id: "r0", productId: "p-b", qty: 4, shipmentId: "day1" },
          { ...base, id: "r1", productId: "p-a", qty: 1, source: "ozon", externalId: "1" },
        ],
        outboundBoxes: [
          // День 1: короб поставки продавца B через то же место.
          box({
            id: "fbo",
            code: "UK-OUT-F",
            lines: [{ productId: "p-b", qty: 4 }],
            requestIds: ["r0"],
            shipmentId: "day1",
          }),
          box({ id: "pl1", code: "UK-OUT-A-1-1", place: "box", shipmentId: "day1" }),
          // День 2: только посылка Ozon.
          box({
            id: "ob",
            code: "UK-ORD-1",
            lines: [{ productId: "p-a", qty: 1 }],
            requestIds: ["r1"],
            shipmentId: "t",
          }),
          box({ id: "pl2", code: "UK-OUT-A-1-1", place: "box", shipmentId: "t" }),
        ],
        shipments: [ship({ requestIds: ["r1"], units: ["UK-ORD-1", "UK-OUT-A-1-1"] })],
      }),
    );
    expect(kinds(log)).toEqual([["ship_parcel", "seller-a"]]);
  });

  it("короб поставки в месте сортировки — коробом, само место сверху не считается", () => {
    const log = operationLog(
      facts({
        requests: [{ ...base, id: "r1", productId: "p-b", qty: 4 }],
        outboundBoxes: [
          {
            id: "fbo",
            code: "UK-OUT-X",
            lines: [{ productId: "p-b", qty: 4 }],
            requestIds: ["r1"],
            packedBy: [],
            createdAt: 1,
            updatedAt: 1,
            sortCode: "UK-SORT-B-1",
            shipmentId: "t",
          },
          {
            id: "pl",
            code: "UK-OUT-B-1-1",
            lines: [],
            requestIds: [],
            packedBy: [],
            createdAt: 2,
            updatedAt: 2,
            sortCode: "UK-SORT-B-1",
            place: "pallet",
            shipmentId: "t",
          },
        ],
        shipments: [ship({ requestIds: ["r1"], units: ["UK-OUT-B-1-1"] })],
      }),
    );
    expect(kinds(log)).toEqual([["ship_box", "seller-b"]]);
  });

  it("место без известного состава считается своим видом: паллета — паллетой", () => {
    const log = operationLog(
      facts({
        requests: [{ ...base, id: "r1", productId: "p-b", qty: 4 }],
        outboundBoxes: [
          {
            id: "pl",
            code: "UK-OUT-C-1-1",
            lines: [],
            requestIds: [],
            packedBy: [],
            createdAt: 2,
            updatedAt: 2,
            sortCode: "UK-SORT-C-1",
            place: "pallet",
            shipmentId: "t",
          },
        ],
        shipments: [ship({ requestIds: ["r1"], units: ["UK-OUT-C-1-1"] })],
      }),
    );
    expect(kinds(log)).toEqual([["ship_pallet", "seller-b"]]);
  });

  it("рейс — расход склада: без продавца и по умолчанию не в счёте", () => {
    const log = operationLog(
      facts({
        requests: [{ ...base, id: "r1", productId: "p-a", qty: 6 }],
        shipments: [ship({ requestIds: ["r1"], units: ["UK-BOX-5"] })],
      }),
    );
    expect(log.find((e) => e.kind === "loading")?.partnerId).toBeUndefined();
    expect(log.find((e) => e.kind === "ship_box")?.partnerId).toBe("seller-a");
    const report = serviceReport(log, SETTINGS, ALL);
    expect(report.rows.map((r) => r.kind)).not.toContain("loading");
    expect(report.rows.map((r) => r.kind)).toContain("ship_box");
  });
});

describe("свои услуги склада", () => {
  const custom = {
    enabled: {},
    prices: { "custom:a": 40 },
    custom: [{ kind: "custom:a" as const, name: "Вложение открытки", unit: "order" as const }],
  };

  it("попадают в задания и в отчёт со своей ценой", () => {
    expect(taskKinds(custom)).toContain("custom:a");
    expect(customServiceName(custom, "custom:a")).toBe("Вложение открытки");
    const report = serviceReport(
      [{ id: "1", kind: "custom:a", qty: 3, at: 10, source: "task" }],
      custom,
      { from: 0, to: 100 },
    );
    expect(report.rows).toEqual([
      { key: "custom:a@40", kind: "custom:a", unit: "order", qty: 3, price: 40, sum: 120 },
    ]);
  });

  it("убранная из каталога не идёт в счёт", () => {
    const gone = { ...custom, custom: [] };
    const report = serviceReport(
      [{ id: "1", kind: "custom:a", qty: 3, at: 10, source: "task" }],
      gone,
      { from: 0, to: 100 },
    );
    expect(report.rows).toEqual([]);
  });
});

describe("myStaffId", () => {
  const staff = [
    { id: "s1", name: "Игорь Панов", role: "", email: "Panov@uklad.ru" },
    { id: "s2", name: "Анна Фролова", role: "" },
  ];
  it("находит вошедшего по почте, иначе по имени", () => {
    expect(myStaffId(staff, { email: "panov@uklad.ru" })).toBe("s1");
    expect(myStaffId(staff, { email: "x@y.ru", name: "Анна Фролова" })).toBe("s2");
    expect(myStaffId(staff, { email: "x@y.ru" })).toBeUndefined();
  });
});

describe("customUnitLocked", () => {
  it("своя услуга без заданий — единицу можно сменить", () => {
    expect(customUnitLocked([{ kind: "picking" }], "custom:x")).toBe(false);
  });
  it("по своей услуге есть задание — единица закреплена", () => {
    expect(customUnitLocked([{ kind: "custom:x" }], "custom:x")).toBe(true);
  });
  it("встроенная услуга сюда не относится", () => {
    expect(customUnitLocked([{ kind: "picking" }], "picking")).toBe(false);
  });
});

describe("упаковка заказа", () => {
  const req = (over: Partial<FulfillmentRequest> & { id: string }): FulfillmentRequest => ({
    productId: "p-a",
    qty: 1,
    status: "done" as const,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });

  it("упакованный заказ сам попадает в отчёт — без задания (прогон FBS 04.12)", () => {
    const log = operationLog(
      facts({
        requests: [
          req({ id: "r1", source: "ozon", externalId: "3997", packedAt: 30, packedBy: "s1" }),
        ],
      }),
    );
    const pack = log.filter((e) => e.kind === "packing");
    expect(pack.map((e) => [e.qty, e.at, e.staffId, e.partnerId])).toEqual([
      [1, 30, "s1", "seller-a"],
    ]);
    const report = serviceReport(log, { enabled: {}, prices: { packing: 22 } }, ALL);
    expect(report.rows.find((r) => r.kind === "packing")?.sum).toBe(22);
  });

  it("заказ из двух строк — одна упаковка, датой первой строки", () => {
    const log = operationLog(
      facts({
        requests: [
          req({ id: "r1", source: "ozon", externalId: "Z-1", packedAt: 40 }),
          req({ id: "r2", productId: "p-b", source: "ozon", externalId: "z-1", packedAt: 35 }),
        ],
      }),
    );
    const pack = log.filter((e) => e.kind === "packing");
    expect(pack).toHaveLength(1);
    expect(pack[0].at).toBe(35);
  });

  it("не упакованный и поставка без номера площадки в упаковку не идут", () => {
    const log = operationLog(
      facts({
        requests: [
          req({ id: "r1", source: "ozon", externalId: "1" }),
          req({ id: "r2", packedAt: 10 }),
        ],
      }),
    );
    expect(log.some((e) => e.kind === "packing")).toBe(false);
  });

  it("старое закрытое задание «Упаковка» не задваивает счёт", () => {
    const log = operationLog(
      facts({
        tasks: [{ id: "t", kind: "packing", status: "done", qty: 5, createdAt: 1, doneAt: 9 }],
        requests: [req({ id: "r1", source: "ozon", externalId: "1", packedAt: 10 })],
      }),
    );
    expect(log.filter((e) => e.kind === "packing").map((e) => e.qty)).toEqual([1]);
  });
});
