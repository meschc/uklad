import { useState } from "react";
import { Columns3, FileInput, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { catLabel, useT, type MsgKey } from "@/lib/i18n";
import type { Partner } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import type { PlaceFilter, TableFilter } from "./tableRows";
import { Select } from "@/components/ui/select";
import { FloatingAction } from "@/components/ui/floating-action";

const PLACE_FILTERS: { id: PlaceFilter; key: MsgKey }[] = [
  { id: "all", key: "table.filter.all" },
  { id: "placed", key: "table.filter.placed" },
  { id: "free", key: "table.filter.free" },
];

/**
 * Панель поиска и фильтров. Меняет фильтр целиком — заплаткой, а не набором
 * отдельных колбэков: панель и так знает про все четыре условия сразу, а экрану
 * важно одно — «фильтр стал вот таким».
 */
export function TableToolbar({
  filter,
  onFilter,
  categories,
  partners,
  counts,
  readOnly,
  canEdit,
  onAdd,
  onImport,
  onFields,
}: {
  filter: TableFilter;
  onFilter: (patch: Partial<TableFilter>) => void;
  categories: readonly string[];
  partners: readonly Partner[];
  counts: { shown: number; total: number; placed: number };
  readOnly: boolean;
  /** Можно менять номенклатуру: импорт, поля, новый товар. */
  canEdit: boolean;
  onAdd: () => void;
  onImport: () => void;
  onFields: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const active =
    (filter.category !== "all" ? 1 : 0) +
    (filter.partnerId !== "all" ? 1 : 0) +
    (filter.place !== "all" ? 1 : 0);
  return (
    <div className="flex shrink-0 flex-col border-b border-border bg-card">
      {/* На телефоне строка переносится: поиск с фильтрами сверху, счётчик и
          действия под ними — ничего не уезжает за край экрана. */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <div className="relative min-w-40 flex-1 sm:flex-none">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filter.query}
            onChange={(e) => onFilter({ query: e.target.value })}
            placeholder={t("table.search")}
            className="h-8 w-full pl-8 pr-7 sm:w-56"
          />
          {filter.query && (
            <button
              onClick={() => onFilter({ query: "" })}
              // Внутри поля: rounded-md (8) − отступ 4 = 4 → DEFAULT.
              className="absolute right-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              title={t("table.clear")}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        {/* Фильтры — одной кнопкой: раскрывают строку под панелью, а не
            растягивают её вбок с прокруткой. Число — сколько условий включено. */}
        <Button
          variant={open || active > 0 ? "secondary" : "ghost"}
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <SlidersHorizontal className="size-3.5" />
          {t("table.filters")}
          {active > 0 && (
            <span className="flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-2xs font-bold text-primary-foreground">
              {active}
            </span>
          )}
        </Button>
        {/* Одна строка действий: главное с подписью, остальное значками. */}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <div className="mr-1 whitespace-nowrap text-xs text-muted-foreground">
            {/* На телефоне — только «237 из 237»: полная строка занимала
                полэкрана. Значок полей — столбцы, а не ползунки: рядом с
                «Фильтрами» ползунки читались как вторая кнопка фильтров. */}
            <span className="sm:hidden">
              {t("table.shownShort", { n: counts.shown, total: counts.total })}
            </span>
            <span className="hidden sm:inline">
              {t("table.shownOf", { n: counts.shown, total: counts.total, placed: counts.placed })}
            </span>
          </div>
          {canEdit && (
            <>
              {/* Главное действие на компьютере — загрузка товаров файлом
                  (Кирилл 22.11): склад заводит номенклатуру импортом. На
                  телефоне файл не грузят, товар заводят на месте, поэтому
                  плавающая кнопка — «Добавить товар», а импорт — значком
                  (Кирилл 26.12, разбор 25.12). */}
              <Button size="sm" className="max-md:hidden" onClick={onImport}>
                <FileInput className="size-3.5" />
                {t("table.import")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="md:hidden"
                onClick={onImport}
                title={t("table.import")}
              >
                <FileInput className="size-3.5" />
                <span className="sr-only">{t("table.import")}</span>
              </Button>
              <FloatingAction
                icon={<Plus className="size-4" />}
                label={t("table.addProduct")}
                onClick={onAdd}
              />
              <Button variant="outline" size="sm" onClick={onFields} title={t("table.fields")}>
                <Columns3 className="size-3.5" />
                <span className="max-md:sr-only">{t("table.fields")}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="max-md:hidden"
                onClick={onAdd}
                title={t("table.addProduct")}
              >
                <Plus className="size-3.5" />
                <span className="max-md:sr-only">{t("table.addProduct")}</span>
              </Button>
            </>
          )}
        </div>
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2">
          <Select
            value={filter.category}
            onChange={(e) => onFilter({ category: e.target.value })}
            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="all">{t("table.allCategories")}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {catLabel(t, c)}
              </option>
            ))}
          </Select>

          {/* Партнёры — отдельный фильтр: на складе лежит товар нескольких
          продавцов, и разбирать его надо по одному партнёру (п.15). */}
          {partners.length > 0 && !readOnly && (
            <Select
              value={filter.partnerId}
              onChange={(e) => onFilter({ partnerId: e.target.value })}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="all">{t("table.allPartners")}</option>
              <option value="">{t("product.partnerNone")}</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}

          <Segmented
            value={filter.place}
            onChange={(place) => onFilter({ place })}
            options={PLACE_FILTERS.map((f) => ({ value: f.id, label: t(f.key) }))}
          />
        </div>
      )}
    </div>
  );
}
