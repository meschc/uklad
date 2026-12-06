import type { StaffEvent } from "./types";

/**
 * Забытая смена (прогон FBS 04.12, п. 8; решение Кирилла 06.12). Человек ушёл
 * и не закрыл смену — таймер показывал 122 ч, и все они шли в оплату.
 *
 * Смена, которую не закрыли за 12 часов, закрывается сама: концом считается
 * последнее действие человека в эти 12 часов — скан, задание, перерыв,
 * простой. Ушёл через 8 часов — оплачено 8, а не 12. Работал дольше 12, не
 * закрыв смену, — оплачено до 12, остальное старший добавляет поправкой.
 * Смену дольше 12 ч, закрытую самим человеком, не режем, только если он
 * работал всю смену без разрыва больше 2 ч между действиями. Был разрыв
 * (ушёл домой, утром отсканировал и закрыл) — смена кончается последним
 * действием перед первым разрывом и не позже 12 ч (замечание «Безопасности»).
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
    let end: number | null = null;
    if (stop?.type === "shift_end") {
      if (stop.at > limit) {
        // Первый разрыв больше 2 ч между соседними действиями, считая с начала.
        const times = [...actions.map((e) => e.at), stop.at];
        const gap = times.findIndex((t, n) => n > 0 && t - times[n - 1] > CLOSE_GAP_MS);
        if (gap > 0) end = Math.min(times[gap - 1], lastBefore(limit));
      }
    } else {
      const until = stop ? stop.at : now;
      if (until !== undefined && until > limit) end = lastBefore(limit);
    }
    if (end !== null) {
      ends.push({
        id: `auto-end-${staffId}-${start}`,
        staffId,
        type: "shift_end",
        at: end,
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
