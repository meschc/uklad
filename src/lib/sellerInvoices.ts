import type { DayQty } from "./operations";
import type { Account, Partner } from "./types";

/**
 * Счёт и акт продавцу (cab-billing, миграция 080). Чистые правила: месяц,
 * суммы, стороны. Код один на всех: сервер берёт этот же файл сборкой
 * (`billing.ts` → `server/api/src/generated/billing.js`), а здесь он нужен
 * демо без сервера и черновику на экране.
 *
 * Счёт — только за закрытый месяц по Москве: текущий ещё набирает операции,
 * его видно черновиком. Выставленный счёт неизменен: строки, суммы, реквизиты,
 * НДС и подписант заморожены в `doc`. Исправление — отмена с причиной и новый
 * счёт под новым номером.
 */

/** Ставки НДС 2026: 22 % общая, 5 и 7 % — для упрощёнки. Нет ставки — «без НДС». */
export const VAT_RATES = [5, 7, 22] as const;
export type VatRate = (typeof VAT_RATES)[number];

export interface InvoiceParty {
  name: string;
  inn: string;
  kpp?: string;
  ogrn?: string;
  legalAddress?: string;
}

interface InvoiceLine {
  name: string;
  /** Единица — ключ `ops.unit.*` (как в отчёте) или пусто. */
  unit: string;
  qty: number;
  priceKopecks: number;
  amountKopecks: number;
  /** Расшифровка: по каким суткам набралось количество. */
  days: DayQty[];
}

export interface InvoiceDoc {
  v: 1;
  number: number;
  period: string;
  warehouse: { name: string };
  /** Исполнитель — склад, с банком: по нему продавец платит. */
  executor: InvoiceParty & {
    bank: { bik: string; name: string; correspondentAccount?: string; account: string };
  };
  /** Заказчик — продавец. */
  customer: InvoiceParty;
  vatRate: VatRate | null;
  signer: { name: string; title?: string } | null;
  lines: InvoiceLine[];
  totalKopecks: number;
  vatKopecks: number;
}

export interface SellerInvoice {
  id: string;
  number: number;
  warehouseId: string;
  partnerId: string;
  /** Месяц, «2026-11». */
  period: string;
  doc: InvoiceDoc;
  totalKopecks: number;
  issuedAt: number;
  paidAt?: number;
  cancelledAt?: number;
  cancelReason?: string;
}

/** Строка, как её посчитал отчёт услуг: цена в рублях, `null` — цены нет. */
export interface InvoiceLineInput {
  name: string;
  unit: string;
  qty: number;
  price: number | null;
  days: DayQty[];
}

export type InvoiceRefusal =
  | "period_open"
  | "changed"
  | "unpriced"
  | "empty"
  | "requisites"
  | "customer_requisites"
  | "exists";

const MSK_MS = 3 * 3_600_000;

/** Месяц по Москве — «2026-12». */
const mskMonth = (ms: number): string => new Date(ms + MSK_MS).toISOString().slice(0, 7);

/** Границы месяца по Москве, мс: от первой миллисекунды до последней. */
export function monthRange(period: string): { from: number; to: number } {
  const [y, m] = period.split("-").map(Number);
  return { from: Date.UTC(y, m - 1, 1) - MSK_MS, to: Date.UTC(y, m, 1) - MSK_MS - 1 };
}

/** Месяц закрыт: счёт за него можно выставлять. */
export const isClosed = (period: string, now: number): boolean => period < mskMonth(now);

/** Последние `n` месяцев, новые сверху, текущий первым. */
export function recentMonths(now: number, n: number): string[] {
  const [y, m] = mskMonth(now).split("-").map(Number);
  return Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7),
  );
}

export type InvoiceStatus = "issued" | "paid" | "cancelled";

export const invoiceStatus = (inv: SellerInvoice): InvoiceStatus =>
  inv.cancelledAt ? "cancelled" : inv.paidAt ? "paid" : "issued";

