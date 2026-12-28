import { describe, expect, it } from "vitest";
// @ts-expect-error скрипт терминала — обычный .mjs без типов
import { summary } from "../../../scripts/hub/summary.mjs";

const base = { version: "0.9.1", commit: "28.12 правка", stale: [], nodes: [], checkpoints: [] };

describe("сводка терминала хаба", () => {
  it("показывает вопросы, работу и последнюю сессию", () => {
    const text = summary({
      ...base,
      nodes: [
        { id: "a", title: "Вопрос", status: "question", launch: "before" },
        { id: "b", title: "Делаем", status: "now" },
        { id: "c", title: "Готовое", status: "done", launch: "before" },
      ],
      checkpoints: [
        { id: "2026-12-01-a", date: "2026-12-01", summary: "старая" },
        { id: "2026-12-28-b", date: "2026-12-28", summary: "свежая", next: ["шаг"] },
      ],
    });
    expect(text).toContain("До запуска осталось: 1");
    expect(text).toMatch(/Ждёт тебя\n {2}• Вопрос/);
    expect(text).toMatch(/В работе\n {2}• Делаем/);
    expect(text).toContain("свежая");
    expect(text).toContain("• шаг");
    expect(text).not.toContain("старая");
    expect(text).not.toContain("Готовое");
  });

  it("не пропускает управляющие символы из карты в терминал", () => {
    const text = summary({
      ...base,
      nodes: [{ id: "a", title: "x\u001b]0;зло\u0007y", status: "now" }],
    });
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[\u001b\u0007]/);
  });

  it("пустая карта и папка без обновления не роняют сводку", () => {
    expect(summary({ ...base, stale: ["uklad"] })).toContain("Не обновилась папка uklad");
  });
});
