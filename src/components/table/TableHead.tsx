import { useState } from "react";
import { useT, type MsgKey } from "@/lib/i18n";
import type { ColId } from "./columns";
import { CellCheck } from "@/components/ui/table-cells";
import type { Sort, SortKey } from "./tableRows";
import { TableHeader, Th } from "@/components/ui/table";

type ColWidth = "icon" | "xs" | "sm" | "md" | "lg" | "xl";

/**
 * Нижняя граница ширины у колонок, где текст разной длины: без неё браузер
 * считал ширину по оставшимся строкам, и при вводе в поиск колонки ехали на
 * 10–40 px (разбор 27.11). Остаток места забирает «Название».
 */
export const COLS: Record<
  ColId,
  { label: MsgKey; sort?: SortKey; width?: ColWidth; num?: boolean }
> = {
  photo: { label: "table.col.photo", width: "icon" },
  sku: { label: "table.col.sku", sort: "sku", width: "xs" },
  name: { label: "table.col.name", sort: "name", width: "xl" },
  barcode: { label: "table.col.barcode", width: "md" },
  category: { label: "table.col.category", sort: "category", width: "sm" },
  partner: { label: "table.col.partner", sort: "partner", width: "lg" },
  dims: { label: "table.col.dims", width: "md", num: true },
  weight: { label: "table.col.weight", sort: "weight", num: true },
  qty: { label: "table.col.qty", sort: "qty", num: true },
  place: { label: "table.col.place", sort: "place" },
};

/**
 * Шапка таблицы: отметить всё, переключить сортировку по колонке и
 * перетащить заголовок, чтобы переставить столбец. Заголовок и стрелка
 * сортировки — общие `Th` таблицы ДС, как на остальных экранах (Кирилл
 * 28.11: «снова элемент таблицы не тот»).
 */
export function TableHead({
  allPicked,
  somePicked,
  onToggleAll,
  sort,
  onSort,
  hidePartner,
  order,
  onMove,
}: {
  allPicked: boolean;
  somePicked: boolean;
  onToggleAll: () => void;
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Продавцу колонка «партнёр» не нужна: весь товар здесь его. */
  hidePartner?: boolean;
  order: ColId[];
  onMove: (from: ColId, to: ColId) => void;
}) {
  const t = useT();
  const [drag, setDrag] = useState<ColId | null>(null);
  return (
    <TableHeader sticky>
      <HeadCell width="check">
        <CellCheck
          checked={allPicked}
          partial={somePicked}
          onChange={onToggleAll}
          label={t("table.bulk.selectAll")}
        />
      </HeadCell>
      {order
        .filter((c) => !(hidePartner && c === "partner"))
        .map((c) => {
          const col = COLS[c];
          return (
            <HeadCell
              key={c}
              width={col.width}
              num={col.num}
              dragging={drag === c}
              sort={
                col.sort
                  ? {
                      dir: sort.key === col.sort ? (sort.dir === 1 ? "asc" : "desc") : false,
                      onToggle: () => onSort(col.sort!),
                    }
                  : undefined
              }
              drag={{
                onDragStart: () => setDrag(c),
                onDragEnd: () => setDrag(null),
                onDrop: () => drag && onMove(drag, c),
              }}
            >
              {t(col.label)}
            </HeadCell>
          );
        })}
      <HeadCell width="icon" />
    </TableHeader>
  );
}

function HeadCell({
  children,
  width,
  num,
  sort,
  dragging,
  drag,
}: {
  children?: React.ReactNode;
  width?: ColWidth | "check";
  num?: boolean;
  sort?: React.ComponentProps<typeof Th>["sort"];
  dragging?: boolean;
  drag?: { onDragStart: () => void; onDragEnd: () => void; onDrop: () => void };
}) {
  return (
    <Th
      nowrap
      width={width}
      num={num}
      sort={sort}
      data-dragging={dragging || undefined}
      draggable={!!drag}
      onDragStart={drag?.onDragStart}
      onDragEnd={drag?.onDragEnd}
      onDragOver={drag ? (e) => e.preventDefault() : undefined}
      onDrop={drag?.onDrop}
    >
      {children}
    </Th>
  );
}
