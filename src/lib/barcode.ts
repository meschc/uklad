import { fixKeyboardLayout } from "./emailTyping";

/**
 * Номера и коды склада.
 *
 *  — **EAN-13** — номер товара. Приходит извне (GS1), только цифры. Здесь
 *    живёт его проверка и генерация, но НЕ рисование: карточку товара и его
 *    печатный ярлык мы рисуем в QR (см. `lib/qr.ts`).
 *  — **T-123 / P-123** — внутренние номера тары и паллет (Кирилл 01.01.2027:
 *    на наклейке только QR и номер, вид тары — одной латинской буквой).
 *  — **Code128 B** — линейный штрихкод для наклеек тары: выбирается в
 *    конструкторе наравне с QR. Нужен там, где на складе стоят дешёвые
 *    лазерные «пистолеты»: они читают только одномерные коды, QR им не по
 *    зубам. Кириллицу подмножество B не кодирует — внутренние номера у нас
 *    латиницей как раз поэтому.
 */

/** Контрольная цифра EAN-13 по 12 цифрам (нечётные позиции ×1, чётные ×3). */
function ean13CheckDigit(base12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = base12.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/** Достроить 12 цифр до полного EAN-13 контрольной цифрой. */
export function toEan13(base12: string): string {
  const digits = base12.replace(/\D/g, "").slice(0, 12).padEnd(12, "0");
  return digits + ean13CheckDigit(digits);
}

/**
 * Сгенерировать валидный EAN-13. Префикс 460 — диапазон GS1 России, дальше
 * случайные цифры и контрольная. Только для демо-посева: настоящему товару
 * так нельзя, код может совпасть с чужим товаром в магазине. Товару без кода
 * кабинет даёт внутренний код склада — `generateProductCode`.
 */
export function generateEan13(prefix = "460"): string {
  let base = prefix.replace(/\D/g, "").slice(0, 12);
  while (base.length < 12) base += Math.floor(Math.random() * 10);
  return toEan13(base);
}

/** Самый длинный код товара: GS1 DataMatrix с серийным номером влезает. */
export const PRODUCT_CODE_MAX = 64;

/**
 * Код товара от продавца — как есть: артикул, Code128, текст QR или
 * DataMatrix. Без проверки на EAN-13: у многих товаров его нет вовсе.
 * Убираются только управляющие символы (сканер шлёт GS и перевод строки) и
 * пробелы по краям.
 */
export function cleanProductCode(raw: string): string {
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f\x7f]/g, "")
      .trim()
      .slice(0, PRODUCT_CODE_MAX)
  );
}

// Без I, L, O, U — их путают с 1, 0 и V, когда код набирают руками.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PRODUCT_CODE_PREFIX = "UK-P-";

/**
 * Внутренний код склада для товара без своего штрихкода: `UK-P-` и 8 знаков
 * (около триллиона вариантов), печатается Code128, как ярлыки тары.
 *
 * Почему не EAN-13 с префиксом 2 (диапазон «для внутреннего использования»):
 * этим же диапазоном пользуются магазины и площадки — Wildberries выдаёт
 * продавцам без штрихкода коды с 20…, и наш код мог бы совпасть с баркодом WB
 * на соседнем товаре. Префикс UK-P- не совпадёт ни с одним кодом GS1, и
 * по нему сразу видно, что код выдал склад. `taken` — коды каталога: совпадение
 * почти невозможно, но проверяем.
 */
export function generateProductCode(
  taken: Iterable<string> = [],
  random: () => number = Math.random,
): string {
  const used = new Set([...taken].map(normalizeCode));
  for (;;) {
    let tail = "";
    for (let i = 0; i < 8; i++) tail += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
    const code = PRODUCT_CODE_PREFIX + tail;
    if (!used.has(code)) return code;
  }
}

// --- Code128 (подмножество B): линейный штрихкод для наклеек ------------------

