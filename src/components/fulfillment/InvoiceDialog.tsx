import { useState } from "react";
import { BadgeCheck, Ban, FileCheck2, Printer, X } from "lucide-react";
import { useEditor } from "@/lib/store";
import { isStaleBill, sellerInvoicesRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import {
  buildInvoiceDoc,
  invoiceStatus,
  isClosed,
  type InvoiceLineInput,
  type SellerInvoice,
} from "@/lib/sellerInvoices";
import type { Partner } from "@/lib/types";
import { useT, type MsgKey } from "@/lib/i18n";
import { nowMs } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DialogFooter, DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { FitToWidth } from "./FitToWidth";
import { InvoiceSheet, type InvoiceSheetKind } from "./InvoiceSheet";

const REFUSAL: Record<string, MsgKey> = {
  unpriced: "invoice.err.unpriced",
  empty: "invoice.err.empty",
  requisites: "invoice.err.requisites",
  customer_requisites: "invoice.err.customer",
};

/**
 * Счёт продавцу за месяц — панелью справа: лист счёта или акта и действия.
 *
 * Невыставленный месяц показывается черновиком, собранным по тем же правилам,
 * что у сервера: сразу видно, чего не хватает (цены, реквизитов). Выставленный
 * — ровно тот документ, что заморожен на сервере, а не пересчёт.
 */
export function InvoiceDialog({
  partner,
  period,
  lines,
  invoices,
  monthLabel,
  onStale,
  onClose,
}: {
  partner: Partner;
  period: string;
  /** Услуги месяца, посчитанные сервером, — для черновика. */
  lines: InvoiceLineInput[];
  /** Счета продавца за этот месяц, новые сверху; живой — не отменённый. */
  invoices: SellerInvoice[];
  monthLabel: string;
  /** Сумма изменилась, пока окно было открыто: взять строки заново. */
  onStale: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const warehouse = useEditor((s) => s.warehouse);
  const account = useEditor((s) => s.account);
  const [kind, setKind] = useState<InvoiceSheetKind>("invoice");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const issue = useCommand(sellerInvoicesRepository.issue, { exclusive: true });
  const paid = useCommand(sellerInvoicesRepository.markPaid, { exclusive: true });
  const cancel = useCommand(sellerInvoicesRepository.cancel, { exclusive: true });

  const now = nowMs();
  const closed = isClosed(period, now);
  const live = invoices.find((i) => !i.cancelledAt);
  const past = invoices.filter((i) => i.cancelledAt);
  const draft = live
    ? null
    : buildInvoiceDoc({
        number: 0,
        period,
        warehouseName: warehouse.name,
        account,
        partner,
        lines,
      });
  const doc = live?.doc ?? (typeof draft === "string" ? null : draft);
  const refusal = typeof draft === "string" ? REFUSAL[draft] : null;
  const status = live ? invoiceStatus(live) : null;
  const error = issue.error ?? paid.error ?? cancel.error;
  const busy = issue.pending || paid.pending || cancel.pending;
  const date = (ms: number) => new Date(ms).toLocaleDateString(t.lang === "en" ? "en-GB" : "ru-RU");

  const sheet = doc && (
    <InvoiceSheet doc={doc} kind={kind} issuedAt={live?.issuedAt ?? now} draft={!live} />
  );

  return (
    <DialogShell size="3xl" scroll onClose={onClose}>
      <DialogHeader>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{partner.legalName || partner.name}</p>
          <p className="text-xs text-muted-foreground">
            {live
              ? t("invoice.dialog.issued", { number: live.number, date: date(live.issuedAt) })
              : t(closed ? "invoice.dialog.notIssued" : "invoice.dialog.draft", {
                  month: monthLabel,
                })}
            {status === "paid" && live?.paidAt
              ? ` · ${t("invoice.status.paidOn", { date: date(live.paidAt) })}`
              : ""}
          </p>
        </div>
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
        {refusal && <p className="warn-chip text-xs">{t(refusal)}</p>}
        {!closed && !live && (
          <p className="text-xs text-muted-foreground">{t("invoice.note.open")}</p>
        )}
        {sheet && (
          <div className="rounded-md border border-border bg-muted/40 p-2">
            <FitToWidth widthMm={210} heightMm={297}>
              {sheet}
            </FitToWidth>
          </div>
        )}
        {past.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {past.map((i) => (
              <li key={i.id}>
                {t("invoice.dialog.cancelledLine", {
                  number: i.number,
                  date: date(i.cancelledAt ?? 0),
                  reason: i.cancelReason ?? "",
                })}
              </li>
            ))}
          </ul>
        )}
        {cancelling && (
          <div className="flex flex-col gap-2">
            <Input
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("invoice.cancel.reason")}
              aria-label={t("invoice.cancel.reason")}
            />
            <p className="text-xs text-muted-foreground">{t("invoice.cancel.note")}</p>
          </div>
        )}
        {error && <FormError>{t(error)}</FormError>}
      </div>

      {/* На бумагу — только лист, без панели и масштаба предпросмотра. */}
      {sheet && <div className="print-root hidden print:block">{sheet}</div>}

      <DialogFooter spread>
        <Button variant="outline" disabled={!doc} onClick={() => window.print()}>
          <Printer className="size-3.5" />
          {t("doc.print")}
        </Button>
        <div className="flex gap-2">
          {!live && closed && (
            <Button
              disabled={busy || !!refusal}
              onClick={async () => {
                if (!doc) return;
                const res = await issue.run({
                  warehouseId: warehouse.id,
                  partnerId: partner.id,
                  period,
                  totalKopecks: doc.totalKopecks,
                });
                if (!res.ok && isStaleBill(res.error)) onStale();
              }}
            >
              <FileCheck2 className="size-3.5" />
              {t("invoice.action.issue")}
            </Button>
          )}
          {live && status === "issued" && !cancelling && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setCancelling(true)}>
                <Ban className="size-3.5" />
                {t("invoice.action.cancel")}
              </Button>
              <Button disabled={busy} onClick={() => void paid.run(live.id)}>
                <BadgeCheck className="size-3.5" />
                {t("invoice.action.paid")}
              </Button>
            </>
          )}
          {live && cancelling && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setCancelling(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={busy || !reason.trim()}
                onClick={async () => {
                  const res = await cancel.run(live.id, reason);
                  if (res.ok) setCancelling(false);
                }}
              >
                {t("invoice.action.cancelConfirm")}
              </Button>
            </>
          )}
        </div>
      </DialogFooter>
    </DialogShell>
  );
}
