import { useEffect, useState } from "react";
import { FileText, Printer, X } from "lucide-react";
import { useEditor } from "@/lib/store";
import { sellerInvoicesRepository } from "@/lib/data";
import { invoiceStatus, monthRange, type SellerInvoice } from "@/lib/sellerInvoices";
import { useT } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogFooter, DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";
import { EmptyState } from "./ScreenShell";
import { FitToWidth } from "./FitToWidth";
import { InvoiceSheet, type InvoiceSheetKind } from "./InvoiceSheet";

/**
 * Счета склада продавцу — на чтение: номер, месяц, сумма, оплачен ли, лист
 * счёта и акта для печати. С сервера приходят только свои
 * (`GET /api/seller/invoices`), и в демо экран тоже берёт только счета
 * продавца сессии (`session.user.partnerId`). Отменённые видны тоже:
 * продавец должен знать, по какому счёту не платить.
 */
export function SellerInvoices() {
  const t = useT();
  const me = useEditor((s) => s.session.user.partnerId);
  const all = useEditor((s) => s.sellerInvoices);
  const [open, setOpen] = useState<SellerInvoice | null>(null);
  const loc = t.lang === "en" ? "en-GB" : "ru-RU";

  useEffect(() => {
    void sellerInvoicesRepository.loadMine();
  }, []);

  const list = all
    .filter((i) => i.partnerId === me)
    .slice()
    .sort((a, b) => b.number - a.number);
  const month = (p: string) =>
    new Date(monthRange(p).from + 12 * 3_600_000).toLocaleDateString(loc, {
      month: "long",
      year: "numeric",
      timeZone: "Europe/Moscow",
    });
  const money = (k: number) =>
    `${(k / 100).toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;

  if (list.length === 0) {
    return <EmptyState icon={<FileText className="size-5" />} title={t("invoice.seller.empty")} />;
  }
  return (
    <>
      <Table fill>
        <TableHeader>
          <Th>{t("invoice.col.invoice")}</Th>
          <Th>{t("invoice.month")}</Th>
          <Th align="right">{t("invoice.sheet.total")}</Th>
          <Th>{t("invoice.col.status")}</Th>
        </TableHeader>
        <tbody className="tabular-nums">
          {list.map((inv) => {
            const status = invoiceStatus(inv);
            return (
              <Tr key={inv.id} onOpen={() => setOpen(inv)} dim={status === "cancelled"}>
                <Td>
                  <button
                    type="button"
                    className="text-left font-medium hover:underline"
                    onClick={() => setOpen(inv)}
                  >
                    № {inv.number}
                  </button>
                </Td>
                <Td>{month(inv.period)}</Td>
                <Td align="right">{money(inv.totalKopecks)}</Td>
                <Td>
                  {status === "paid" ? (
                    <Badge tone="success">{t("invoice.status.paid")}</Badge>
                  ) : status === "issued" ? (
                    <Badge tone="primary">{t("invoice.status.issued")}</Badge>
                  ) : (
                    <Badge>{t("invoice.sheet.cancelled")}</Badge>
                  )}
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
      {open && <SellerInvoicePanel invoice={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function SellerInvoicePanel({ invoice, onClose }: { invoice: SellerInvoice; onClose: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<InvoiceSheetKind>("invoice");
  const sheet = (
    <InvoiceSheet
      doc={invoice.doc}
      kind={kind}
      issuedAt={invoice.issuedAt}
      cancelled={!!invoice.cancelledAt}
    />
  );
  return (
    <DialogShell size="3xl" scroll onClose={onClose}>
      <DialogHeader>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">№ {invoice.number}</p>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("common.close")}>
          <X className="size-4" />
        </Button>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4 scrollbar-thin">
        <Segmented
          size="md"
          value={kind}
          onChange={setKind}
          ariaLabel={t("invoice.dialog.kind")}
          options={[
            { value: "invoice" as InvoiceSheetKind, label: t("invoice.kind.invoice") },
            { value: "act" as InvoiceSheetKind, label: t("invoice.kind.act") },
            { value: "details" as InvoiceSheetKind, label: t("invoice.kind.details") },
          ]}
        />
        {invoice.cancelReason && (
          <p className="text-xs text-muted-foreground">{invoice.cancelReason}</p>
        )}
        <div className="rounded-md border border-border bg-muted/40 p-2">
          <FitToWidth widthMm={210} heightMm={297}>
            {sheet}
          </FitToWidth>
        </div>
      </div>
      <div className="print-root hidden print:block">{sheet}</div>
      <DialogFooter>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer className="size-3.5" />
          {t("doc.print")}
        </Button>
      </DialogFooter>
    </DialogShell>
  );
}