/**
 * Таблица Code128: значение символа (0…106) → 11 модулей. 103/104/105 — старты
 * A/B/C, 106 — стоп. Взята из стандарта; трогать не нужно.
 */
const C128 = [
  "11011001100",
  "11001101100",
  "11001100110",
  "10010011000",
  "10010001100",
  "10001001100",
  "10011001000",
  "10011000100",
  "10001100100",
  "11001001000",
  "11001000100",
  "11000100100",
  "10110011100",
  "10011011100",
  "10011001110",
  "10111001100",
  "10011101100",
  "10011100110",
  "11001110010",
  "11001011100",
  "11001001110",
  "11011100100",
  "11001110100",
  "11101101110",
  "11101001100",
  "11100101100",
  "11100100110",
  "11101100100",
  "11100110100",
  "11100110010",
  "11011011000",
  "11011000110",
  "11000110110",
  "10100011000",
  "10001011000",
  "10001000110",
  "10110001000",
  "10001101000",
  "10001100010",
  "11010001000",
  "11000101000",
  "11000100010",
  "10110111000",
  "10110001110",
  "10001101110",
  "10111011000",
  "10111000110",
  "10001110110",
  "11101110110",
  "11010001110",
  "11000101110",
  "11011101000",
  "11011100010",
  "11011101110",
  "11101011000",
  "11101000110",
  "11100010110",
  "11101101000",
  "11101100010",
  "11100011010",
  "11101111010",
  "11001000010",
  "11110001010",
  "10100110000",
  "10100001100",
  "10010110000",
  "10010000110",
  "10000101100",
  "10000100110",
  "10110010000",
  "10110000100",
  "10011010000",
  "10011000010",
  "10000110100",
  "10000110010",
  "11000010010",
  "11001010000",
  "11110111010",
  "11000010100",
  "10001111010",
  "10100111100",
  "10010111100",
  "10010011110",
  "10111100100",
  "10011110100",
  "10011110010",
  "11110100100",
  "11110010100",
  "11110010010",
  "11011011110",
  "11011110110",
  "11110110110",
  "10101111000",
  "10100011110",
  "10001011110",
  "10111101000",
  "10111100010",
  "11110101000",
  "11110100010",
  "10111011110",
  "10111101110",
  "11101011110",
  "11110101110",
  "11010000100",
  "11010010000",
  "11010011100",
  "11000111010",
];

const C128_START_B = 104;
const C128_STOP = 106;
/** Хвостовые две полосы после стоп-символа (по стандарту). */
const C128_TERMINATOR = "11";

/**
 * Строка модулей ('1' — штрих, '0' — пробел) для Code128 B.
 * Возвращает null, если строка пуста или содержит символы вне ASCII 32…126:
 * набор B кириллицу не кодирует, и молча печатать «почти правильный» ярлык
 * хуже, чем не напечатать (сканер прочитает не то, что написано глазами).
 */
export function code128Modules(text: string): string | null {
  if (!text || text.length > 48) return null;
  const values: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 32 || code > 126) return null;
    values.push(code - 32);
  }
  let checksum = C128_START_B;
  values.forEach((v, i) => {
    checksum += v * (i + 1);
  });
  const parts = [
    C128[C128_START_B],
    ...values.map((v) => C128[v]),
    C128[checksum % 103],
    C128[C128_STOP],
    C128_TERMINATOR,
  ];
  return parts.join("");
}

/**
 * Порядковый номер в ярлыке пишется без нулей слева: T-123. Ярлык рвётся,
 * и номер набирают руками — каждый лишний ноль там лишний шанс ошибиться.
 * Набранное с нулями («T-000123») и в русской раскладке читает `tareCode`.
 */

/**
 * Префиксы номеров тары — латиницей: Code128 кириллицу не кодирует. Буква
 * короткая, и у продавца бывает артикул вроде `T-1234`, поэтому по одному
 * префиксу тару не узнаём: сверяемся с реестром (`findByCode`), а там, где
 * ждут товар, сначала ищем товар.
 */
