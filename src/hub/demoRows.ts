import { seedProducts, seedStaff, seedWarehouse } from "@/lib/store/seed";
import type { Table } from "./data";

/**
 * Пример строк для таблиц базы — из посева демо (`store/seed.ts`), того же,
 * что видит посетитель демо. Настоящих данных складов здесь нет и быть не
 * должно: пульт открытый репозиторий, а база — на сервере.
 *
 * Поле базы ищем в объекте посева по имени в camelCase (`width_cm` → `widthCm`)
 * и по нескольким известным синонимам. Чего в посеве нет — «—».
 */

type Row = Record<string, unknown>;

const ALIAS: Record<string, string> = {
  ref: "id",
  partner_ref: "partnerId",
  warehouse_ref: "warehouseId",
};

const MAX_ROWS = 15;

/** Посев по таблице. Таблица без посева — `null`, тогда блок не показываем. */
function seedFor(tableId: string): Row[] | null {
  if (tableId === "uklad.products") return seedProducts() as unknown as Row[];
  if (tableId === "uklad.staff") return seedStaff() as unknown as Row[];
  const wh = seedWarehouse() as unknown as Row & { partners?: Row[] };
  if (tableId === "uklad.warehouses") return [wh];
  if (tableId === "uklad.partners") return wh.partners ?? [];
  return null;
}

export const hasDemo = (tableId: string): boolean =>
  ["uklad.products", "uklad.staff", "uklad.warehouses", "uklad.partners"].includes(tableId);

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function cell(v: unknown): string {
  if (v === undefined || v === null || v === "") return "—";
  if (typeof v === "object") return Array.isArray(v) ? `[${v.length}]` : "{…}";
  return String(v);
}

export type DemoRows = { columns: string[]; rows: string[][]; total: number };

/** Строки посева в колонках таблицы; колонки, которых в посеве нет вовсе, прячем. */
export function demoRows(table: Table): DemoRows | null {
  const seed = seedFor(table.id);
  if (!seed) return null;
  const pick = (r: Row, col: string) => r[ALIAS[col] ?? camel(col)];
  const columns = table.columns
    .map((c) => c.name)
    .filter((col) => seed.some((r) => cell(pick(r, col)) !== "—"));
  const rows = seed.slice(0, MAX_ROWS).map((r) => columns.map((col) => cell(pick(r, col))));
  return { columns, rows, total: seed.length };
}
