import { describe, expect, it } from "vitest";
import { sellerBills } from "../billing";

/**
 * Услуги месяца для счёта. Ошибка здесь — работа из архива выпала из счёта,
 * посчитана дважды или попала другому продавцу.
 */
const at = Date.UTC(2026, 10, 5, 9);
const task = (id: string, partnerId: string, qty = 1) => ({
  id,
  kind: "marking",
  qty,
  partnerId,
  status: "done",
  createdAt: at,
  doneAt: at,
});
const row = (data: Record<string, unknown>) => ({
  w: "w",
  d: "tasks",
  ref: String(data.id),
  pos: 0,
  data,
});
const base = {
  view: {
    warehouse: { partners: [{ id: "a" }, { id: "b" }, { id: "c" }] },
    serviceSettings: { enabled: {}, prices: { marking: 10 }, names: { marking: "Стикеровка" } },
    tasks: [task("1", "a"), task("2", "b", 5)] as unknown[],
  },
  archive: [] as ReturnType<typeof row>[],
  storage: [],
  period: "2026-11",
  now: Date.UTC(2026, 11, 10),
};

describe("услуги месяца по продавцам", () => {
  it("каждому — своё, со своим названием услуги; без услуг продавца нет", () => {
    expect(sellerBills(base).map((b) => [b.partnerId, b.lines[0].name, b.lines[0].qty])).toEqual([
      ["a", "Стикеровка", 1],
      ["b", "Стикеровка", 5],
    ]);
  });

  it("архив добавляется к живому, а запись в обоих местах — одна", () => {
    const archive = [row(task("1", "a")), row(task("3", "a", 7))];
    expect(sellerBills({ ...base, archive })[0].lines[0].qty).toBe(8);
  });

  it("битая запись не роняет расчёт", () => {
    const view = { ...base.view, tasks: [null, { id: 5 }, ...base.view.tasks] };
    expect(sellerBills({ ...base, view })).toHaveLength(2);
    expect(sellerBills({ ...base, view: {} })).toEqual([]);
  });

  it("сумма дней равна количеству строки", () => {
    for (const { lines } of sellerBills(base))
      for (const l of lines) expect(l.days.reduce((n, d) => n + d.qty, 0)).toBe(l.qty);
  });
});
