import { useMemo } from "react";
import { useEditor } from "@/lib/store";
import { filterRows, taskListRows, type TaskListRow } from "@/lib/taskList";

/**
 * Все строки «Заданий» из стора. Один источник для экрана и для числа у
 * пункта меню: раньше меню считало только заявки (11), а экран — всё вместе
 * с пересчётом (740), и числа не сходились («Разнести Уклад» 25.12, п. 5).
 */
export function useTaskRows(now: number): TaskListRow[] {
  const expectedShipments = useEditor((s) => s.expectedShipments);
  const requests = useEditor((s) => s.requests);
  const boxes = useEditor((s) => s.boxes);
  const outboundBoxes = useEditor((s) => s.outboundBoxes);
  const tasks = useEditor((s) => s.tasks);
  const disputes = useEditor((s) => s.disputes);
  const receiving = useEditor((s) => s.receiving);
  return useMemo(
    () =>
      taskListRows(
        {
          expectedShipments,
          requests,
          boxes,
          outboundBoxes: outboundBoxes ?? [],
          tasks,
          disputes,
          receiving,
        },
        now,
      ),
    [expectedShipments, requests, boxes, outboundBoxes, tasks, disputes, receiving, now],
  );
}

/** Число у «Заданий» в меню — то же, что на чипе «Все активные». */
export function useOpenTaskCount(now: number): number {
  const rows = useTaskRows(now);
  return useMemo(() => filterRows(rows, "open", now).length, [rows, now]);
}