const BOX_PREFIX = "T-";
const PALLET_PREFIX = "P-";
/** QR машины: печатается один раз на машину и висит в кабине, номер — после префикса. */
const VEHICLE_PREFIX = "UK-VEH-";

/** Код машины из её номера: пробелы и дефисы убираем, регистр — верхний. */
export function vehicleCode(plate: string): string {
  return VEHICLE_PREFIX + plate.replace(/[\s-]+/g, "").toUpperCase();
}

/**
 * Номер машины из скана или ручного ввода. С префиксом — это QR машины; без
 * него — номер, набранный руками (4–14 букв и цифр). Иначе `null`: скан
 * товара или чужой код машиной не считаем.
 */
export function parseVehicle(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  if (code.startsWith(VEHICLE_PREFIX)) {
    const plate = code.slice(VEHICLE_PREFIX.length);
    return plate.length >= 3 ? plate : null;
  }
  const plain = code.replace(/[\s-]+/g, "");
  // И буква, и цифра: голые цифры — это штрихкод товара, а не номер машины.
  return /^[A-ZА-ЯЁ0-9]{4,14}$/.test(plain) &&
    /\d/.test(plain) &&
    /[A-ZА-ЯЁ]/.test(plain) &&
    !/^UK/.test(plain) &&
    !tareCode(code)
    ? toCyrillicPlate(plain)
    : null;
}

// Буквы госномера — только 12, у каждой латинский двойник. «A123BB777»,
// набранный в английской раскладке, — тот же номер, что «А123ВВ777»:
// в рейс пишем кириллицей, чтобы один номер не стал двумя.
const PLATE_TWINS: Record<string, string> = {
  A: "А",
  B: "В",
  E: "Е",
  K: "К",
  M: "М",
  H: "Н",
  O: "О",
  P: "Р",
  C: "С",
  T: "Т",
  Y: "У",
  X: "Х",
};
function toCyrillicPlate(plain: string): string {
  const all = [...plain].every((ch) => /[\dА-ЯЁ]/.test(ch) || ch in PLATE_TWINS);
  return all ? plain.replace(/[A-Z]/g, (ch) => PLATE_TWINS[ch]) : plain;
}

/** Паллета или короб, который грузят в машину: код тары, а не товара. */
export function isLoadUnit(raw: string): boolean {
  return !!tareCode(raw) || normalizeCode(raw).startsWith("UK-OUT-");
}

export function generateBoxBarcode(seq: number): string {
  return BOX_PREFIX + String(Math.max(1, Math.round(seq)));
}

export function generatePalletBarcode(seq: number): string {
  return PALLET_PREFIX + String(Math.max(1, Math.round(seq)));
}

/**
 * Буква номера, как её могли набрать: латиница, русская буква, похожая видом
 * или звуком, и латинская с той же клавиши, что русская (поле скана переводит
 * раскладку по клавишам: «Т-12» приходит как «N-12», «П-12» — как «G-12»).
 */
const TARE_LETTER: Record<string, string> = {
  T: BOX_PREFIX,
  Т: BOX_PREFIX,
  Е: BOX_PREFIX,
  N: BOX_PREFIX,
  P: PALLET_PREFIX,
  Р: PALLET_PREFIX,
  П: PALLET_PREFIX,
  З: PALLET_PREFIX,
  H: PALLET_PREFIX,
  G: PALLET_PREFIX,
};

/**
 * Номер тары или паллеты в нашем виде: «т-0012» → «T-12». Не похоже на номер
 * тары — null. Похоже — ещё не значит, что такая тара есть: это мог быть
 * артикул продавца.
 */
export function tareCode(raw: string): string | null {
  const m = /^([A-ZА-Я])-0*([1-9]\d*)$/.exec(normalizeCode(raw));
  const prefix = m && TARE_LETTER[m[1]];
  return prefix ? prefix + m[2] : null;
}

