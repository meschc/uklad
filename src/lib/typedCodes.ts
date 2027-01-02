/**
 * Коды, набранные руками вместо скана (Кирилл 01.01.2027): журнал показывает
 * их у действия вместе с набранным текстом. Так видно, где сканер не читает
 * наклейку, а где тару «сканируют» по памяти.
 *
 * Поле скана кладёт сюда набранное, а забирает первое же действие после него:
 * операция стола (`opQueue.ts`), в демо — отметка журнала смен. Код, после
 * которого действия не было, через `TTL_MS` забывается — к чужому делу он не
 * относится.
 */

/** Быстрее печатает только сканер: тот же порог, что в `useScannerInput`. */
export const SCAN_CHAR_GAP_MS = 50;
const TTL_MS = 2 * 60 * 1000;
/** Как на сервере (`typedCodes` в `deskOps.js`). */
const MAX_CODES = 5;
const MAX_LENGTH = 64;

/**
 * Набирали ли код руками. `strokes` — время нажатий клавиш, мс. Берём
 * середину пауз, а не среднее: одна заминка устройства посреди скана не
 * превращает его в ручной набор. Вставка блоком (сканер ТСД) нажатий не даёт.
 */
export function typedByHand(strokes: readonly number[]): boolean {
  if (strokes.length < 2) return false;
  const gaps = strokes
    .slice(1)
    .map((at, i) => at - strokes[i])
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] > SCAN_CHAR_GAP_MS;
}

/**
 * Похоже на бейдж: приставка в любой раскладке или сам секрет — 22 знака
 * base64url, где бывают «-» и «_» (то же правило в `deskOps.js`).
 */
const BADGE_LIKE = /^.{2}-?(?:STF|СТФ|ЫЕА)|(?=[\d_-]*\p{L})[\p{L}\d_-]{20,}/iu;

/**
 * Что из набранного можно хранить: бейдж — это секрет входа, в журнал он не
 * попадает; у кода маркировки остаётся только номер товара (GTIN).
 */
function safeCode(raw: string): string | null {
  const code = raw.trim();
  const mark = /^\(?01\)?\d{14}(?=\(?21)/.exec(code);
  if (mark) return mark[0];
  if (!code || BADGE_LIKE.test(code.replace(/\s/g, ""))) return null;
  return code.slice(0, MAX_LENGTH);
}

let codes: { code: string; at: number }[] = [];

export function noteTyped(raw: string, now = Date.now()): void {
  const code = safeCode(raw);
  if (code) codes = [...codes, { code, at: now }].slice(-MAX_CODES);
}

/** Забрать набранное с прошлого действия — готовым полем записи. */
export function takeTyped(now = Date.now()): { typed?: string[] } {
  const typed = codes.filter((c) => now - c.at <= TTL_MS).map((c) => c.code);
  codes = [];
  return typed.length > 0 ? { typed } : {};
}
