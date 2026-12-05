// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { useEditor } from "@/lib/store";
import { blankCabinet } from "../serverSync";

/**
 * Прогон FBS 04.12, п. 18: в новой компании первая тара получила номер
 * UK-BOX-741 — счётчик остался от демо. Пустой кабинет начинает номера с нуля.
 */
describe("пустой кабинет новой компании", () => {
  test("счётчики тары и паллет — с нуля, а не от демо", () => {
    const demo = { ...useEditor.getState(), boxSeq: 740, palletSeq: 12 };
    const blank = blankCabinet(demo as never, "owner@sklad.ru");
    expect(blank.boxSeq).toBe(0);
    expect(blank.palletSeq).toBe(0);
    expect(blank.boxes).toEqual([]);
  });
});
