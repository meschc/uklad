import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dimsText } from "@/lib/address";
import { type ColumnMap, type FieldKey, type ImportRow } from "@/lib/importProducts";
import { catLabel, type TFunc } from "@/lib/i18n";
import { Select } from "@/components/ui/select";
import { FormError } from "@/components/ui/field";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";

/**
 * Части панели импорта: «что в колонках» и предпросмотр строк. Сама панель,
 * чтение файла и загрузка — в `ImportDialog`.
 */

/** Колонки файла → поле Уклада. Поле занято другой колонкой — переезжает сюда. */
export function ColumnPicker({
  headers,
  sample,
  columns,
  headerLine,
  fields,
  onChange,
  t,
}: {
  /** Что можно выбрать: поля карточки, а начальнику ещё количество и ячейку. */
  fields: readonly FieldKey[];
  headers: string[];
  /** Первая строка данных — подсказка, что в колонке. */
  sample: string[];
  columns: ColumnMap;
  headerLine: number;
  onChange: (next: ColumnMap) => void;
  t: TFunc;
}) {
  const pick = (i: number, f: FieldKey | null) =>
    onChange(columns.map((c, j) => (j === i ? f : c === f ? null : c)));
  return (
    <section className="mt-3">
      <p className="text-sm font-semibold">{t("import.columns.title")}</p>
      <p className="text-xs text-muted-foreground">
        {t("import.columns.hint", { line: headerLine })}
      </p>
      <div className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {headers.map((h, i) => (
          <div key={i} className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{h || t("import.columns.empty")}</p>
              <p className="truncate text-xs text-muted-foreground">{sample[i] || "—"}</p>
            </div>
            <Select
              size="sm"
              className="w-36 shrink-0"
              value={columns[i] ?? ""}
              aria-label={h}
              onChange={(e) => pick(i, (e.target.value || null) as FieldKey | null)}
            >
              <option value="">{t("import.columns.skip")}</option>
              {fields.map((f) => (
                <option key={f} value={f}>
                  {t(`field.${f}`)}
                </option>
              ))}
            </Select>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Строк в предпросмотре: остальные тоже грузятся, просто не рисуются. */
const PREVIEW_ROWS = 200;

const STATUS = {
  create: { key: "import.status.create", cls: "text-success" },
  update: { key: "import.status.update", cls: "text-primary" },
  skip: { key: "import.status.skip", cls: "text-muted-foreground" },
} as const;

function Status({ row, t }: { row: ImportRow; t: TFunc }) {
  if (row.action === "error") {
    const [first] = row.errors;
    return (
      <span
        className="inline-flex items-center gap-1 text-destructive"
        title={row.errors.map((e) => t(e.key, e.vars)).join("; ")}
      >
        <AlertTriangle className="size-3 shrink-0" />
        {t(first.key, first.vars)}
        {row.errors.length > 1 ? ` +${row.errors.length - 1}` : ""}
      </span>
    );
  }
  const s = STATUS[row.action];
  return (
    <span className={`inline-flex items-center gap-1 ${s.cls}`}>
      {row.action === "create" && <Check className="size-3" />}
      {t(s.key)}
    </span>
  );
}

export function ImportPreview({
  rows,
  stock,
  t,
}: {
  rows: ImportRow[];
  /** Показать колонку начального остатка. */
  stock: boolean;
  t: TFunc;
}) {
  return (
    <section className="mt-4">
      <Table size="sm" fill>
        <TableHeader>
          <Th>{t("import.col.status")}</Th>
          <Th>{t("import.col.line")}</Th>
          <Th>{t("table.col.sku")}</Th>
          <Th>{t("table.col.name")}</Th>
          <Th>{t("table.col.category")}</Th>
          <Th>{t("table.col.dims")}</Th>
          {stock && <Th>{t("import.col.stock")}</Th>}
        </TableHeader>
        <tbody>
          {rows.slice(0, PREVIEW_ROWS).map((r) => (
            <Tr key={r.line}>
              <Td>
                <Status row={r} t={t} />
              </Td>
              <Td num muted align="left">
                {r.line}
              </Td>
              <Td mono muted>
                {r.sku || "—"}
              </Td>
              <Td>{r.name || "—"}</Td>
              <Td>
                {!r.category
                  ? "—"
                  : r.newCategory
                    ? t("import.newCategory", { cat: r.category })
                    : catLabel(t, r.category)}
              </Td>
              <Td num muted align="left">
                {dimsText(r) ?? "—"}
              </Td>
              {stock && (
                <Td num muted align="left">
                  {!r.qty
                    ? "—"
                    : r.cellText
                      ? t("import.stockAt", { qty: r.qty, cell: r.cellText })
                      : t("import.stockNoCell", { qty: r.qty })}
                </Td>
              )}
            </Tr>
          ))}
        </tbody>
      </Table>
      {rows.length > PREVIEW_ROWS && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t("import.previewCut", { shown: PREVIEW_ROWS, total: rows.length })}
        </p>
      )}
    </section>
  );
}

export function ImportAlert({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <FormError className="mt-3">
      <span className="font-semibold">{title}</span>
      <span className="mt-0.5 block text-xs leading-relaxed">{children}</span>
    </FormError>
  );
}

/** Кнопки подвала импорта: отмена и «Загрузить N» с повтором после отказа. */
export function ImportActions({
  ready,
  pending,
  failed,
  onCancel,
  onImport,
  t,
}: {
  ready: number;
  pending: boolean;
  failed: boolean;
  onCancel: () => void;
  onImport: () => void;
  t: TFunc;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button variant="ghost" size="sm" onClick={onCancel}>
        {t("common.cancel")}
      </Button>
      <Button size="sm" disabled={ready === 0 || pending} onClick={onImport}>
        {pending && <Loader2 className="animate-spin" />}
        {pending
          ? t("data.busy")
          : failed
            ? t("data.retry")
            : t("import.doImport", { n: ready > 0 ? ready : "" })}
      </Button>
    </div>
  );
}
