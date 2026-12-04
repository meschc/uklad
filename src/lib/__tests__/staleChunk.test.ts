import { describe, expect, it, vi } from "vitest";
import { handledAsStaleChunk, isStaleChunk } from "../staleChunk";

describe("isStaleChunk", () => {
  it("узнаёт устаревший кусок сборки в Safari, Chrome и Firefox", () => {
    expect(isStaleChunk(new TypeError("Importing a module script failed."))).toBe(true);
    expect(
      isStaleChunk(new TypeError("Failed to fetch dynamically imported module: /app/assets/x.js")),
    ).toBe(true);
    expect(isStaleChunk(new TypeError("error loading dynamically imported module"))).toBe(true);
  });

  it("обычную ошибку экрана не считает устаревшей сборкой", () => {
    expect(isStaleChunk(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isStaleChunk(undefined)).toBe(false);
  });
});

describe("handledAsStaleChunk", () => {
  it("устаревший кусок — перезагрузка без отчёта; второй раз подряд — уже отчёт", () => {
    const reload = vi.fn();
    const store = new Map<string, string>();
    vi.stubGlobal("window", { location: { reload } });
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    const stale = new TypeError("Failed to fetch dynamically imported module: /app/assets/x.js");
    expect(handledAsStaleChunk(stale)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // Перезагрузка не помогла (нет сети) — не зацикливаемся, ошибка идёт в отчёт.
    expect(handledAsStaleChunk(stale)).toBe(false);
    expect(handledAsStaleChunk(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
