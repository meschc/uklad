import { describe, expect, it } from "vitest";
import { operationLog, serviceReport } from "../operations";
import { PRICE_FIX_MS, priceAt, withPrice } from "../servicePrices";
import type { OperationFacts } from "../operations";
import type { ServiceSettings } from "../types";
import { makeProduct } from "./fixtures";

/**
 * Цена услуги в момент услуги (пункт 2.9): поменяли прайс — прошлый месяц
 * не сдвинулся. Ошибка здесь — неверный счёт продавцу, который выглядит как
 * обычный.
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
const base: ServiceSettings = { enabled: {}, prices: { item_receiving: 5 } };

describe("цена в момент услуги", () => {
  it("поменяли цену 10 ноября — октябрь не меняется, ноябрь по новой", () => {
    const before = serviceReport(log, base, OCTOBER);
    const s = withPrice(base, "item_receiving", 7, NOV_1 + 9 * DAY);
    expect(serviceReport(log, s, OCTOBER)).toEqual(before);
    expect(serviceReport(log, s, OCTOBER).total).toBe(50);
    expect(serviceReport(log, s, NOVEMBER).total).toBe(70);
    // В каталоге — сегодняшняя цена.
    expect(s.prices.item_receiving).toBe(7);
  });

  it("смена внутри периода — две строки, от старой цены к новой", () => {
    const s = withPrice(base, "item_receiving", 7, NOV_1);
    const r = serviceReport(log, s, { from: 0, to: DEC_1 });
    expect(r.rows.map((x) => [x.kind, x.qty, x.price, x.sum])).toEqual([
      ["item_receiving", 10, 5, 50],
      ["item_receiving", 10, 7, 70],
    ]);
    expect(new Set(r.rows.map((x) => x.key)).size).toBe(2);
    expect(r.total).toBe(120);
  });

  it("цены не было — «—», а не ноль; появилась позже — прошлое так и остаётся «—»", () => {
    const none: ServiceSettings = { enabled: {}, prices: {} };
    const s = withPrice(none, "item_receiving", 5, NOV_1);
    const oct = serviceReport(log, s, OCTOBER);
    expect(oct.rows[0]?.sum).toBeNull();
    expect(oct.unpriced).toBe(true);
    expect(oct.total).toBe(0);
    expect(serviceReport(log, s, NOVEMBER).rows[0]?.sum).toBe(50);
  });

  it("цену убрали — дальше «—», а прошлое по прежней цене", () => {
    const s = withPrice(base, "item_receiving", null, NOV_1);
    expect(s.prices.item_receiving).toBeUndefined();
    expect(serviceReport(log, s, OCTOBER).total).toBe(50);
    const nov = serviceReport(log, s, NOVEMBER);
    expect(nov.rows[0]?.sum).toBeNull();
    expect(nov.unpriced).toBe(true);
  });

  it("без истории — цена каталога на всё время, как до истории", () => {
    expect(priceAt(base, "item_receiving", 0)).toBe(5);
    expect(priceAt(base, "item_receiving", DEC_1)).toBe(5);
  });

  it("опечатку правят на месте: одна ступень, а не две", () => {
    const t = NOV_1 + 9 * DAY;
    const typo = withPrice(base, "item_receiving", 70, t);
    const fixed = withPrice(typo, "item_receiving", 7, t + PRICE_FIX_MS - 1);
    expect(fixed.priceLog?.item_receiving).toEqual([
      { from: 0, price: 5 },
      { from: t, price: 7 },
    ]);
    // Вернули прежнюю — ступени нет вовсе.
    const back = withPrice(typo, "item_receiving", 5, t + 1000);
    expect(back.priceLog?.item_receiving).toEqual([{ from: 0, price: 5 }]);
  });

  it("позже окна опечатки — новая ступень, прошлая цена остаётся", () => {
    const t = NOV_1;
    const a = withPrice(base, "item_receiving", 6, t);
    const b = withPrice(a, "item_receiving", 7, t + PRICE_FIX_MS);
    expect(b.priceLog?.item_receiving?.map((x) => x.price)).toEqual([5, 6, 7]);
    expect(priceAt(b, "item_receiving", t + 1)).toBe(6);
  });

  it("та же цена — история не растёт", () => {
    const s = withPrice(base, "item_receiving", 5, NOV_1);
    expect(s.priceLog).toBeUndefined();
  });
});
