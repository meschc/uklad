import { describe, expect, test } from "vitest";
import { noteTyped, takeTyped, typedByHand } from "../typedCodes";

const every = (ms: number, n: number) => Array.from({ length: n }, (_, i) => i * ms);

describe("код, набранный руками", () => {
  test("скан — быстрые нажатия, руки — медленные", () => {
    expect(typedByHand(every(8, 13))).toBe(false);
    expect(typedByHand(every(120, 6))).toBe(true);
    // Одна заминка устройства посреди скана — всё ещё скан.
    expect(typedByHand([0, 8, 16, 400, 408, 416])).toBe(false);
    // Вставка блоком со сканера ТСД нажатий не даёт.
    expect(typedByHand([])).toBe(false);
  });

  test("набранное забирает одно действие, второму не достаётся", () => {
    noteTyped(" T-12 ", 1000);
    noteTyped("T-13", 2000);
    expect(takeTyped(3000)).toEqual({ typed: ["T-12", "T-13"] });
    expect(takeTyped(3000)).toEqual({});
  });

  test("код без действия через две минуты забывается", () => {
    noteTyped("T-12", 0);
    expect(takeTyped(121_000)).toEqual({});
  });

  test("бейдж не пишется, у кода маркировки остаётся номер товара", () => {
    noteTyped("uk-stf-secret", 0);
    expect(takeTyped(1)).toEqual({});
    noteTyped("010460123456789021abcDEF", 0);
    expect(takeTyped(1)).toEqual({ typed: ["0104601234567890"] });
  });
});
