import type { InvoiceDoc, InvoiceParty } from "@/lib/sellerInvoices";
import { monthRange } from "@/lib/sellerInvoices";
import { useT, type MsgKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Td, Th } from "./DocumentSheet";

/**
 * Печатный счёт на оплату и акт оказанных услуг продавцу — из замороженного
 * документа (`InvoiceDoc`): что напечатано, то и выставлено, и перепечатка
 * через месяц даст тот же лист, как бы ни менялись цены и реквизиты.
 *
 * Чёрным по белому и в миллиметрах — как остальные листы (`DocumentSheet`).
 * Дата счёта — день выставления, дата акта — последний день месяца: услуги
 * оказаны за месяц, а не в день, когда склад собрался выставить счёт.
 * Расшифровка — из чего набралось количество каждой строки, по суткам: по ней
 * продавец сверяет счёт со своими поставками и заказами.
 */
export type InvoiceSheetKind = "invoice" | "act" | "details";

const TITLE: Record<InvoiceSheetKind, MsgKey> = {
  invoice: "invoice.sheet.invoiceTitle",
  act: "invoice.sheet.actTitle",
  details: "invoice.sheet.detailsTitle",
};

const locale = (lang: string) => (lang === "en" ? "en-GB" : "ru-RU");

export function InvoiceSheet({
  doc,
  kind,
  issuedAt,
  draft,
  cancelled,
  className,
}: {
  doc: InvoiceDoc;
  kind: InvoiceSheetKind;
  /** Когда выставлен; у черновика — сейчас. */
  issuedAt: number;
  /** Черновик текущего месяца: без номера и с пометкой. */
  draft?: boolean;
  /** Отменённый счёт печатается с пометкой — по нему не платят. */
  cancelled?: boolean;
  className?: string;
}) {
  const t = useT();
  const loc = locale(t.lang);
  const money = (k: number) =>
    (k / 100).toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const date = (ms: number) => new Date(ms).toLocaleDateString(loc, { timeZone: "Europe/Moscow" });
  const range = monthRange(doc.period);
  const month = new Date(range.from + 12 * 3_600_000).toLocaleDateString(loc, {
    month: "long",
    year: "numeric",
    timeZone: "Europe/Moscow",
  });
  const number = draft ? "—" : String(doc.number);
  const title = t(TITLE[kind], {
    number,
    date: date(kind === "act" ? range.to : issuedAt),
  });
  const unit = (u: string) => (u ? t(`ops.unit.${u}` as MsgKey) : "");

  return (
    <div
      className={cn("print-sheet flex flex-col gap-4 bg-white p-[10mm] text-black", className)}
      style={{ width: "210mm", minHeight: "297mm" }}
    >
      {kind === "invoice" && <BankBlock doc={doc} />}

      <header className="border-b-2 border-black pb-2">
        <p className="text-[15px] font-bold leading-tight">{title}</p>
        {(draft || cancelled) && (
          <p className="mt-1 inline-block border border-black px-1.5 text-[10px] font-bold tracking-widest">
            {t(draft ? "doc.stamp.draft" : "invoice.sheet.cancelled")}
          </p>
        )}
      </header>

      <dl className="flex flex-col gap-1.5 text-[11px]">
        <Party label={t("invoice.sheet.executor")} party={doc.executor} />
        <Party label={t("invoice.sheet.customer")} party={doc.customer} />
        <div className="flex gap-1.5">
          <dt className="w-28 shrink-0 text-neutral-600">{t("invoice.sheet.basis")}:</dt>
          <dd className="font-medium">{t("invoice.sheet.basisText", { month })}</dd>
        </div>
      </dl>

      {kind === "details" ? (
        <DetailsTable doc={doc} unit={unit} loc={loc} />
      ) : (
        <>
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-neutral-100">
                <Th className="w-8">№</Th>
                <Th>{t("invoice.sheet.col.name")}</Th>
                <Th className="w-16 text-right">{t("invoice.sheet.col.qty")}</Th>
                <Th className="w-16">{t("invoice.sheet.col.unit")}</Th>
                <Th className="w-20 text-right">{t("invoice.sheet.col.price")}</Th>
                <Th className="w-24 text-right">{t("invoice.sheet.col.sum")}</Th>
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((l, i) => (
                <tr key={i} className="align-top">
                  <Td className="tabular-nums">{i + 1}</Td>
                  <Td>{l.name}</Td>
                  <Td className="text-right tabular-nums">{l.qty.toLocaleString(loc)}</Td>
                  <Td>{unit(l.unit)}</Td>
                  <Td className="text-right tabular-nums">{money(l.priceKopecks)}</Td>
                  <Td className="text-right tabular-nums">{money(l.amountKopecks)}</Td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto flex w-72 flex-col gap-0.5 text-[11px]">
            <Total label={t("invoice.sheet.total")} value={money(doc.totalKopecks)} />
            <Total
              label={
                doc.vatRate
                  ? t("invoice.sheet.vatIncluded", { rate: doc.vatRate })
                  : t("invoice.sheet.noVat")
              }
              value={doc.vatRate ? money(doc.vatKopecks) : "—"}
            />
            <Total label={t("invoice.sheet.toPay")} value={money(doc.totalKopecks)} strong />
          </div>

          <p className="text-[11px]">
            {t("invoice.sheet.summary", { n: doc.lines.length, sum: money(doc.totalKopecks) })}
          </p>
          {kind === "act" && <p className="text-[11px]">{t("invoice.sheet.actClaim")}</p>}

          <Signatures doc={doc} kind={kind} />
        </>
      )}
    </div>
  );
}

/** Услуга и её дни: «01.11 — 5 · 02.11 — 10», сумма дней — количество в счёте. */
function DetailsTable({
  doc,
  unit,
  loc,
}: {
  doc: InvoiceDoc;
  unit: (u: string) => string;
  loc: string;
}) {
  const t = useT();
  const day = (d: string) => d.split("-").slice(1).reverse().join(".");
  return (
    <table className="w-full border-collapse text-[10px]">
      <thead>
        <tr className="bg-neutral-100">
          <Th className="w-44">{t("invoice.sheet.col.name")}</Th>
          <Th>{t("invoice.sheet.col.days")}</Th>
          <Th className="w-20 text-right">{t("invoice.sheet.col.qty")}</Th>
          <Th className="w-16">{t("invoice.sheet.col.unit")}</Th>
        </tr>
      </thead>
      <tbody>
        {doc.lines.map((l, i) => (
          <tr key={i} className="align-top">
            <Td>{l.name}</Td>
            <Td className="tabular-nums leading-relaxed">
              {l.days.map((d, n) => (
                <span key={d.day}>
                  {n > 0 && " · "}
                  <span className="whitespace-nowrap">
                    {day(d.day)} — {d.qty.toLocaleString(loc)}
                  </span>
                </span>
              ))}
            </Td>
            <Td className="text-right tabular-nums">{l.qty.toLocaleString(loc)}</Td>
            <Td>{unit(l.unit)}</Td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Банк получателя — шапка счёта, как в платёжке: по ней продавец платит. */
function BankBlock({ doc }: { doc: InvoiceDoc }) {
  const t = useT();
  const { executor: e } = doc;
  return (
    <table className="w-full border-collapse text-[10px]">
      <tbody>
        <tr>
          <Td className="w-3/5">
            <span className="block">{e.bank.name}</span>
            <span className="text-[8px] text-neutral-600">{t("invoice.sheet.bank")}</span>
          </Td>
          <Td className="w-16">{t("invoice.sheet.bik")}</Td>
          <Td className="font-mono">{e.bank.bik}</Td>
        </tr>
        <tr>
          <Td>
            {t("invoice.sheet.inn")} {e.inn}
            {e.kpp ? ` · ${t("invoice.sheet.kpp")} ${e.kpp}` : ""}
          </Td>
          <Td>{t("invoice.sheet.corr")}</Td>
          <Td className="font-mono">{e.bank.correspondentAccount ?? "—"}</Td>
        </tr>
        <tr>
          <Td>
            <span className="block">{e.name}</span>
            <span className="text-[8px] text-neutral-600">{t("invoice.sheet.payee")}</span>
          </Td>
          <Td>{t("invoice.sheet.account")}</Td>
          <Td className="font-mono">{e.bank.account}</Td>
        </tr>
      </tbody>
    </table>
  );
}

function Party({ label, party }: { label: string; party: InvoiceParty }) {
  const t = useT();
  const parts = [
    party.name,
    `${t("invoice.sheet.inn")} ${party.inn}`,
    party.kpp && `${t("invoice.sheet.kpp")} ${party.kpp}`,
    party.legalAddress,
  ].filter(Boolean);
  return (
    <div className="flex gap-1.5">
      <dt className="w-28 shrink-0 text-neutral-600">{label}:</dt>
      <dd className="min-w-0 flex-1 font-medium">{parts.join(", ")}</dd>
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "font-bold")}>
      <span>{label}:</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/**
 * Подписи: у счёта — только исполнитель, у акта — обе стороны. Подписант
 * склада — из реквизитов («Кто подписывает»), на момент выставления.
 */
function Signatures({ doc, kind }: { doc: InvoiceDoc; kind: InvoiceSheetKind }) {
  const t = useT();
  const who = doc.signer
    ? [doc.signer.title, doc.signer.name].filter(Boolean).join(" ")
    : undefined;
  const sides: { key: MsgKey; who?: string }[] = [
    { key: "invoice.sheet.signExecutor", who },
    ...(kind === "act" ? [{ key: "invoice.sheet.signCustomer" as MsgKey }] : []),
  ];
  return (
    <div className="grid grid-cols-2 gap-8 pt-6 text-[10px]">
      {sides.map((s) => (
        <div key={s.key} className="flex flex-col gap-6">
          <span className="font-semibold">{t(s.key)}</span>
          <div className="flex items-end gap-2">
            <span className="h-4 flex-1 border-b border-black" />
            <span className="w-40 shrink-0 border-b border-black text-center text-[9px]">
              {s.who ?? <span className="text-[8px] text-neutral-500">{t("doc.sign.name")}</span>}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