/** Номер паллеты, а не коробки. */
export const isPalletCode = (raw: string): boolean => !!tareCode(raw)?.startsWith(PALLET_PREFIX);

/** Порядковый номер тары из кода: «T-123» → 123. Не наш код — null. */
export function labelNumber(code: string): number | null {
  const tare = tareCode(code);
  return tare ? Number(tare.slice(tare.indexOf("-") + 1)) : null;
}

/**
 * Нормализация отсканированного/введённого кода перед сравнением: убираем
 * пробелы, приводим к верхнему регистру и чиним кириллические «УК» — их легко
 * набрать руками, не переключив раскладку.
 */
export function normalizeCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/^УК-/, "UK-")
    .replace(/^УK-/, "UK-")
    .replace(/^YK-/, "UK-");
}

/**
 * Поиск по отсканированному коду — один на все экраны.
 *
 * Сравнивать напрямую нельзя: с одной стороны — то, что выплюнул сканер или
 * набрали руками, с другой — то, что лежит в базе. Нормализуются обе стороны,
 * иначе «t-12 » мимо «T-12» проходит молча, а кладовщик видит «неизвестная
 * тара» с правильным ярлыком в руках. Не нашли как есть — пробуем как номер
 * тары, набранный с нулями или в русской раскладке.
 */
export function findByCode<T extends { barcode: string }>(
  items: readonly T[],
  raw: string,
): T | undefined {
  const code = normalizeCode(raw);
  // Пустой код не ищем: у объекта без ярлыка `barcode` тоже пустой, и поиск
  // «ничего» вернул бы первый попавшийся.
  if (!code) return undefined;
  const tare = tareCode(code);
  return (
    items.find((it) => normalizeCode(it.barcode) === code) ??
    (tare ? items.find((it) => normalizeCode(it.barcode) === tare) : undefined)
  );
}

/** Коды товара, по которым его узнаёт сканер: основной штрихкод и дополнительные. */
type Coded = { barcode: string; sku: string; codes?: readonly string[] };

function hasBarcode(product: Coded, code: string): boolean {
  return (
    normalizeCode(product.barcode) === code ||
    (product.codes ?? []).some((c) => normalizeCode(c) === code)
  );
}

/**
 * Товар опознаётся по любому своему коду: штрихкод и дополнительные коды
 * (у одного товара бывают EAN производителя, баркод WB и артикул Ozon) —
 * со сканера, артикул — руками.
 */
export function matchesProductCode(product: Coded, raw: string): boolean {
  const code = normalizeCode(raw);
  if (!code) return false;
  return hasBarcode(product, code) || normalizeCode(product.sku) === code;
}

/**
 * Найти товар по штрихкоду или артикулу.
 *
 * Два прохода, а не один: штрихкод сильнее артикула. Если чей-то артикул
 * случайно совпал с чужим штрихкодом, выиграть должен штрихкод — именно он
 * пришёл со сканера, и именно он наклеен на коробке.
 */
export function findProduct<T extends Coded>(
  items: readonly T[],
  raw: string,
  prefer?: (p: T) => boolean,
): T | undefined {
  const code = normalizeCode(raw);
  if (!code) return undefined;
  // Один и тот же EAN производителя бывает у товаров двух продавцов: тогда
  // берём того, кого ждём (`prefer` — товар этой поставки или её продавца).
  const pick = (hits: T[]) => (prefer && hits.find(prefer)) || hits[0];
  const byCode = items.filter((p) => hasBarcode(p, code));
  if (byCode.length > 0) return pick(byCode);
  const bySku = items.filter((p) => normalizeCode(p.sku) === code);
  if (bySku.length > 0) return pick(bySku);
  // Поле скана переводит русскую раскладку в латиницу по клавишам, и артикул
  // с русскими буквами («УК-1001») приходит как «ER-1001».
  const byKeys = items.filter((p) => normalizeCode(fixKeyboardLayout(p.sku)) === code);
  return byKeys.length > 0 ? pick(byKeys) : undefined;
}

