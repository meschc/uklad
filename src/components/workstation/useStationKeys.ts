import { useEffect, useRef } from "react";
import { useEditor } from "@/lib/store";
import { workstationRepository } from "@/lib/data";
import { allowedMarks, shiftState, stationKey, type StationKey } from "@/lib/workstation";

/** Второе нажатие F4 в это окно завершает смену. */
const CONFIRM_MS = 3000;

/**
 * Цифра — кнопка, только если она одна. На экране без поля ввода сканер печатает
 * код в документ, и цифры штрихкода открывали журнал, ставили перерыв и
 * закрывали смену. Ждём столько: за это время сканер уже пришлёт следующий знак.
 */
const ALONE_MS = 150;

/**
 * Кнопки ТСД на рабочем месте (`stationKey`). Завершение смены — двойным
 * нажатием: одна случайная кнопка в кармане не должна закрывать человеку смену.
 */
export function useStationKeys(
  staffId: string | undefined,
  toggle: (panel: "shift" | "log") => void,
) {
  const endArmed = useRef(0);
  const toggleRef = useRef(toggle);
  useEffect(() => {
    toggleRef.current = toggle;
  });

  useEffect(() => {
    if (!staffId) return;
    let alone: number | undefined;
    let lastAt = -Infinity;
    const onKey = (e: KeyboardEvent) => {
      clearTimeout(alone);
      const inRow = performance.now() - lastAt < ALONE_MS;
      lastAt = performance.now();
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const inField = !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
      const action = stationKey(e.key, inField);
      if (!action) return;
      if (/^\d$/.test(e.key)) {
        if (!inRow) alone = window.setTimeout(() => run(action, staffId), ALONE_MS);
        return;
      }
      e.preventDefault();
      run(action, staffId);
    };
    const run = (action: StationKey, id: string) => {
      const s = useEditor.getState();
      const state = shiftState(s.staffEvents, id, Date.now());
      const marks = allowedMarks(state);
      if (action === "shift" || action === "log") return toggleRef.current(action);
      if (action === "break") {
        if (state === "break") return void mark("break_end");
        if (marks.includes("break_start")) return void mark("break_start");
        return toggleRef.current("shift");
      }
      if (!marks.includes("shift_end")) return s.notify("warning", "ws.keys.noShift");
      if (Date.now() - endArmed.current > CONFIRM_MS) {
        endArmed.current = Date.now();
        return s.notify("warning", "ws.keys.endAgain");
      }
      endArmed.current = 0;
      void mark("shift_end");
    };
    const mark = async (type: "break_start" | "break_end" | "shift_end") => {
      const res = await workstationRepository.mark(type);
      useEditor
        .getState()
        .notify(res?.ok ? "success" : "error", res?.ok ? `ws.ev.${type}` : "ws.markRejected");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(alone);
      window.removeEventListener("keydown", onKey);
    };
  }, [staffId]);
}
