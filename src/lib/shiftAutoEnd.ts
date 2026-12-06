import type { StaffEvent } from "./types";

/**
 * Забытая смена (прогон FBS 04.12, п. 8; решение Кирилла 06.12). Человек ушёл
 * и не закрыл смену — таймер показывал 122 ч, и все они шли в оплату.
 *
 * Смена, которую не закрыли за 12 часов, закрывается сама: концом считается
 * последнее действие человека в эти 12 часов — скан, задание, перерыв,
 * простой. Ушёл через 8 часов — оплачено 8, а не 12. Работал дольше 12, не
 * закрыв смену, — оплачено до 12, остальное старший добавляет поправкой.
 * Смену, закрытую самим человеком, не режем, если он закрыл её за работой
 * (последнее действие не раньше чем за 2 ч до закрытия). Закрыл утром
 * вчерашнюю — это забытая смена, она тоже кончается последним действием.
 *
 * Конец досчитывается в расчёте и в данные не пишется: поправить его можно
 * только поправкой часов, а не правкой журнала смен. Открытая последняя
 * смена закрывается, только если расчёт знает «сейчас» (`now`): часы за окно
 * считают до конца окна, таймер смены — до текущего времени.
 */
const MAX_SHIFT_MS = 12 * 3_600_000;
/** Закрытие сменой позже 12 ч считается настоящим, если до него работали. */
const CLOSE_GAP_MS = 2 * 3_600_000;

/** События сотрудника вместе с досчитанными концами забытых смен (`auto: true`). */
export function withAutoEnds(
  events: readonly StaffEvent[],
  staffId: string,
  now?: number,
): StaffEvent[] {
  const own = events.filter((e) => e.staffId === staffId).sort((a, b) => a.at - b.at);
  const ends: StaffEvent[] = [];
  for (let i = 0; i < own.length; i++) {
    if (own[i].type !== "shift_start") continue;
    const start = own[i].at;
    const limit = start + MAX_SHIFT_MS;
    // Чем смена кончилась: своим закрытием, новой сменой или ничем (идёт).
    let k = i + 1;
    while (k < own.length && own[k].type !== "shift_start" && own[k].type !== "shift_end") k++;
    const stop = own[k];
    const actions = own.slice(i, k);
    const lastBefore = (t: number) =>
      actions.reduce((m, e) => (e.at <= t && e.at > m ? e.at : m), start);
    let forgotten: boolean;
    if (stop?.type === "shift_end") {
      forgotten = stop.at > limit && stop.at - lastBefore(stop.at) > CLOSE_GAP_MS;
    } else {
      const until = stop ? stop.at : now;
      forgotten = until !== undefined && until > limit;
    }
    if (forgotten) {
      ends.push({
        id: `auto-end-${staffId}-${start}`,
        staffId,
        type: "shift_end",
        at: lastBefore(limit),
        auto: true,
      });
    }
  }
  if (ends.length === 0) return own;
  // Досчитанный конец — после последнего действия в ту же миллисекунду
  // (уход на перерыв не должен остаться последней отметкой смены).
  return [...own, ...ends].sort((a, b) => a.at - b.at || (a.auto ? 1 : b.auto ? -1 : 0));
}

/**
 * Когда система закрыла последнюю смену сотрудника, если её закрыла система;
 * иначе `null` (закрыл сам, смена идёт или смен не было).
 */
export function autoClosedAt(
  events: readonly StaffEvent[],
  staffId: string,
  now: number = Date.now(),
): number | null {
  const last = withAutoEnds(events, staffId, now)
    .filter((e) => e.type === "shift_start" || e.type === "shift_end")
    .at(-1);
  return last?.auto ? last.at : null;
}