/** Товары каталога с тем же кодом, кроме `self` — чтобы предупредить о совпадении. */
export function sameCodeProducts<T extends Coded & { id: string }>(
  items: readonly T[],
  raw: string,
  selfId?: string,
): T[] {
  const code = normalizeCode(raw);
  if (!code) return [];
  return items.filter((p) => p.id !== selfId && hasBarcode(p, code));
}

/**
 * Код для карточки нового товара по отсканированному. DataMatrix «Честного
 * знака» (01 + GTIN-14 + 21 + серийный) — это GTIN, из него EAN-13. Всё
 * остальное — тот самый код, что на товаре: иначе следующий скан того же
 * товара карточку не нашёл бы.
 */
export function codeForNewProduct(raw: string): string {
  const clean = cleanProductCode(raw);
  const m = /^01(\d{14})21/.exec(clean);
  if (!m) return clean;
  return m[1].startsWith("0") ? m[1].slice(1) : m[1];
}

// --- Мок «Честного знака» ----------------------------------------------------

/**
 * Разобранный код маркировки. Мок: в реальной жизни это разбор DataMatrix по
 * GS1-AI (01 — GTIN, 21 — серийный номер) с последующей проверкой в ГИС МТ.
 * Здесь только детерминированный вывод из строки, чтобы неучтённый товар
 * получал стабильную заготовку карточки.
 */
export interface HonestSignScan {
  raw: string;
  gtin: string; // мок, выводится детерминированно из raw
  serial: string; // мок
  isMocked: true;
  /**
   * Код узнан как настоящий DataMatrix «Честного знака» (`01…21…`): серийник
   * взят из кода и у каждой штуки свой. `false` — обычный штрихкод товара
   * (EAN), серийник выдуман из строки и у всех штук одного товара одинаков.
   */
  marked: boolean;
}

/** Максимальная длина сырого кода, которую вообще принимаем к разбору. */
const HONEST_SIGN_MAX = 256;

/** Простой детерминированный хеш строки — основа мок-GTIN. */
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Мок разбора кода «Честного знака». Настоящий код DataMatrix выглядит как
 * `01<14 цифр GTIN>21<серийник>…`; если такая структура узнаётся — берём поля
 * из неё, иначе выводим их из строки детерминированно.
 *
 * Вход не доверяем: строка приходит со сканера, её длину режем, управляющие
 * символы (в т.ч. GS-разделитель) выбрасываем — это то, что дальше уедет в
 * localStorage как штрихкод нового товара.
 */
export function parseHonestSignMock(raw: string): HonestSignScan {
  const clean = raw
    .slice(0, HONEST_SIGN_MAX)
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, "")
    .trim();

  const structured = /^01(\d{14})21([A-Za-z0-9\-._/]{1,20})/.exec(clean);
  if (structured) {
    return {
      raw: clean,
      gtin: structured[1],
      serial: structured[2],
      isMocked: true,
      marked: true,
    };
  }

  const h = hashString(clean || "empty");
  const gtin = String(h).padStart(14, "0").slice(-14);
  const serial = h.toString(36).toUpperCase().padStart(6, "0").slice(-6);
  return { raw: clean, gtin, serial, isMocked: true, marked: false };
}

/**
 * Код тары или паллеты склада, отсканированный там, где ждут товар: стол
 * говорит «это тара», а не заводит карточку товара с кодом тары.
 */
export function toteByCode<B extends { barcode: string }, P extends { barcode: string }>(
  boxes: readonly B[],
  pallets: readonly P[],
  raw: string,
): B | P | null {
  return findByCode(boxes, raw) ?? findByCode(pallets, raw) ?? null;
}
