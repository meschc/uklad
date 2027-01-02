import { useSyncExternalStore } from "react";
import { beep, beepNotes } from "./beep";

/**
 * Сигнал скана рамкой рабочего места: три уровня, у каждого свой смысл.
 *
 * - принято — звук, а рамка без цвета (Кирилл 02.01: зелёный отвлекает и
 *   ничего не говорит); прошлый жёлтый или красный гаснет;
 * - жёлтый — с товаром всё в порядке, отсканировано не то: тара вместо
 *   товара, не та или пустая тара, не тот порядок (сначала этикетка),
 *   лишняя штука;
 * - красный — с товаром что-то не так: его нет в таре, код чужой, короб не
 *   того назначения, повтор на погрузке.
 *
 * Жёлтый и красный держатся до удачного скана (Кирилл 27.11): исправил —
 * рамка гаснет. Сами по времени не гаснут.
 * `holdSignal` — долгий жёлтый для незаконченного дела.
 *
 * Звук идёт вместе с цветом: упаковщик смотрит на товар, а не на экран.
 * Состояние общее для всего стола (модуль, а не контекст): поле скана живёт
 * глубоко в шаге, а рамка — в оболочке рабочего места.
 */
export type SignalLevel = "ok" | "warn" | "error";
/** Чем горит рамка: удачный скан её не красит. */
type FrameLevel = Exclude<SignalLevel, "ok">;

/**
 * Ошибки «жёлтого» класса: человек ничего не испортил, нужен следующий шаг.
 * Всё, что не здесь, — красное. Список пополняют вместе с новыми ключами.
 */
const WARN_KEYS = new Set<string>([
  "ws.run.label_pending",
  "ws.cmd.notNow",
  "ws.reject.answer",
  "ws.run.extra",
  "ws.run.cancelled",
  "ws.chk.label_not_item",
  "ws.chk.product_not_label",
  "ws.chk.tote_code",
  "ws.ship.notVehicle",
  "ws.ship.notUnit",
  "pick.item.duplicate",
  "recv.box.picking",
  // Код ЧЗ уже отсканирован и штуки без кода в спорном: товар цел, просто сказать.
  "recv.mark.dup",
  "recv.mark.noneAdded",
  "ws.sort.pointFirst",
  "ws.sort.parcelPending",
  // Тара на старте упаковки и сортировки: не та или пустая — просто другой скан.
  "ws.tote.unknown",
  "ws.tote.empty",
  "ws.tote.targetBad",
  // Не та тара или паллета на приёмке и сборке: товар цел, нужен другой код.
  "recv.box.unknown",
  "recv.guide.scanTote",
  "recv.guide.scanProduct",
  "recv.box.placed",
  "recv.pallet.unknown",
  // Перестановка тары: не тот ярлык или ячейка, товар цел.
  "tote.move.unknown",
  "tote.move.loose",
  "tote.move.picking",
  "tote.move.same",
  "tote.move.busy",
  "pick.tote.unknown",
  "pick.tote.placed",
  "pick.tote.sealed",
  "pick.tote.busy",
]);

/** Уровень ошибки по ключу сообщения. */
export function levelFor(key: string): FrameLevel {
  return WARN_KEYS.has(key) ? "warn" : "error";
}

let flashLevel: FrameLevel | null = null;
let held: "warn" | null = null;
let tint: FrameTint | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Результат скана: звук и рамка. `quiet` — звук уже сыгран (звук назначения). */
export function signal(level: SignalLevel, opts: { quiet?: boolean } = {}): void {
  if (!opts.quiet) beep(level);
  flashLevel = level === "ok" ? null : level;
  if (level === "ok") tint = null;
  emit();
}

/**
 * Долгий жёлтый, пока дело не доделано (заказ из нескольких штук собран не
 * весь). Горит, когда нет ошибки скана; `null` — снять.
 */
export function holdSignal(level: "warn" | null): void {
  if (held === level) return;
  held = level;
  emit();
}

/** Цвет рамки, который значит не «верно / неверно», а «куда положить». */
export interface FrameTint {
  /** CSS-переменная цвета (HSL без `hsl()`). */
  token: string;
  /** На этом цвете текст тёмный. */
  darkInk: boolean;
  /** Две ноты при появлении цвета. */
  notes: [number, number];
}

/** Залить рамку цветом подсказки и сыграть её звук; ошибка скана важнее цвета. */
export function showTint(next: FrameTint): void {
  flashLevel = null;
  tint = next;
  beepNotes(next.notes);
  emit();
}

/** Сбросить всё: смена шага, выход со стола. */
export function clearSignal(): void {
  tint = null;
  flashLevel = null;
  held = null;
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Что сейчас показывает рамка. */
export function useStationSignal(): FrameLevel | null {
  return useSyncExternalStore(
    subscribe,
    () => flashLevel ?? held,
    () => null,
  );
}

/** Цвет подсказки, пока нет ошибки скана. */
export function useStationTint(): FrameTint | null {
  return useSyncExternalStore(
    subscribe,
    () => (flashLevel ? null : tint),
    () => null,
  );
}
