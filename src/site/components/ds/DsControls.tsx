import { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";
import { card } from "@/components/ui/card";
import { digitsFor } from "@/lib/numberLimits";
import { c, useT } from "../../lib/copy";
import { DsBlock } from "./DsBlock";

/**
 * Живые примитивы `src/components/ui/` — те же компоненты, что в кабинете,
 * а не картинки: страница показывает ровно то, что сейчас в коде.
 */
const T = {
  buttons: c("Кнопки", "Buttons"),
  buttonsNote: c(
    "Высоты 32 / 36 / 40, на телефоне 44. Цвет кнопки — её вариант, тон — только у контурных.",
    "Heights 32 / 36 / 40, 44 on a phone. A button's colour is its variant; only outlined ones take a tone.",
  ),
  save: c("Сохранить", "Save"),
  cancel: c("Отмена", "Cancel"),
  add: c("Добавить", "Add"),
  remove: c("Удалить", "Delete"),
  more: c("Подробнее", "Details"),
  accept: c("Принять", "Accept"),
  fields: c("Поля", "Fields"),
  fieldsNote: c(
    "Подпись сверху, подсказка или ошибка — под полем. Ошибка заменяет подсказку.",
    "Label on top, hint or error below. The error replaces the hint.",
  ),
  sku: c("Артикул", "SKU"),
  skuHint: c("Как в карточке площадки", "As in the marketplace card"),
  qty: c("Количество", "Quantity"),
  qtyError: c("Больше, чем пришло по накладной", "More than the waybill says"),
  zone: c("Зона", "Zone"),
  zoneStore: c("Хранение", "Storage"),
  zonePack: c("Упаковка", "Packing"),
  switches: c("Переключатель и метки", "Switch and badges"),
  switchesNote: c(
    "Вкладки — только общий переключатель, свои не рисуем. Метка красится ролью.",
    "Tabs are always the shared switch, never hand-made. A badge takes a role colour.",
  ),
  today: c("Сегодня", "Today"),
  week: c("Неделя", "Week"),
  month: c("Месяц", "Month"),
  bNew: c("Новая", "New"),
  bWork: c("В работе", "In progress"),
  bDone: c("Готово", "Done"),
  bWait: c("Ждёт", "Waiting"),
  bErr: c("Не сошлось", "Mismatch"),
  table: c("Таблица", "Table"),
  tableNote: c(
    "Одна таблица на все экраны: цифры по правому краю и моноширинно, пустое — «—», а не ноль.",
    "One table for every screen: numbers right-aligned and tabular, empty is “—”, not zero.",
  ),
  colItem: c("Товар", "Item"),
  colCell: c("Ячейка", "Cell"),
  colQty: c("Остаток", "Stock"),
  colPrice: c("Хранение, ₽", "Storage, ₽"),
  card: c("Карточка", "Card"),
  cardNote: c(
    "Одно скругление и тонкая рамка; окна открываются панелью справа, без всплывающих модалок.",
    "One radius and a thin border; dialogs open as a right-hand panel, not as pop-up modals.",
  ),
  cardTitle: c("Поставка от 28.12", "Delivery of 28.12"),
  cardBody: c(
    "12 коробок, 340 штук. Принято 11 коробок.",
    "12 boxes, 340 units. 11 boxes received.",
  ),
};

const ROWS = [
  { item: c("Худи с капюшоном, M", "Hoodie, M"), cell: "1-12-3-2", qty: 24, price: "180" },
  { item: c("Кроссовки беговые, 41", "Running shoes, 41"), cell: "1-04-1-1", qty: 7, price: "240" },
  { item: c("Шапка вязаная", "Knitted hat"), cell: "2-01-2-4", qty: 0, price: "—" },
];

export function DsControls() {
  const t = useT();
  const [period, setPeriod] = useState<"day" | "week" | "month">("week");
  const [zone, setZone] = useState("store");
  return (
    <>
      <DsBlock title={t(T.buttons)} note={t(T.buttonsNote)}>
        <div className="flex flex-wrap items-center gap-3">
          <Button>{t(T.save)}</Button>
          <Button variant="outline">{t(T.cancel)}</Button>
          <Button variant="secondary">
            <Plus />
            {t(T.add)}
          </Button>
          <Button variant="ghost">{t(T.more)}</Button>
          <Button variant="link">{t(T.more)}</Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="outline" tone="success">
            <Check />
            {t(T.accept)}
          </Button>
          <Button variant="outline" tone="destructive">
            <Trash2 />
            {t(T.remove)}
          </Button>
          <Button size="sm">32</Button>
          <Button>36</Button>
          <Button size="lg">40</Button>
        </div>
      </DsBlock>

      <DsBlock title={t(T.fields)} note={t(T.fieldsNote)}>
        <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
          <Field label={t(T.sku)} hint={t(T.skuHint)}>
            <Input defaultValue="UK-HOOD-M" />
          </Field>
          <Field label={t(T.qty)} error={t(T.qtyError)}>
            <Input defaultValue="36" inputMode="numeric" maxLength={digitsFor("count")} />
          </Field>
          <Field label={t(T.zone)}>
            <Select value={zone} onChange={(e) => setZone(e.target.value)}>
              <option value="store">{t(T.zoneStore)}</option>
              <option value="pack">{t(T.zonePack)}</option>
            </Select>
          </Field>
        </div>
      </DsBlock>

      <DsBlock title={t(T.switches)} note={t(T.switchesNote)}>
        <div className="flex flex-wrap items-center gap-6">
          <Segmented
            value={period}
            onChange={setPeriod}
            ariaLabel={t(T.switches)}
            options={[
              { value: "day", label: t(T.today) },
              { value: "week", label: t(T.week) },
              { value: "month", label: t(T.month) },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <Badge>{t(T.bNew)}</Badge>
            <Badge tone="primary">{t(T.bWork)}</Badge>
            <Badge tone="success">{t(T.bDone)}</Badge>
            <Badge tone="warning">{t(T.bWait)}</Badge>
            <Badge tone="destructive">{t(T.bErr)}</Badge>
          </div>
        </div>
      </DsBlock>

      <DsBlock title={t(T.table)} note={t(T.tableNote)}>
        <div className="max-w-3xl">
          <Table label={t(T.table)}>
            <TableHeader>
              <Th>{t(T.colItem)}</Th>
              <Th>{t(T.colCell)}</Th>
              <Th num>{t(T.colQty)}</Th>
              <Th num>{t(T.colPrice)}</Th>
            </TableHeader>
            <tbody>
              {ROWS.map((r) => (
                <Tr key={r.cell}>
                  <Td>{t(r.item)}</Td>
                  <Td muted>{r.cell}</Td>
                  <Td num>{r.qty}</Td>
                  <Td num muted={r.price === "—"}>
                    {r.price}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      </DsBlock>

      <DsBlock title={t(T.card)} note={t(T.cardNote)}>
        <div className={card({ className: "max-w-sm p-4" })}>
          <div className="flex items-center justify-between gap-3">
            <p className="font-medium">{t(T.cardTitle)}</p>
            <Badge tone="warning">{t(T.bWait)}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{t(T.cardBody)}</p>
        </div>
      </DsBlock>
    </>
  );
}
