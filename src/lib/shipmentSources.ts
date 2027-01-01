import type { Product, ShipmentSource } from "./types";
import type { MsgKey } from "./i18n";

/**
 * Источники ожидаемых поставок — тонкие адаптеры к ОДНОМУ контракту.
 *
 * На входе — матрица строк из файла/вставки в формате конкретной системы,
 * на выходе всегда один и тот же список строк поставки. Тогда реальная
 * интеграция с 1С/МойСклад/ГИС МТ — это новый адаптер, а не переделка
 * экрана приёмки. «manual» — универсальный шаблон для поставщика вообще без
 * системы учёта: артикул, название, количество.
 */

export interface ShipmentSourceSpec {
  id: ShipmentSource;
  /** Ключ i18n названия источника. */
  titleKey: MsgKey;
  /** Ключ i18n подсказки: что за файл сюда класть. */
  hintKey: MsgKey;
  /** Синонимы заголовков колонок (в нормализованном виде). */
  columns: {
    /** Чем опознаём товар: артикул и/или штрихкод. */
    code: string[];
    qty: string[];
  };
}

export const SHIPMENT_SOURCES: ShipmentSourceSpec[] = [
  {
    id: "manual",
    titleKey: "ship.src.manual",
    hintKey: "ship.src.manual.hint",
    columns: {
      code: [
        "артикул",
        "артикул продавца",
        "артикул поставщика",
        "sku",
        "код",
        "код товара",
        "штрихкод",
        "штрих-код",
        "barcode",
      ],
      qty: [
        "количество",
        "количество (объем)",
        "количество (объём)",
        "количество, шт",
        "количество, шт.",
        "кол-во",
        "qty",
        "quantity",
        "штук",
      ],
    },
  },
  {
    id: "1c",
    titleKey: "ship.src.1c",
    hintKey: "ship.src.1c.hint",
    columns: {
      code: ["артикул", "код", "номенклатура.артикул", "sku"],
      qty: ["количество", "кол-во", "колво"],
    },
  },
  {
    id: "moysklad",
    titleKey: "ship.src.moysklad",
    hintKey: "ship.src.moysklad.hint",
    columns: {
      code: ["артикул", "код", "article", "sku", "штрихкод"],
      qty: ["количество", "кол-во", "quantity", "qty"],
    },
  },
  {
    id: "honest-sign",
    titleKey: "ship.src.honestSign",
    hintKey: "ship.src.honestSign.hint",
    columns: {
      code: ["gtin", "штрихкод", "код маркировки", "barcode", "артикул"],
      qty: ["количество", "кол-во", "qty"],
    },
  },
];

function shipmentSourceSpec(id: ShipmentSource): ShipmentSourceSpec {
  return SHIPMENT_SOURCES.find((s) => s.id === id) ?? SHIPMENT_SOURCES[0];
}

/** Одна разобранная строка поставки. */
export interface ShipmentRow {
  index: number;
  code: string;
  qty: number;
  /** Найден в номенклатуре — тогда строка годна к приёмке со сверкой. */
  productId?: string;
  productName?: string;
  errorKey?: MsgKey;
}

export type ShipmentParseResult =
  { ok: false; errorKey: MsgKey } | { ok: true; rows: ShipmentRow[]; validCount: number };

function norm(h: string): string {
  return h.trim().toLowerCase().replace(/["']/g, "").replace(/\s+/g, " ").trim();
}

function toQty(raw: string): number {
  // Дефис последним в наборе — литерал, экранирования не требует.
  const v = parseFloat(raw.replace(",", ".").replace(/[^\d.-]/g, ""));
  return Number.isFinite(v) ? Math.round(v) : NaN;
}

/** Сколько строк сверху просматриваем в поисках заголовка таблицы. */
const HEADER_DEPTH = 40;

/**
 * Матрица (заголовок + строки) → строки поставки. Заголовок — не обязательно
 * первая строка: в накладной над таблицей стоят реквизиты. Товар ищем по
 * артикулу, а если не нашли — по любому штрихкоду: разные системы выгружают разное, а сверять
 * приёмку надо по одной и той же номенклатуре.
 */
export function parseShipmentRows(
  source: ShipmentSource,
  matrix: string[][],
  products: Product[],
): ShipmentParseResult {
  if (matrix.length < 2) return { ok: false, errorKey: "ship.err.needTwoLines" };

  const spec = shipmentSourceSpec(source);
  const columnsOf = (row: string[] | undefined) => {
    const headers = (row ?? []).map((h) => norm(h ?? ""));
    return {
      codeCol: headers.findIndex((h) => spec.columns.code.includes(h)),
      qtyCol: headers.findIndex((h) => spec.columns.qty.includes(h)),
    };
  };
  const head = matrix.slice(0, HEADER_DEPTH).findIndex((row) => {
    const c = columnsOf(row);
    return c.codeCol >= 0 && c.qtyCol >= 0;
  });
  if (head < 0) return { ok: false, errorKey: "ship.err.columns" };
  const { codeCol, qtyCol } = columnsOf(matrix[head]);

  const bySku = new Map(products.map((p) => [p.sku.toLowerCase(), p]));
  const byBarcode = new Map(
    products.flatMap((p) => [p.barcode, ...(p.codes ?? [])].map((c) => [c, p] as const)),
  );

  const rows: ShipmentRow[] = [];
  for (let r = head + 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (!cells || cells.every((c) => (c ?? "").trim() === "")) continue;
    const code = (cells[codeCol] ?? "").trim();
    // «Итого» под таблицей накладной — не товар.
    if (!code && matrix[r].some((c) => /^(итого|всего|total)/i.test((c ?? "").trim()))) continue;
    const qty = toQty(cells[qtyCol] ?? "");
    const product = bySku.get(code.toLowerCase()) ?? byBarcode.get(code);

    let errorKey: MsgKey | undefined;
    if (!code) errorKey = "ship.row.noCode";
    else if (!Number.isFinite(qty) || qty <= 0) errorKey = "ship.row.badQty";
    else if (!product) errorKey = "ship.row.unknown";

    rows.push({
      index: r,
      code,
      qty: Number.isFinite(qty) ? qty : 0,
      productId: product?.id,
      productName: product?.name,
      errorKey,
    });
  }

  if (!rows.length) return { ok: false, errorKey: "ship.err.noRows" };
  return { ok: true, rows, validCount: rows.filter((r) => !r.errorKey).length };
}

/**
 * Строки файла → состав поставки: один товар — одна строка, повторы
 * складываются (в накладной один артикул бывает дважды).
 */
export function supplyLines(rows: readonly ShipmentRow[]): { productId: string; qty: number }[] {
  const sum = new Map<string, number>();
  for (const r of rows)
    if (!r.errorKey && r.productId) sum.set(r.productId, (sum.get(r.productId) ?? 0) + r.qty);
  return [...sum].map(([productId, qty]) => ({ productId, qty }));
}

/** Заголовки универсального шаблона поставки (кнопка «Скачать шаблон»). */
export const SHIPMENT_TEMPLATE_HEADERS = ["Артикул", "Название", "Количество"];

/** Пример строк шаблона — чтобы поставщик увидел ожидаемый формат. */
export const SHIPMENT_TEMPLATE_EXAMPLE: (string | number)[][] = [
  ["УК-1001", "Футболка базовая XS", 24],
  ["УК-2001", "Наушники вкладыши", 12],
  ["УК-3001", "Чайник электрический", 6],
];
