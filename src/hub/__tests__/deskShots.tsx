import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import { WorkstationScreen } from "@/components/workstation/WorkstationScreen";
import { missing, play } from "../screens/play";
import type { ShotGroup } from "../screens/types";

/**
 * Кадры стола доходят до своих шагов на настоящем экране. Упал — правка стола
 * поменяла шаги: поправьте кадр в `src/hub/screens/<стол>.ts` в том же PR,
 * иначе в хабе он покажет ошибку вместо экрана. У каждого стола свой файл
 * `screens.<стол>.test.tsx`: кадры ждут экран по-настоящему, а файлы vitest
 * гоняет одновременно.
 */
export function checkShots(group: ShotGroup) {
  const seed = useEditor.getState();
  const quick = () => new Promise<void>((r) => setTimeout(r, 0));

  afterEach(() => {
    cleanup();
    useEditor.setState(seed, true);
  });

  describe(`экраны стола: ${group.title}`, () => {
    // Запас по времени — чтобы сломанный кадр назвал причину, а не «тайм-аут».
    test.each(group.shots)("$title", { timeout: 15_000 }, async (shot) => {
      render(<WorkstationScreen />);
      await play(shot.acts, quick);
      // Подсказку сначала закрывает вспышка «принято» (2,2 с): ждём по-настоящему.
      expect(await missing(shot.see)).toBeNull();
    });
  });
}
