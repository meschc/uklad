import { useState } from "react";
import { Pencil } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { card } from "@/components/ui/card";
import { SortTh, TableFilters, TableSearch, useDataTable } from "@/components/ui/data-table";
import { Separator } from "@/components/ui/separator";
import { Table, TableHeader, Td, Th, Tr } from "@/components/ui/table";
import { CellCheck, CellInput } from "@/components/ui/table-cells";
import { cn } from "@/lib/utils";
import { Item, Part, Stage } from "./parts";

const GOODS = [
  { sku: "KRU-300-BL", name: "Кружка 300 мл, синяя", cell: "A-03-2-14", qty: 48, state: "ok" },
  { sku: "PLD-130-GR", name: "Плед 130×170, серый", cell: "B-01-1-02", qty: 6, state: "low" },
  { sku: "LMP-E27-9W", name: "Лампа E27, 9 Вт", cell: "A-05-4-08", qty: 210, state: "ok" },
  { sku: "TRM-500-ST", name: "Термос 500 мл, сталь", cell: "C-02-3-11", qty: 0, state: "bad" },
];
const STATE: Record<string, { label: string; tone: "success" | "warning" | "destructive" }> = {
  ok: { label: "На полке", tone: "success" },
  low: { label: "Мало", tone: "warning" },
  bad: { label: "Закончился", tone: "destructive" },
};

function GoodsTable() {
  const [picked, setPicked] = useState<string[]>(["PLD-130-GR"]);
  const dt = useDataTable(GOODS, [
    { id: "name", value: (g) => g.name },
    { id: "sku", value: (g) => g.sku },
    { id: "cell", value: (g) => g.cell },
    { id: "state", value: (g) => g.state, facet: (v) => STATE[v].label },
    { id: "qty", value: (g) => g.qty },
  ]);
  const toggle = (sku: string) =>
    setPicked((p) => (p.includes(sku) ? p.filter((x) => x !== sku) : [...p, sku]));
  const all = picked.length === GOODS.length;
  const total = dt.rows.reduce((sum, g) => sum + g.qty, 0);
  return (
    <div className={cn(card(), "min-w-0")}>
      <div className="mb-3 flex flex-wrap gap-2">
        <TableSearch value={dt.query} onChange={dt.setQuery} placeholder="Название или артикул" />
        <TableFilters
          facets={dt.facets}
          filters={dt.filters}
          onChange={dt.setFilter}
          labels={{ state: "статусы" }}
          allLabel={(c) => `Все ${c}`}
        />
      </div>
      <Table fill label="Пример таблицы товаров">
        <TableHeader>
          <Th width="check">
            <CellCheck
              label="Отметить все"
              checked={all}
              partial={!all && picked.length > 0}
              onChange={() => setPicked(all ? [] : GOODS.map((g) => g.sku))}
            />
          </Th>
          <SortTh table={dt.table} id="name">
            Товар
          </SortTh>
          <Th>Ячейка</Th>
          <Th>Статус</Th>
          <SortTh table={dt.table} id="qty" align="right">
            Остаток
          </SortTh>
          <Th num>Нашли</Th>
        </TableHeader>
        <tbody>
          {dt.rows.map((g) => (
            <Tr key={g.sku} picked={picked.includes(g.sku)}>
              <Td stack="lead">
                <CellCheck
                  label={g.name}
                  checked={picked.includes(g.sku)}
                  onChange={() => toggle(g.sku)}
                />
              </Td>
              <Td stack="title" strong>
                {g.name}
              </Td>
              <Td data-label="Ячейка" mono nowrap>
                {g.cell}
              </Td>
              <Td data-label="Статус">
                <Badge tone={STATE[g.state].tone}>{STATE[g.state].label}</Badge>
              </Td>
              <Td data-label="Остаток" num>
                {g.qty}
              </Td>
              <Td data-label="Нашли" num>
                <CellInput
                  num
                  className="ml-auto"
                  inputMode="numeric"
                  maxLength={5}
                  aria-label={`Нашли: ${g.name}`}
                  placeholder="—"
                />
              </Td>
            </Tr>
          ))}
          <Tr total>
            <Td desktop />
            <Td stack="title">Всего</Td>
            <Td desktop />
            <Td desktop />
            <Td data-label="Остаток" num>
              {total}
            </Td>
            <Td desktop />
          </Tr>
        </tbody>
      </Table>
    </div>
  );
}

export function Data() {
  const [n, setN] = useState(1240);
  return (
    <Part id="data" lead="Как показываем товар, людей и цифры. Данные в примерах вымышленные.">
      <Item
        id="table"
        code="ui/table, ui/data-table"
        text="Одна таблица на все экраны. Числа справа, коды моноширинные, прочерк значит «ещё не считали». На телефоне строка становится карточкой."
      >
        <GoodsTable />
      </Item>
      <Item
        id="card"
        code="ui/card"
        text="Рамка только снаружи. Внутри блоки делят отступ и линия, а не вторая рамка."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={card()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">Приёмка П-1042</p>
                <p className="mt-1 text-sm text-muted-foreground">Дом и свет, 12 коробов</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Изменить приёмку">
                <Pencil />
              </Button>
            </div>
            <Separator className="my-4" />
            <div className="flex items-center justify-between text-sm">
              <Badge tone="primary">Новая</Badge>
              <span className="text-muted-foreground">сегодня, 14:20</span>
            </div>
          </div>
          <div className={card({ className: "border-primary/40 bg-primary/5" })}>
            <p className="font-medium">Выбранная карточка</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Выделение — синяя рамка и лёгкая заливка. Размер не меняется.
            </p>
          </div>
        </div>
      </Item>
      <Item
        id="badge"
        code="ui/badge"
        text="Статус всегда лёгким тоном, не сплошной заливкой. Жёлтый — только если нужно действие человека."
      >
        <Stage>
          <Badge>Черновик</Badge>
          <Badge tone="primary">Новая</Badge>
          <Badge tone="success">Готово</Badge>
          <Badge tone="warning">Расхождение</Badge>
          <Badge tone="destructive">Отменена</Badge>
          <span className="warn-chip text-xs">Не хватает 2 шт.</span>
        </Stage>
      </Item>
      <Item
        id="number"
        code="ui/animated-number, ui/avatar"
        text="Число, которое меняется на глазах, добегает до нового. Без фото у сотрудника свой рисунок, один на всех экранах."
      >
        <Stage className="gap-x-6">
          <AnimatedNumber value={n} className="w-24 text-3xl font-heading" />
          <Button variant="secondary" onClick={() => setN((v) => (v > 9000 ? 1240 : v + 1735))}>
            Добавить пики
          </Button>
          <div className="flex items-center gap-3">
            <Avatar seed="ds-anna" size="sm" />
            <Avatar seed="ds-oleg" />
            <Avatar seed="ds-timur" size="lg" />
          </div>
        </Stage>
      </Item>
    </Part>
  );
}
