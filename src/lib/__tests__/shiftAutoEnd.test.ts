import { describe, expect, it } from "vitest";
import { autoClosedAt, withAutoEnds } from "../shiftAutoEnd";
import { workedMs, shiftState } from "../workstation";
import type { StaffEvent } from "../types";

/**
 * Забытая смена (прогон FBS 04.12, п. 8; Кирилл 06.12): таймер показывал
 * 122 ч, и все они шли в оплату. Смена, не закрытая за 12 ч, закрывается сама
 * по последнему действию человека.
 */
const H = 3_600_000;
let n = 0;
const ev = (type: StaffEvent["type"], at: number, staffId = "ivan"): StaffEvent => ({
  id: `e${n++}`,
  staffId,
  type,
  at,
});

describe("забытая смена", () => {
  it("ушёл через 8 ч и не закрыл: через 122 ч в часах 8, а не 122", () => {
    const e = [ev("shift_start", 0), ev("pick_scan", 3 * H), ev("pick_scan", 8 * H)];
    expect(workedMs(e, "ivan", 0, 122 * H)).toBe(8 * H);
    expect(shiftState(e, "ivan", 122 * H)).toBe("off");
    expect(autoClosedAt(e, "ivan", 122 * H)).toBe(8 * H);
  });

  it("работал 14 ч, не закрыв смену: засчитано 12, остальное — поправкой старшего", () => {
    const e = [ev("shift_start", 0), ev("pick_scan", 11.5 * H), ev("pick_scan", 14 * H)];
    expect(workedMs(e, "ivan", 0, 24 * H)).toBe(11.5 * H);
  });

  it("идущая смена до 12 ч считается до «сейчас», не режется", () => {
    const e = [ev("shift_start", 0)];
    expect(workedMs(e, "ivan", 0, 5 * H)).toBe(5 * H);
    expect(shiftState(e, "ivan", 5 * H)).toBe("on");
    expect(autoClosedAt(e, "ivan", 5 * H)).toBeNull();
  });

  it("забытая смена, потом новая: прошлая — до последнего действия, новая идёт", () => {
    const e = [
      ev("shift_start", 0),
      ev("break_start", 4 * H),
      ev("shift_start", 30 * H),
      ev("pick_scan", 31 * H),
    ];
    // Последнее действие прошлой — уход на перерыв в 4 ч; перерыв не работа.
    expect(workedMs(e, "ivan", 0, 32 * H)).toBe(4 * H + 2 * H);
    expect(shiftState(e, "ivan", 32 * H)).toBe("on");
  });

  it("чужие события конец смены не двигают", () => {
    const e = [ev("shift_start", 0), ev("pick_scan", 9 * H, "olga")];
    const ends = withAutoEnds(e, "ivan", 20 * H).filter((x) => x.auto);
    expect(ends.map((x) => x.at)).toEqual([0]);
  });
});

describe("закрыл утром вчерашнюю смену", () => {
  it("закрытие через 20 ч без работы перед ним — забытая смена, до последнего действия", () => {
    const e = [ev("shift_start", 0)];
    for (let h = 1; h <= 9; h++) e.push(ev("pick_scan", h * H));
    e.push(ev("shift_end", 20 * H));
    expect(workedMs(e, "ivan", 0, 24 * H)).toBe(9 * H);
  });
});

it("ушёл на перерыв и не вернулся: смена закрыта, а не «на перерыве»", () => {
  const e = [ev("shift_start", 0), ev("break_start", 4 * H)];
  expect(shiftState(e, "ivan", 20 * H)).toBe("off");
});

it("ушёл домой, утром один скан и закрыл: конец — последнее действие перед разрывом", () => {
  // Замечание «Безопасности» к #384: 9:00 → действия до 17:00 → разрыв 16 ч → скан и закрытие.
  const e = [ev("shift_start", 9 * H)];
  for (let h = 10; h <= 17; h++) e.push(ev("pick_scan", h * H));
  e.push(ev("pick_scan", 33 * H), ev("shift_end", 33 * H + 5 * 60_000));
  expect(workedMs(e, "ivan", 0, 40 * H)).toBe(8 * H);
});

it("работал без разрывов 14 ч и закрыл сам: не режем", () => {
  const e = [ev("shift_start", 0)];
  for (let h = 1; h <= 14; h++) e.push(ev("pick_scan", h * H));
  e.push(ev("shift_end", 14 * H));
  expect(workedMs(e, "ivan", 0, 24 * H)).toBe(14 * H);
});
