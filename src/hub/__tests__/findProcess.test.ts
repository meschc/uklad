import { describe, expect, it } from "vitest";
import { PROCESSES } from "../flows";
import { SCREENS, searchProcesses } from "../findProcess";

describe("поиск по процессам", () => {
  it("находит процесс, этап и экран", () => {
    const kinds = new Set(searchProcesses("упаковка").map((h) => h.kind));
    expect(kinds).toContain("step");
    expect(kinds).toContain("screen");
    expect(searchProcesses("не тот товар")[0].to).toBe(`goods/${SCREENS}/wrong`);
    for (const p of PROCESSES) expect(searchProcesses(p.title).map((h) => h.to)).toContain(p.id);
  });

  it("не зависит от окончания, регистра и ё", () => {
    const to = (q: string) => searchProcesses(q).map((h) => h.to);
    expect(to("УПАКОВКУ")).toEqual(to("упаковка"));
    expect(to("приёмка")).toEqual(to("приемка"));
    expect(to("   ")).toEqual([]);
    expect(to("жжжжж")).toEqual([]);
  });

  it("адрес экранов не занят шагом схемы", () => {
    expect(PROCESSES.flatMap((p) => p.steps).filter((s) => s.id === SCREENS)).toEqual([]);
  });
});
