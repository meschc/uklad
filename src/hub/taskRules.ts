import type { HubMap, Task } from "./data";
import { CLOSED } from "./marks";

/** Счёт по задачам Кирилла: что сделано, что горит, что следующее. Без DOM. */

export const doneSteps = (map: HubMap, t: Task) => {
  const mark = map.marks.find((m) => m.id === t.id);
  return new Set(t.steps.filter((s) => mark?.[s.id]).map((s) => s.id));
};
/** Закрыта целиком, даже если не все шаги отмечены. */
export const isClosed = (map: HubMap, t: Task) => !!map.marks.find((m) => m.id === t.id)?.[CLOSED];
export const isDone = (map: HubMap, t: Task) =>
  isClosed(map, t) || doneSteps(map, t).size >= t.steps.length;

/** Дней до срока: 0 — сегодня, меньше нуля — просрочено. */
export function daysLeft(due: string, now = new Date()): number {
  const [y, m, d] = due.split("-").map(Number);
  return Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      86_400_000,
  );
}

export function dueWord(due: string, now = new Date()): string {
  const left = daysLeft(due, now);
  const day = new Date(`${due}T00:00`).toLocaleDateString("ru", { day: "numeric", month: "short" });
  if (left < 0) return `просрочено, было ${day}`;
  if (left === 0) return "сегодня";
  if (left === 1) return "завтра";
  return `до ${day}`;
}

/** Почему задача сейчас не в очереди: отложена словами или ждёт своего дня. */
export function waits(t: Task, now = new Date()): string | undefined {
  if (t.later) return t.later;
  if (!t.from || daysLeft(t.from, now) <= 0) return undefined;
  const day = new Date(`${t.from}T00:00`);
  return `Можно с ${day.toLocaleDateString("ru", { day: "numeric", month: "long" })}`;
}

/** Открытые задачи: сначала те, у кого срок в ближайшие три дня, дальше по важности. */
export function openTasks(map: HubMap, now = new Date()): Task[] {
  const hot = (t: Task) => (t.due && daysLeft(t.due, now) <= 3 ? 0 : 1);
  return map.tasks
    .filter((t) => !waits(t, now) && !isDone(map, t))
    .sort((a, b) => hot(a) - hot(b) || (a.order ?? 99) - (b.order ?? 99));
}

export const stagesOf = (map: HubMap) =>
  [...map.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
