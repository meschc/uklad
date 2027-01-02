import { SHIFT_CODE_PREFIX } from "./workstation";

/** Событие окна: отсканирован код отметки смены. */
export const SHIFT_SCAN_EVENT = "uklad:shift-scan";

/** Событие окна: на столе отсканировали код. */
export const SCAN_EVENT = "uklad:scan";

/** Время последнего скана — по нему шапка стола видит, что сканер работает. */
export let lastScanAt: number | null = null;

/**
 * Общее начало любого скана: шапка видит, что сканер жив, а код отметки смены
 * уходит рабочему месту. Пустая строка — экрану тут делать нечего.
 */
export function takeScan(raw: string): string {
  const code = raw.trim();
  if (!code) return "";
  lastScanAt = Date.now();
  window.dispatchEvent(new Event(SCAN_EVENT));
  // Код отметки смены не относится к шагу экрана: его ловит рабочее место.
  if (!code.toUpperCase().startsWith(SHIFT_CODE_PREFIX)) return code;
  window.dispatchEvent(new CustomEvent(SHIFT_SCAN_EVENT, { detail: code }));
  return "";
}
