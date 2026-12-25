import { describe, expect, it } from "vitest";
import { entryRate, serviceReport, serviceSpec, unitAt } from "../operations";
import { withPrice, withUnit } from "../servicePrices";
import type { OperationEntry, ServiceSettings } from "../types";

/**
 * «За что» платят — в момент заведения задания: сменили штуки на паллеты —
 * «10 штук» в прошлом счёте не стали «10 паллетами» и не подорожали.
 */
const T = Date.UTC(2026, 11, 10);
const HOUR = 3_600_000;
const base: ServiceSettings = { enabled: { photo: true }, prices: { photo: 50 } };
const changed = withUnit(base, "photo", "pallet", 900, T);

const entry = (over: Partial<OperationEntry>): OperationEntry => ({
  id: "e",
  kind: "photo",
  qty: 10,
  at: T - HOUR,
  createdAt: T - 2 * HOUR,
  source: "task",
  ...over,
});
const all = { from: 0, to: T + 100 * HOUR };
const rows = (log: OperationEntry[], s: ServiceSettings) =>
  serviceReport(log, s, all).rows.map((r) => [r.unit, r.qty, r.price, r.sum]);

describe("единица услуги в момент задания", () => {
  it("смена единицы не трогает прошлый отчёт", () => {
    const log = [entry({})];
    expect(serviceReport(log, changed, all)).toEqual(serviceReport(log, base, all));
    expect(serviceSpec("photo", changed)?.unit).toBe("pallet");
  });

  it("новые задания — по новой единице, отдельной строкой", () => {
    const log = [entry({}), entry({ id: "n", qty: 2, at: T + HOUR, createdAt: T + 1 })];
    expect(rows(log, changed)).toEqual([
      ["unit", 10, 50, 500],
      ["pallet", 2, 900, 1800],
    ]);
  });

  it("задание, заведённое до смены и закрытое после, — в прежней единице по прежней цене", () => {
    expect(rows([entry({ at: T + 50 * HOUR })], changed)).toEqual([["unit", 10, 50, 500]]);
  });

  it("одна цена у двух единиц — всё равно две строки", () => {
    const s = withUnit(base, "photo", "box", 50, T);
    const log = [entry({}), entry({ id: "n", at: T + HOUR, createdAt: T + 1 })];
    expect(rows(log, s).map((r) => r[0])).toEqual(["unit", "box"]);
  });

  it("правка цены сразу после смены не меняет цену прежней единицы", () => {
    // Цену поставили минуту назад: окно опечатки ещё открыто.
    const fresh = withPrice(base, "photo", 60, T - 60_000);
    const s = withPrice(withUnit(fresh, "photo", "box", 60, T), "photo", 700, T + 60_000);
    expect(entryRate(s, entry({ at: T + HOUR }))).toEqual({ unit: "unit", price: 60 });
    expect(entryRate(s, entry({ at: T + HOUR, createdAt: T + HOUR }))).toEqual({
      unit: "box",
      price: 700,
    });
  });

  it("новой единице цену не дали — «—», а не прежняя цена", () => {
    const s = withUnit(base, "photo", "box", null, T);
    const r = serviceReport([entry({ at: T + HOUR, createdAt: T + HOUR })], s, all);
    expect(r.rows[0]).toMatchObject({ unit: "box", price: null, sum: null });
  });

  it("своя услуга: база — её единица, а не первая ступень", () => {
    const kind = "custom:x" as const;
    const own: ServiceSettings = {
      enabled: {},
      prices: {},
      custom: [{ kind, name: "Своя", unit: "box" }],
    };
    const s = withUnit(own, kind, "trip", null, T);
    expect(s.custom).toEqual(own.custom);
    expect(unitAt(s, kind, T - 1)).toBe("box");
    expect(unitAt(s, kind, T)).toBe("trip");
  });

  it("единица автоуслуги не меняется даже записанной историей", () => {
    const s: ServiceSettings = { ...base, unitLog: { picking: [{ from: 1, unit: "pallet" }] } };
    expect(unitAt(s, "picking", T)).toBe(unitAt(base, "picking", T));
    expect(serviceSpec("picking", s)?.unit).toBe(serviceSpec("picking")?.unit);
  });
});