/** Живой (не отменённый) счёт продавца за месяц на складе. */
export const liveInvoice = (
  list: SellerInvoice[],
  warehouseId: string,
  partnerId: string,
  period: string,
): SellerInvoice | undefined =>
  list.find(
    (i) =>
      !i.cancelledAt &&
      i.warehouseId === warehouseId &&
      i.partnerId === partnerId &&
      i.period === period,
  );

/** Строки со ставкой → суммы в копейках или отказ. */
export function priceLines(
  lines: InvoiceLineInput[],
  vatRate: VatRate | null,
): Pick<InvoiceDoc, "lines" | "totalKopecks" | "vatKopecks"> | "unpriced" | "empty" {
  if (lines.some((l) => l.price === null)) return "unpriced";
  const priced = lines.map((l) => {
    const priceKopecks = Math.round((l.price ?? 0) * 100);
    return {
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      priceKopecks,
      amountKopecks: Math.round(l.qty * priceKopecks),
      days: l.days,
    };
  });
  const total = priced.reduce((s, l) => s + l.amountKopecks, 0);
  if (total <= 0) return "empty";
  // НДС «в том числе»: цены услуг склад назначает с налогом.
  const vat = vatRate ? Math.round((total * vatRate) / (100 + vatRate)) : 0;
  return { lines: priced, totalKopecks: total, vatKopecks: vat };
}

/** Реквизит из кабинета: обрезан — счёт хранится навсегда, лишнему в нём не место. */
const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 300) : "");

/** Реквизиты склада: `null` — для счёта не хватает (ИНН, БИК, банк, счёт). */
export function executorOf(a: Account): InvoiceDoc["executor"] | null {
  const name = str(a.org) || str(a.name);
  const [inn, bik, bankName, account] = [a.inn, a.bik, a.bankName, a.bankAccount].map(str);
  if (!name || !inn || !bik || !bankName || !account) return null;
  return {
    name,
    inn,
    kpp: str(a.kpp) || undefined,
    ogrn: str(a.ogrn) || undefined,
    legalAddress: str(a.legalAddress) || undefined,
    bank: {
      bik,
      name: bankName,
      correspondentAccount: str(a.correspondentAccount) || undefined,
      account,
    },
  };
}

/** Заказчик — продавец: юрлицо и ИНН обязательны. */
function customerOf(p: Partner): InvoiceParty | null {
  const name = str(p.legalName) || str(p.name);
  if (!name || !str(p.inn)) return null;
  return {
    name,
    inn: str(p.inn),
    kpp: str(p.kpp) || undefined,
    ogrn: str(p.ogrn) || undefined,
    legalAddress: str(p.legalAddress) || undefined,
  };
}

/** Ставка и подписант из кабинета: «без НДС» и «без подписанта» — по умолчанию. */
export function termsOf(a: Account): Pick<InvoiceDoc, "vatRate" | "signer"> {
  const rate = (VAT_RATES as readonly number[]).includes(a.vatRate ?? -1);
  const name = str(a.signerName);
  return {
    vatRate: rate ? (a.vatRate as VatRate) : null,
    signer: name ? { name, title: str(a.signerTitle) || undefined } : null,
  };
}

/**
 * Документ счёта — как его соберёт сервер. Для черновика текущего месяца
 * (`number` = 0) и выставления в демо.
 */
export function buildInvoiceDoc(input: {
  number: number;
  period: string;
  warehouseName: string;
  account: Account;
  partner: Partner;
  lines: InvoiceLineInput[];
}): InvoiceDoc | Exclude<InvoiceRefusal, "period_open" | "changed" | "exists"> {
  const executor = executorOf(input.account);
  if (!executor) return "requisites";
  const customer = customerOf(input.partner);
  if (!customer) return "customer_requisites";
  const terms = termsOf(input.account);
  const priced = priceLines(input.lines, terms.vatRate);
  if (typeof priced === "string") return priced;
  return {
    v: 1,
    number: input.number,
    period: input.period,
    warehouse: { name: str(input.warehouseName) },
    executor,
    customer,
    ...terms,
    ...priced,
  };
}
