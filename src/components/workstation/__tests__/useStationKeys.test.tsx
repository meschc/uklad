// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fireEvent, renderHook } from "@testing-library/react";
import { useStationKeys } from "../useStationKeys";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const press = (...keys: string[]) =>
  keys.forEach((key) => fireEvent.keyDown(document.body, { key }));

test("цифры штрихкода — не кнопки ТСД, а одна цифра — кнопка", () => {
  const toggle = vi.fn();
  renderHook(() => useStationKeys("stf-1", toggle));

  // Сканер без поля ввода печатает код в документ: 1 — смена, 3 — журнал.
  press(..."4601234567893", "Enter");
  vi.advanceTimersByTime(1000);
  expect(toggle).not.toHaveBeenCalled();

  press("3");
  vi.advanceTimersByTime(200);
  expect(toggle).toHaveBeenCalledExactlyOnceWith("log");

  press("F1");
  expect(toggle).toHaveBeenLastCalledWith("shift");
});
