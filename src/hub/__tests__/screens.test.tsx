// @vitest-environment jsdom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import { WorkstationScreen } from "@/components/workstation/WorkstationScreen";
import { GROUPS } from "../screens/shots";
import { missing, play } from "../screens/play";

/**
 * Кадры «Экранов стола» доходят до своих шагов на настоящем экране. Упал —
 * правка стола поменяла шаги: поправьте кадр в `src/hub/screens/shots.ts` в
 * том же PR, иначе в хабе он покажет ошибку вместо экрана.
 */
const seed = useEditor.getState();
const quick = () => new Promise<void>((r) => setTimeout(r, 0));

afterEach(() => {
  cleanup();
  useEditor.setState(seed, true);
});

describe.each(GROUPS)("экраны стола: $title", (group) => {
  test.each(group.shots)("$title", async (shot) => {
    render(<WorkstationScreen />);
    await play(shot.acts, quick);
    // Подсказку сначала закрывает вспышка «принято» (2,2 с): ждём по-настоящему.
    expect(await missing(shot.see)).toBeNull();
  });
});
