import { describe, expect, it } from "vitest";
import type { Account, Partner } from "../types";
import {
  buildInvoiceDoc,
  isClosed,
  liveInvoice,
  monthRange,
  priceLines,
  recentMonths,
  termsOf,
} from "../sellerInvoices";

/**
 * Счёт продавцу: месяц по Москве, суммы в копейках, стороны. Ошибка здесь —
 * счёт за неоконченный месяц, тихий ноль вместо услуги без цены или налог,
 * которого склад не платит.
 */
const account: Account = {
  type: "company",
  name: "Иван",
  org: "ООО Склад",
  inn: "7700000000",
  bik: "044525225",
  bankName: "Банк",
  bankAccount: "40702810000000000000",
};
const partner: Partner = { id: "p1", name: "Ромашка", legalName: "ООО Ромашка", inn: "5000000001" };
const line = {
  name: "Сборка",
  unit: "piece",
  qty: 3,
  price: 10.1,
  days: [{ day: "2026-11-05", qty: 3 }],
};

describe("месяц счёта", () => {
  it("границы — по Москве, без щелей между месяцами", () => {
    const nov = monthRange("2026-11");
    const dec = monthRange("2026-12");
    expect(nov.from).toBe(Date.UTC(2026, 9, 31, 21));
    expect(dec.from).toBe(nov.to + 1);
  });

  it("закрыт только прошедший месяц; полночь 1-го по Москве уже новый", () => {
    expect(isClosed("2026-11", Date.UTC(2026, 10, 30, 20, 59))).toBe(false);
    expect(isClosed("2026-11", Date.UTC(2026, 10, 30, 21, 0))).toBe(true);
  });

  it("список месяцев: текущий первым, через границу года", () => {
    expect(recentMonths(Date.UTC(2027, 0, 10), 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
});

describe("суммы и стороны", () => {
  it("копейки без накопления ошибки float", () => {
    const out = priceLines([line, { ...line, qty: 1, price: 0.1 }], null);
    expect(out).toMatchObject({ totalKopecks: 3030 + 10, vatKopecks: 0 });
  });

  it("услуга без цены и нулевой счёт — отказ, а не ноль", () => {
    expect(priceLines([{ ...line, price: null }], null)).toBe("unpriced");
    expect(priceLines([], null)).toBe("empty");
  });

  it("НДС по умолчанию — без НДС; ставка — в том числе", () => {
    expect(termsOf(account).vatRate).toBeNull();
    expect(termsOf({ ...account, vatRate: 18 }).vatRate).toBeNull();
    expect(priceLines([{ ...line, qty: 1, price: 122 }], 22)).toMatchObject({ vatKopecks: 2200 });
  });

  it("без банка склада или ИНН продавца счёта нет", () => {
    const base = { number: 1, period: "2026-11", warehouseName: "Склад", lines: [line] };
    expect(buildInvoiceDoc({ ...base, account: { ...account, bankAccount: "" }, partner })).toBe(
      "requisites",
    );
    expect(buildInvoiceDoc({ ...base, account, partner: { id: "p", name: "Без ИНН" } })).toBe(
      "customer_requisites",
    );
    const doc = buildInvoiceDoc({ ...base, account, partner });
    expect(typeof doc === "object" && doc.customer.name).toBe("ООО Ромашка");
    expect(typeof doc === "object" && doc.lines[0].days).toEqual(line.days);
  });

  it("нет реквизита склада — нет счёта; длинный реквизит обрезан", () => {
    const base = { number: 1, period: "2026-11", warehouseName: "Склад", lines: [line], partner };
    for (const k of ["inn", "bik", "bankName", "bankAccount"] as const) {
      expect(buildInvoiceDoc({ ...base, account: { ...account, [k]: "" } })).toBe("requisites");
    }
    const doc = buildInvoiceDoc({ ...base, account: { ...account, org: "я".repeat(5000) } });
    expect(typeof doc === "object" && doc.executor.name.length).toBe(300);
  });

  it("живой счёт — не отменённый", () => {
    const inv = (id: string, cancelledAt?: number) =>
      ({ id, warehouseId: "w", partnerId: "p1", period: "2026-11", cancelledAt }) as never;
    expect(liveInvoice([inv("a", 1), inv("b")], "w", "p1", "2026-11")).toMatchObject({ id: "b" });
    expect(liveInvoice([inv("a", 1)], "w", "p1", "2026-11")).toBeUndefined();
  });
});
