import { describe, expect, it } from "vitest";
import { addedHoursMs, adjustmentTotals } from "../payExtras";
import { staffReport } from "../staffReport";
import { isPayAdjustment } from "../data/guards";
import { createPayRepository } from "../data/payRepository";
import type { PayAdjustment, StaffEvent, StaffMember } from "../types";

/**
 * Поправка часов старшим (Кирилл 06.12): Иван отработал 14 ч, смена сама
 * закрылась на 12 — старший добавляет 2 ч за день. В отчёте часы системы и
 * поправка — отдельно, сумма по ставке — с поправкой.
 */
const H = 3_600_000;
const fix = (minutes: number, staffId = "ivan", at = 5 * H): PayAdjustment => ({
  id: `p${minutes}`,
  staffId,
  kind: "hours",
  amount: 0,
  minutes,
  reason: "работал после закрытия смены",
  at,
  createdAt: at,
});

describe("поправка часов", () => {
  it("часы системы и поправка — отдельно, по ставке — с поправкой", () => {
    const events: StaffEvent[] = [
      { id: "e1", staffId: "ivan", type: "shift_start", at: 0 },
      { id: "e2", staffId: "ivan", type: "shift_end", at: 4 * H },
    ];
    const staff = [
      { id: "ivan", name: "Иван", role: "Кладовщик", hourlyRate: 300 },
    ] as StaffMember[];
    const [row] = staffReport(events, staff, 0, 24 * H, { unpaidMin: 0 }, [fix(120)]);
    expect(row.paidMs).toBe(4 * H);
    expect(row.addedMs).toBe(2 * H);
    expect(row.earned).toBe(6 * 300);
    // Деньги поправка часов не трогает.
    expect(row.bonus + row.allowance + row.deduction).toBe(0);
  });

  it("убрать можно, но не ниже нуля", () => {
    const staff = [{ id: "ivan", name: "Иван", role: "", hourlyRate: 300 }] as StaffMember[];
    const [row] = staffReport([], staff, 0, 24 * H, { unpaidMin: 0 }, [fix(-180)]);
    expect(row.addedMs).toBe(-3 * H);
    expect(row.earned).toBe(0);
  });

  it("чужая и вне периода — не в счёт; в денежные итоги не попадает", () => {
    const list = [fix(120), fix(60, "olga"), fix(30, "ivan", 30 * H)];
    expect(addedHoursMs(list, "ivan", 0, 24 * H)).toBe(2 * H);
    expect(adjustmentTotals(list, "ivan", 0, 24 * H)).toEqual({
      deduction: 0,
      bonus: 0,
      allowance: 0,
    });
  });

  it("проверка записи: ноль, больше суток и дробные минуты не проходят", () => {
    expect(isPayAdjustment(fix(120))).toBe(true);
    expect(isPayAdjustment(fix(-90))).toBe(true);
    expect(isPayAdjustment(fix(0))).toBe(false);
    expect(isPayAdjustment(fix(25 * 60))).toBe(false);
    expect(isPayAdjustment({ ...fix(120), minutes: 1.5 })).toBe(false);
  });

  it("репозиторий: без причины и с нулём — понятная ошибка", async () => {
    const added: unknown[] = [];
    const repo = createPayRepository({
      get: () => ({ addPayAdjustment: (x: unknown) => (added.push(x), "id") }) as never,
    } as never);
    const base = { staffId: "ivan", kind: "hours" as const, amount: 0, at: 1 };
    expect(await repo.add({ ...base, minutes: 0, reason: "x" })).toMatchObject({
      ok: false,
      error: "pay.err.hours",
    });
    expect(await repo.add({ ...base, minutes: 60, reason: " " })).toMatchObject({
      ok: false,
      error: "pay.err.reason",
    });
    expect(await repo.add({ ...base, minutes: 90.4, reason: "x" })).toMatchObject({ ok: true });
    expect(added).toEqual([{ ...base, minutes: 90, reason: "x" }]);
  });
});
