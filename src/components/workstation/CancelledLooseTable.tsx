import { useState } from "react";
import { useEditor } from "@/lib/store";
import { disputesRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import { cancelledLoose, putBackTargets } from "@/lib/cancelledLoose";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { FormError } from "@/components/ui/field";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";
import { fmtAt as fmt } from "./disputeLabels";

/**
 * «Отмена, места нет» (Кирилл 05.12): товар отменённого заказа, собранного
 * без тары (кроссдок), — ни в таре, ни в посылке. Товар не должен пропадать в
 * никуда: он здесь, пока старший не положит его в тару. Решает тот же, кто
 * решает спорное (`canResolve` у `DisputesScreen`).
 */
export function CancelledLooseTable({ canResolve, by }: { canResolve: boolean; by: string }) {
  const t = useT();
  const requests = useEditor((s) => s.requests);
  const products = useEditor((s) => s.products);
  const boxes = useEditor((s) => s.boxes);
  const put = useCommand(disputesRepository.putBack, { exclusive: true });
  const [to, setTo] = useState<Record<string, string>>({});
  const rows = cancelledLoose(requests);
  if (rows.length === 0) return null;
  const targets = putBackTargets(boxes);
  const nameOf = (id: string) => products.find((p) => p.id === id)?.name ?? "—";

  return (
    <section className="mb-6 flex flex-col gap-2">
      <p className="text-sm font-semibold">{t("disputes.loose.title")}</p>
      <p className="max-w-prose text-xs text-muted-foreground">{t("disputes.loose.hint")}</p>
      <Table>
        <TableHeader>
          <Th>{t("disputes.col.product")}</Th>
          <Th>{t("disputes.loose.order")}</Th>
          <Th align="right">{t("disputes.col.qty")}</Th>
          <Th>{t("disputes.found")}</Th>
          <Th />
        </TableHeader>
        <tbody>
          {rows.map(({ request: r, qty }) => (
            <Tr key={r.id}>
              <Td>{nameOf(r.productId)}</Td>
              <Td muted>{r.externalId ?? r.note ?? "—"}</Td>
              <Td num strong>
                {qty}
              </Td>
              <Td muted>{fmt(r.updatedAt)}</Td>
              <Td>
                {canResolve && (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const box = to[r.id];
                      if (box) await put.run(r.id, box, by);
                    }}
                  >
                    <Select
                      className="w-56"
                      aria-label={t("disputes.loose.pickTote")}
                      value={to[r.id] ?? ""}
                      onChange={(e) => setTo({ ...to, [r.id]: e.target.value })}
                    >
                      <option value="">{t("disputes.loose.pickTote")}</option>
                      {targets.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.barcode}
                        </option>
                      ))}
                    </Select>
                    <Button type="submit" size="sm" disabled={!to[r.id] || put.pending}>
                      {t("disputes.loose.put")}
                    </Button>
                  </form>
                )}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {put.error && <FormError>{t(put.error)}</FormError>}
    </section>
  );
}
