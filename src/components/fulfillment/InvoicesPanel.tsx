import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText } from "lucide-react";
import { useEditor } from "@/lib/store";
import { sellerInvoicesRepository } from "@/lib/data";
import type { SellerBill } from "@/lib/billing";
import {
  executorOf,
  invoiceStatus,
  isClosed,
  monthRange,
  priceLines,
  recentMonths,
  type InvoiceLineInput,
  type SellerInvoice,
} from "@/lib/sellerInvoices";
import type { Partner } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { nowMs } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";
import { EmptyState } from "./ScreenShell";
import { InvoiceDialog } from "./InvoiceDialog";

/** Месяцев в списке: год назад хватает, старше — в отчёте за свой период. */
const MONTHS = 13;

interface Row {
  partner: Partner;
  lines: InvoiceLineInput[];
  /** Сумма по отчёту сейчас, копейки; `null` — есть услуги без цены. */
  reportKopecks: number | null;
  invoices: SellerInvoice[];
}

/** Услуги месяца: считает сервер (`billing.ts`), экран только показывает. */
function useSellerBills(warehouseId: string, period: string) {
  const key = `${warehouseId}|${period}`;
  const [got, setGot] = useState<{ key: string; bills: SellerBill[] | null }>();
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    void sellerInvoicesRepository.bills(warehouseId, period).then((res) => {
      if (live) setGot({ key, bills: res.ok ? res.data : null });
    });
    return () => {
      live = false;
    };
  }, [warehouseId, period, key, attempt]);
  const now = got?.key === key ? got : undefined;
  return {
    bills: now?.bills ?? null,
    status: !now ? ("loading" as const) : now.bills ? ("ready" as const) : ("failed" as const),
    reload,
  };
}

/**
 * «Счета» — счёт и акт продавцу за месяц (cab-billing, Кирилл 25.12).
 *
 * Строка на продавца: сколько набежало по отчёту услуг, выставлен ли счёт и
 * оплачен ли. Выставленный счёт неизменен — если после него в месяце что-то
 * поменялось (добавили операцию задним числом, сменили цену), строка
 * показывает разницу, а исправление — отменой и новым счётом.
 */
export function InvoicesPanel() {
  const t = useT();
  const warehouse = useEditor((s) => s.warehouse);
  const account = useEditor((s) => s.account);
  const invoices = useEditor((s) => s.sellerInvoices);
  const months = useMemo(() => recentMonths(nowMs(), MONTHS), []);
  // По умолчанию — прошлый месяц: его и выставляют в начале нового.
  const [period, setPeriod] = useState(months[1]);
  const [open, setOpen] = useState<string | null>(null);
  const { bills, status: billsStatus, reload } = useSellerBills(warehouse.id, period);
  const closed = isClosed(period, nowMs());
  const loc = t.lang === "en" ? "en-GB" : "ru-RU";

  useEffect(() => {
    void sellerInvoicesRepository.load(warehouse.id);
  }, [warehouse.id]);

  const monthLabel = (p: string) =>
    new Date(monthRange(p).from + 12 * 3_600_000).toLocaleDateString(loc, {
      month: "long",
      year: "numeric",
      timeZone: "Europe/Moscow",
    });
  const money = (k: number) =>
    `${(k / 100).toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
  const date = (ms: number) => new Date(ms).toLocaleDateString(loc);

  const rows: Row[] = useMemo(
    () =>
      (warehouse.partners ?? [])
        .map((partner) => {
          const lines = bills?.find((b) => b.partnerId === partner.id)?.lines ?? [];
          const priced = priceLines(lines, null);
          const mine = invoices
            .filter(
              (i) =>
                i.warehouseId === warehouse.id && i.partnerId === partner.id && i.period === period,
            )
            .sort((a, b) => b.number - a.number);
          return {
            partner,
            lines,
            // «empty» — услуги есть, но все по нулю: это честный ноль, а не «—».
            reportKopecks:
              priced === "unpriced" ? null : priced === "empty" ? 0 : priced.totalKopecks,
            invoices: mine,
          };
        })
        .filter((r) => r.lines.length > 0 || r.invoices.length > 0),
    [warehouse.partners, warehouse.id, bills, invoices, period],
  );
  const active = rows.find((r) => r.partner.id === open);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          className="w-56"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label={t("invoice.month")}
        >
          {months.map((m, i) => (
            <option key={m} value={m}>
              {i === 0 ? t("invoice.monthCurrent", { month: monthLabel(m) }) : monthLabel(m)}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground">
          {t(closed ? "invoice.note.closed" : "invoice.note.open")}
        </p>
      </div>
      {!executorOf(account) && <p className="warn-chip text-xs">{t("invoice.err.requisites")}</p>}

      {billsStatus === "failed" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="warn-chip text-xs">{t("invoice.bills.failed")}</p>
          <Button size="sm" variant="outline" onClick={reload}>
            {t("invoice.bills.retry")}
          </Button>
        </div>
      )}
      {billsStatus === "loading" && (
        <p className="text-xs text-muted-foreground">{t("invoice.bills.loading")}</p>
      )}

      {rows.length === 0 && billsStatus !== "ready" ? null : rows.length === 0 ? (
        <EmptyState icon={<FileText className="size-5" />} title={t("invoice.empty")} />
      ) : (
        <Table fill>
          <TableHeader>
            <Th>{t("invoice.col.partner")}</Th>
            <Th align="right">{t("invoice.col.report")}</Th>
            <Th>{t("invoice.col.invoice")}</Th>
            <Th>{t("invoice.col.status")}</Th>
          </TableHeader>
          <tbody className="tabular-nums">
            {rows.map((r) => {
              const live = r.invoices.find((i) => !i.cancelledAt);
              const status = live ? invoiceStatus(live) : null;
              const drift =
                live && bills && r.reportKopecks !== null ? r.reportKopecks - live.totalKopecks : 0;
              return (
                <Tr key={r.partner.id} onOpen={() => setOpen(r.partner.id)}>
                  <Td>
                    {/* С клавиатуры счёт открывает имя продавца (`Tr onOpen`). */}
                    <button
                      type="button"
                      className="text-left font-medium hover:underline"
                      onClick={() => setOpen(r.partner.id)}
                    >
                      {r.partner.name}
                    </button>
                  </Td>
                  <Td align="right">
                    {!bills || r.reportKopecks === null ? "—" : money(r.reportKopecks)}
                  </Td>
                  <Td>
                    {live ? (
                      <span className="flex flex-col">
                        {t("invoice.numberLine", {
                          number: live.number,
                          date: date(live.issuedAt),
                          sum: money(live.totalKopecks),
                        })}
                        {drift !== 0 && (
                          <span className="text-2xs text-warning-ink">
                            {t("invoice.drift", {
                              sum: `${drift > 0 ? "+" : "−"}${money(Math.abs(drift))}`,
                            })}
                          </span>
                        )}
                      </span>
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td>
                    {status === "paid" ? (
                      <Badge tone="success">{t("invoice.status.paid")}</Badge>
                    ) : status === "issued" ? (
                      <Badge tone="primary">{t("invoice.status.issued")}</Badge>
                    ) : closed ? (
                      <Badge tone="warning">{t("invoice.status.none")}</Badge>
                    ) : (
                      <Badge>{t("invoice.status.draft")}</Badge>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {active && (
        <InvoiceDialog
          partner={active.partner}
          period={period}
          lines={active.lines}
          onStale={reload}
          invoices={active.invoices}
          monthLabel={monthLabel(period)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
