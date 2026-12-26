// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusAfterNav } from "../focusTarget";

// Подсветка элемента после перехода по ссылке (Кирилл 29.11).
describe("focusAfterNav", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("находит элемент, появившийся позже, прокручивает к нему и снимает кольцо", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "setTimeout", "Date"] });
    focusAfterNav("integration-ozon");
    await vi.advanceTimersByTimeAsync(100);
    const el = document.createElement("section");
    el.dataset.focusId = "integration-ozon";
    el.scrollIntoView = vi.fn();
    document.body.append(el);
    await vi.advanceTimersByTimeAsync(50);
    expect(el.scrollIntoView).toHaveBeenCalled();
    expect(el.classList.contains("focus-flash")).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.classList.contains("focus-flash")).toBe(false);
  });

  it("не нашёл за 3 секунды — перестаёт искать", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "setTimeout", "Date"] });
    focusAfterNav("nope");
    await vi.advanceTimersByTimeAsync(3500);
    const el = document.createElement("div");
    el.dataset.focusId = "nope";
    document.body.append(el);
    await vi.advanceTimersByTimeAsync(100);
    expect(el.classList.contains("focus-flash")).toBe(false);
  });
});
