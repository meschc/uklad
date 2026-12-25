import { useWarehouseProducts } from "@/lib/warehouseProducts";
import { useState } from "react";
import { Plus, Store } from "lucide-react";
import { useEditor } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { SortTh, useDataTable } from "@/components/ui/data-table";
import { Table, TableHeader, Td, Th, Tr } from "@/components/ui/table";
import { PartnerCard } from "./PartnerCard";
import { FloatingAction } from "@/components/ui/floating-action";

/**
 * Партнёры-продавцы склада (п.15). Товар на складе принадлежит разным
 * продавцам, и это отдельная сущность, а не поле в карточке товара: партнёра
 * заводят один раз, а дальше выбирают из списка.
 */
export function PartnersSection({ readOnly = false }: { readOnly?: boolean }) {
  const partners = useEditor((s) => s.warehouse.partners);
  // id открытой карточки; "" — панель нового партнёра.
  const [openId, setOpenId] = useState<string | null>(null);
  const products = useWarehouseProducts();
  const t = useT();

  const list = partners ?? [];
  const goods = new Map<string, number>();
  for (const { partnerId } of products)
    if (partnerId) goods.set(partnerId, (goods.get(partnerId) ?? 0) + 1);
  const table = useDataTable(list, [
    { id: "name", value: (p) => p.name },
    { id: "goods", value: (p) => goods.get(p.id) ?? 0 },
  ]);
  const open = list.find((p) => p.id === openId) ?? null;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Store className="size-3.5 text-muted-foreground" />
          {t("partners.title")} · {list.length}
        </h2>
        {!readOnly && (
          <>
            <Button size="sm" className="max-md:hidden" onClick={() => setOpenId("")}>
              <Plus className="size-3.5" />
              {t("partners.add")}
            </Button>
            <FloatingAction
              icon={<Plus className="size-4" />}
              label={t("partners.add")}
              onClick={() => setOpenId("")}
            />
          </>
        )}
      </div>

      {list.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("partners.empty")}</p>
      ) : (
        // Таблица ДС, как на остальных экранах (Кирилл 28.11: «снова элемент
        // таблицы не тот»): была сетка из кнопок, похожая на таблицу. Строки —
        // для чтения, правка в карточке партнёра (Кирилл 12 ноя).
        <Table>
          <TableHeader>
            <SortTh table={table.table} id="name">
              {t("partners.col.name")}
            </SortTh>
            <Th>{t("partners.col.contact")}</Th>
            <Th>{t("partners.col.person")}</Th>
            <Th>{t("partners.phone")}</Th>
            <SortTh table={table.table} id="goods" align="right">
              {t("partners.col.goods")}
            </SortTh>
          </TableHeader>
          <tbody>
            {table.rows.map((p) => (
              <Tr key={p.id} onOpen={() => setOpenId(p.id)}>
                <Td stack="title" strong>
                  <button
                    type="button"
                    onClick={() => setOpenId(p.id)}
                    className="tap-target text-left"
                  >
                    {p.name}
                  </button>
                </Td>
                <Td muted max="md" data-label={t("partners.col.contact")}>
                  {p.contact || "—"}
                </Td>
                <Td data-label={t("partners.col.person")}>{p.person || "—"}</Td>
                <Td num align="left" data-label={t("partners.phone")}>
                  {p.phone || "—"}
                </Td>
                <Td num data-label={t("partners.col.goods")}>
                  {goods.get(p.id) ?? 0}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {(open || openId === "") && (
        <PartnerCard key={openId} partner={open ?? undefined} onClose={() => setOpenId(null)} />
      )}
    </section>
  );
}
