import { useState } from "react";
import {
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
  type Table,
} from "@tanstack/react-table";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "./input";
import { Select } from "@/components/ui/select";
import { Th } from "./table";

/**
 * Сортировка и поиск для любой таблицы кабинета — на TanStack Table (MIT,
 * без своей вёрстки). Вёрстка — общая таблица ДС (`ui/table`), строки экран
 * берёт отсюда (`rows`).
 *
 * Колонка — это id и значение для сортировки и поиска. Значение — строка или
 * число: числа сортируются как числа, пустое уходит в конец.
 */
interface DataColumn<T> {
  id: string;
  value: (row: T) => string | number | null | undefined;
  /**
   * Подпись значения в фильтре колонки. Есть — колонку можно отфильтровать по
   * значению (`TableFilters`): роль, статус, вид услуги. Без неё — только
   * сортировка и поиск.
   */
  facet?: (value: string) => string;
}

export interface TableFacet {
  id: string;
  /** Варианты фильтра: значение и подпись, по алфавиту подписи. */
  options: { value: string; label: string }[];
}

type CellRow = { getValue: (id: string) => unknown };

const byRu = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

/** Числа — как числа, слова — по русскому алфавиту («ё» рядом с «е»). */
const compareValues = (a: unknown, b: unknown): number =>
  typeof a === "number" && typeof b === "number" ? a - b : byRu.compare(String(a), String(b));

export function useDataTable<T>(
  data: T[],
  columns: DataColumn<T>[],
  initial?: SortingState,
): {
  table: Table<T>;
  rows: T[];
  query: string;
  setQuery: (q: string) => void;
  facets: TableFacet[];
  filters: Record<string, string>;
  setFilter: (id: string, value: string) => void;
} {
  const [sorting, setSorting] = useState<SortingState>(initial ?? []);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const setFilter = (id: string, value: string) =>
    setFilters((f) => {
      const next = { ...f };
      if (value) next[id] = value;
      else delete next[id];
      return next;
    });
  const table = useReactTable({
    data,
    columns: columns.map((c) => ({
      id: c.id,
      accessorFn: (row: T) => c.value(row) ?? undefined,
      sortUndefined: "last" as const,
      sortingFn: (a: CellRow, b: CellRow, id: string) =>
        compareValues(a.getValue(id), b.getValue(id)),
      filterFn: (row: CellRow, id: string, v: string) => String(row.getValue(id) ?? "") === v,
    })),
    state: {
      sorting,
      globalFilter: query,
      columnFilters: Object.entries(filters).map(([id, value]) => ({ id, value })),
    },
    onSortingChange: setSorting,
    // Первое нажатие — всегда по возрастанию: иначе TanStack числа начинал с
    // убывания, а слова — с возрастания, и стрелка вела себя по-разному.
    sortDescFirst: false,
    onGlobalFilterChange: setQuery,
    globalFilterFn: (row, _id, q: string) => {
      const needle = q.trim().toLowerCase();
      if (!needle) return true;
      return columns.some((c) =>
        String(c.value(row.original) ?? "")
          .toLowerCase()
          .includes(needle),
      );
    },
    // Страниц у наших таблиц нет. Без этого флага TanStack на каждый новый
    // массив `data` (экраны собирают его фильтром при каждом рендере)
    // сбрасывает номер страницы через setState — и экран перерисовывается
    // бесконечно: так «Этикетка отправления» в «Заданиях» вешала вкладку.
    autoResetPageIndex: false,
    autoResetExpanded: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  const facets: TableFacet[] = columns
    .filter((c) => c.facet)
    .map((c) => {
      const seen = new Set<string>();
      for (const row of data) {
        const v = c.value(row);
        if (v != null && v !== "") seen.add(String(v));
      }
      return {
        id: c.id,
        options: [...seen]
          .map((value) => ({ value, label: c.facet!(value) }))
          .sort((a, b) => a.label.localeCompare(b.label, "ru")),
      };
    })
    // Фильтр из одного варианта ничего не отбирает — не показываем (Кирилл
    // 28.11 согласился: «если место одно, фильтр не нужен»).
    .filter((f) => f.options.length > 1);
  return {
    table,
    rows: table.getRowModel().rows.map((r) => r.original),
    query,
    setQuery,
    facets,
    filters,
    setFilter,
  };
}

/**
 * Фильтры колонок рядом с поиском (Кирилл 12 ноя: «нет ни фильтров ничего»):
 * по выпадающему списку на колонку с `facet`. Пустое значение — «все».
 */
export function TableFilters({
  facets,
  filters,
  onChange,
  labels,
  allLabel,
}: {
  facets: TableFacet[];
  filters: Record<string, string>;
  onChange: (id: string, value: string) => void;
  /** Подпись колонки для «Все …» и для скринридера. */
  labels: Record<string, string>;
  allLabel: (column: string) => string;
}) {
  if (facets.length === 0) return null;
  return (
    <>
      {facets.map((f) => (
        <Select
          key={f.id}
          aria-label={labels[f.id]}
          value={filters[f.id] ?? ""}
          onChange={(e) => onChange(f.id, e.target.value)}
          className={cn(
            "h-9 max-w-52 cursor-pointer rounded-md border border-input bg-background px-2 text-sm transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            filters[f.id] && "border-primary text-primary",
          )}
        >
          <option value="">{allLabel(labels[f.id] ?? f.id)}</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      ))}
    </>
  );
}

/** Заголовок колонки, по нажатию сортирует: по возрастанию → по убыванию → без. */
export function SortTh<T>({
  table,
  id,
  children,
  align = "left",
  desktop,
}: {
  table: Table<T>;
  id: string;
  children: React.ReactNode;
  align?: "left" | "right";
  desktop?: boolean;
}) {
  const col = table.getColumn(id);
  return (
    <Th
      align={align}
      desktop={desktop}
      // Не `getToggleSortingHandler()`: он ждёт событие мыши и без него падал,
      // и стрелки были во всех таблицах, а не сортировала ни одна (Кирилл 8.12).
      sort={{ dir: col?.getIsSorted() ?? false, onToggle: () => col?.toggleSorting() }}
    >
      {children}
    </Th>
  );
}

/** Поиск по всем колонкам таблицы. */
export function TableSearch({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (q: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    // На телефоне — во всю строку: узкое поле, прижатое вправо, висело
    // с пустотой слева (Кирилл 17.11).
    <div className={cn("relative w-full md:max-w-xs", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 pl-8"
      />
    </div>
  );
}
