import { useState } from "react";
import { FileSignature } from "lucide-react";
import { useEditor } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { VAT_RATES } from "@/lib/sellerInvoices";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Row, ReadValue, RowEditor } from "./ProfileRow";

/**
 * Условия счёта продавцу: ставка НДС и кто подписывает счёт и акт.
 *
 * НДС по умолчанию — «без НДС»: у склада-самозанятого и на упрощёнке без
 * налога его нет, а ставка «на всякий случай» напечатала бы налог, которого
 * склад не платит. Ставка — «в том числе»: цены услуг склад назначает с
 * налогом. Сервер берёт ставку и подписанта в момент выставления и
 * замораживает в счёте: смена здесь прошлые счета не трогает.
 */
export function InvoiceTermsRow() {
  const t = useT();
  const account = useEditor((s) => s.account);
  const updateAccount = useEditor((s) => s.updateAccount);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ vat: "", name: "", title: "" });

  const open = () => {
    setDraft({
      vat: account.vatRate ? String(account.vatRate) : "",
      name: account.signerName ?? "",
      title: account.signerTitle ?? "",
    });
    setEditing(true);
  };

  const save = () => {
    updateAccount({
      vatRate: draft.vat ? Number(draft.vat) : undefined,
      signerName: draft.name.trim() || undefined,
      signerTitle: draft.title.trim() || undefined,
    });
    setEditing(false);
  };

  const vatText = account.vatRate
    ? t("invoice.terms.vatRate", { rate: account.vatRate })
    : t("invoice.terms.vatNone");
  const signer = [account.signerTitle, account.signerName].filter(Boolean).join(" ");

  return (
    <Row icon={<FileSignature className="size-4" />} label={t("invoice.terms.title")}>
      {editing ? (
        <RowEditor onSave={save} onCancel={() => setEditing(false)} canSave>
          <div className="flex w-full flex-col gap-1.5">
            <Select
              value={draft.vat}
              onChange={(e) => setDraft({ ...draft, vat: e.target.value })}
              aria-label={t("invoice.terms.vat")}
              className="h-9"
            >
              <option value="">{t("invoice.terms.vatNone")}</option>
              {VAT_RATES.map((r) => (
                <option key={r} value={r}>
                  {t("invoice.terms.vatRate", { rate: r })}
                </option>
              ))}
            </Select>
            <Input
              value={draft.name}
              maxLength={120}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder={t("invoice.terms.signerName")}
              aria-label={t("invoice.terms.signerName")}
              className="h-9"
            />
            <Input
              value={draft.title}
              maxLength={120}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder={t("invoice.terms.signerTitle")}
              aria-label={t("invoice.terms.signerTitle")}
              className="h-9"
            />
          </div>
        </RowEditor>
      ) : (
        <ReadValue onEdit={open}>
          <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
            <dt className="text-muted-foreground">{t("invoice.terms.vat")}</dt>
            <dd>{vatText}</dd>
            <dt className="text-muted-foreground">{t("invoice.terms.signer")}</dt>
            <dd className={signer ? undefined : "text-muted-foreground"}>
              {signer || t("invoice.terms.signerNone")}
            </dd>
          </dl>
        </ReadValue>
      )}
    </Row>
  );
}
