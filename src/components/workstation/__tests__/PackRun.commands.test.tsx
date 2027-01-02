// @vitest-environment jsdom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import { deskCommandCode, type DeskCommand } from "@/lib/deskCommands";
import { pendingLabel } from "@/lib/packing";
import { PACK } from "@/hub/screens/pack";
import { play } from "@/hub/screens/play";
import type { Act } from "@/hub/screens/types";
import { WorkstationScreen } from "../WorkstationScreen";

/** Упаковка без мыши: команды сканируют с монитора (Кирилл 02.01.2027). */
const seed = useEditor.getState();
const quick = () => new Promise<void>((r) => setTimeout(r, 0));
const shot = (id: string) => PACK.shots.find((s) => s.id === id)!.acts;
const cmd = (c: DeskCommand): Act => ({ scan: deskCommandCode(c) });
/** Неразрывные пробелы ставит вёрстка текстов: сравниваем без них. */
const alertText = () => screen.getByRole("alert").textContent?.replace(/\u00a0/g, " ");
const session = () => useEditor.getState().packSession!;
const open = async (...acts: Act[]) => {
  render(<WorkstationScreen />);
  await play(acts, quick);
};

afterEach(() => {
  cleanup();
  useEditor.setState(seed, true);
});

describe("команды упаковки кодом с монитора", { timeout: 20_000 }, () => {
  test("на столе нет поля ввода: клавиатура сама не вылезает", async () => {
    await open(...shot("item"));
    expect(document.querySelector("main input")).toBeNull();
  });

  test("брак: переспросить, «нет» ничего не меняет, «да» отмечает", async () => {
    await open(...shot("label"), cmd("defect"));
    expect(screen.getByText("Отметить как брак?")).toBeTruthy();
    await play([cmd("no")], quick);
    expect(session().rejects).toHaveLength(0);
    expect(pendingLabel(session())).not.toBeNull();
    await play([cmd("defect"), cmd("yes")], quick);
    expect(session().rejects.map((r) => r.reason)).toEqual(["defect"]);
    expect(pendingLabel(session())).toBeNull();
  });

  test("пока спрашиваем про брак, скан этикетки штуку не закрывает", async () => {
    await open(...shot("defect"), { scan: (s) => pendingLabel(s.packSession!) ?? undefined });
    expect(session().units[0].confirmedAt).toBeFalsy();
    expect(alertText()).toBe("Сначала ответьте: это брак или нет");
  });

  test("«отменить последнюю» снимает упакованную штуку", async () => {
    await open(...shot("labelled"));
    expect(session().units).toHaveLength(1);
    await play([cmd("undo")], quick);
    expect(session().units).toHaveLength(0);
  });

  test("команда не к месту отвечает жёлтым и ничего не меняет", async () => {
    await open(...shot("item"), cmd("done"));
    expect(alertText()).toBe("Этот код сейчас не действует");
    expect(session().units).toHaveLength(0);
  });

  test("весь товар упакован — короб закрывается своим сканом", async () => {
    await open(...shot("item"));
    const s = useEditor.getState();
    const box = s.boxes.find((b) => b.id === session().sourceBoxId)!;
    const line = box.lines.find((l) => l.qty > 0)!;
    // Оставляем в таре одну штуку, чтобы не сканировать одиннадцать.
    useEditor.setState({
      boxes: s.boxes.map((b) => (b.id === box.id ? { ...b, lines: [{ ...line, qty: 1 }] } : b)),
    });
    const barcode = s.products.find((p) => p.id === line.productId)!.barcode;
    await play(
      [
        { scan: barcode },
        { scan: (x) => pendingLabel(x.packSession!) ?? undefined },
        { scan: session().targetCode },
      ],
      quick,
    );
    expect(useEditor.getState().packSession).toBeNull();
  });
});
