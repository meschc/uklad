import { describe, expect, it } from "vitest";
import { SERVICES, isServiceOn, isServiceOnAt, operationLog, serviceReport } from "../operations";
import { PRICE_FIX_MS, withEnabled, withPrice } from "../servicePrices";
import type { OperationFacts } from "../operations";
import type { ServiceSettings } from "../types";
import { makeProduct } from "./fixtures";

/**
 * Включение услуги в момент услуги: включили или выключили сегодня — счёт за
 * прошлый месяц не меняется. Раньше отчёт брал сегодняшний флаг за любой
 * период: включил — в выставленный счёт доросли операции, о которых не
 * договаривались; выключил — счёт похудел («Безопасность» 28.11).
 */

const DAY = 24 * 60 * 60 * 1000;
const NOV_1 = Date.UTC(2026, 10, 1);
const DEC_1 = Date.UTC(2026, 11, 1);
const OCTOBER = { from: Date.UTC(2026, 9, 1), to: NOV_1 - 1 };
const NOVEMBER = { from: NOV_1, to: DEC_1 - 1 };

const A = makeProduct({ id: "p-a", partnerId: "seller-a" });

function facts(over: Partial<OperationFacts> = {}): OperationFacts {
  return {
    tasks: [],
    pallets: [],
    boxes: [],
    receivingEvents: [],
    requests: [],
    shipments: [],
    products: [A],
    ...over,
  };
}

/** Приёмка по 10 шт: 15 октября и 20 ноября. */
const log = operationLog(
  facts({
    receivingEvents: [
      { id: "oct", productId: "p-a", qty: 10, boxId: "b", timestamp: NOV_1 - 16 * DAY },
      { id: "nov", productId: "p-a", qty: 10, boxId: "b", timestamp: NOV_1 + 19 * DAY },
    ],
  }),
);
const on: ServiceSettings = { enabled: {}, prices: { item_receiving: 5 } };
const off: ServiceSettings = { enabled: { item_receiving: false }, prices: { item_receiving: 5 } };

describe("включение услуги в момент услуги", () => {
  it("включили 1 ноября — октябрь остаётся без неё, ноябрь считается", () => {
    const s = withEnabled(off, "item_receiving", true, NOV_1);
    expect(serviceReport(log, s, OCTOBER).rows).toEqual([]);
    expect(serviceReport(log, s, NOVEMBER).total).toBe(50);
    expect(isServiceOn(s, "item_receiving")).toBe(true);
  });

  it("выключили 1 ноября — октябрьский счёт не похудел", () => {
    const before = serviceReport(log, on, OCTOBER);
    const s = withEnabled(on, "item_receiving", false, NOV_1);
    expect(serviceReport(log, s, OCTOBER)).toEqual(before);
    expect(serviceReport(log, s, OCTOBER).total).toBe(50);
    expect(serviceReport(log, s, NOVEMBER).rows).toEqual([]);
  });

  it("выключили и включили внутри периода — в счёте только включённое время", () => {
    const a = withEnabled(on, "item_receiving", false, NOV_1 + DAY);
    const b = withEnabled(a, "item_receiving", true, NOV_1 + 25 * DAY);
    // Приёмка 20 ноября пришлась на выключенное время.
    expect(serviceReport(log, b, NOVEMBER).rows).toEqual([]);
    expect(serviceReport(log, b, OCTOBER).total).toBe(50);
    expect(isServiceOnAt(b, "item_receiving", NOV_1 + 26 * DAY)).toBe(true);
  });

  it("без истории — сегодняшний флаг или умолчание каталога на всё время", () => {
    expect(isServiceOnAt(on, "item_receiving", 0)).toBe(true);
    expect(isServiceOnAt(on, "photo", NOV_1)).toBe(false);
    expect(isServiceOnAt(off, "item_receiving", NOV_1)).toBe(false);
  });

  it("первая ступень — «как было», а не сегодняшнее умолчание", () => {
    const s = withEnabled(on, "item_receiving", false, NOV_1);
    expect(s.enabledLog?.item_receiving).toEqual([
      { from: 0, on: null },
      { from: NOV_1, on: false },
    ]);
  });

  it("лишний щелчок в окне правки — ступень правится на месте", () => {
    const a = withEnabled(off, "item_receiving", true, NOV_1);
    const back = withEnabled(a, "item_receiving", false, NOV_1 + PRICE_FIX_MS - 1);
    expect(back.enabledLog?.item_receiving).toEqual([{ from: 0, on: false }]);
    expect(serviceReport(log, back, NOVEMBER).rows).toEqual([]);
  });

  it("тот же флаг — история не меняется", () => {
    const s = withEnabled(off, "item_receiving", false, NOV_1);
    expect(s.enabledLog).toBeUndefined();
  });

  it("цена и включение — независимы: новая цена не включает прошлое", () => {
    const s = withPrice(
      withEnabled(off, "item_receiving", true, NOV_1),
      "item_receiving",
      7,
      NOV_1,
    );
    expect(serviceReport(log, s, OCTOBER).rows).toEqual([]);
    expect(serviceReport(log, s, NOVEMBER).total).toBe(70);
  });
});

describe("умолчания каталога", () => {
  // `on: null` в истории включения значит «как defaultOn» (`servicePrices.ts`):
  // сменить defaultOn встроенной услуги — пересчитать все прошлые периоды, и
  // сервер этого не увидит. Менять этот список только вместе с переводом
  // ступеней `null` в явные true/false у всех складов («Безопасность» 29.11).
  it("defaultOn встроенных услуг не меняется молча", () => {
    expect(SERVICES.filter((s) => s.defaultOn).map((s) => s.kind)).toEqual([
      "cargo_pallet",
      "cargo_box",
      "item_receiving",
      "storage_pallet",
      "storage_box",
      "marking",
      "picking",
      "packing",
      "ship_parcel",
      "ship_box",
      "ship_pallet",
      "returns",
    ]);
  });
});
