import { groupArchive, keepList, mergeArchive } from "./data/archiveLists";
import { isBox, isPallet, isProduct, keepValid } from "./data/guards";
import type { ArchiveRow } from "./data/historyRepository";
import { ru } from "./i18n/operations";
import { customServiceName, operationLog, serviceReport, type OperationFacts } from "./operations";
import { monthRange, type InvoiceLineInput } from "./sellerInvoices";
import { storageDay, storageEntries, type StorageRow } from "./storage";
import type { ServiceKind, ServiceSettings } from "./types";

/**
 * Расчёт услуг продавцам за месяц — один модуль на всё, где есть деньги
 * продавца: вкладка «Счета», выставленный счёт и акт, расшифровка в кабинете
 * продавца (Кирилл 25.12: «один модуль, который будет использоваться везде»).
 *
 * Считает сервер, по своим данным: `npm run billing` собирает этот файл со
 * всеми правилами (`operations.ts`, `servicePrices.ts`, `storage.ts`,
 * `sellerInvoices.ts`) в `server/api/src/generated/billing.js`, и второй
 * копии правил на сервере нет. Забытую пересборку ловит `billing.bundle.test.ts`.
 * Отчёт за произвольный период (`useServiceLog`) и демо без сервера берут те
 * же функции напрямую.
 *
 * На входе — кабинет, собранный на одном складе, архив этого склада и строки
 * суток хранения. Чего в данных нет — того нет и в счёте.
 */

export { buildInvoiceDoc, isClosed } from "./sellerInvoices";

/** Кабинет склада, как он лежит в сторе или собран сервером (`focusWarehouse`). */
export interface BillingSource {
  warehouse?: { partners?: { id: string }[] };
  serviceSettings?: ServiceSettings;
  [key: string]: unknown;
}

export interface SellerBill {
  partnerId: string;
  lines: InvoiceLineInput[];
}

/** Факты услуг, которые уходят в архив через неделю (`ARCHIVE_DAYS`). */
export const BILLING_LISTS = [
  "tasks",
  "receivingEvents",
  "requests",
  "shipments",
  "outboundBoxes",
  "expectedShipments",
] as const;

function factsOf(view: BillingSource, archive: ArchiveRow[]): OperationFacts {
  // Архив — одного склада, поэтому группа одна.
  const old = Object.values(groupArchive(archive))[0] ?? {};
  const lists = Object.fromEntries(
    BILLING_LISTS.map((key) => [key, mergeArchive(key, keepList(key, view[key]), old[key])]),
  );
  return {
    ...(lists as unknown as OperationFacts),
    boxes: keepValid(view.boxes, isBox, "billing.boxes").items,
    pallets: keepValid(view.pallets, isPallet, "billing.pallets").items,
    products: keepValid(view.products, isProduct, "billing.products").items,
  };
}

/** Название услуги в документе: своё у склада, иначе — из русского словаря. */
function serviceTitle(settings: ServiceSettings, kind: ServiceKind): string {
  const title = kind.startsWith("custom:")
    ? customServiceName(settings, kind)
    : (settings.names?.[kind] ?? ru[`ops.svc.${kind}` as keyof typeof ru]);
  return (title ?? ru["ops.svc.removed"]).slice(0, 200);
}

/** Услуги месяца по каждому продавцу склада; без услуг продавца в ответе нет. */
export function sellerBills(input: {
  view: BillingSource;
  archive: ArchiveRow[];
  storage: StorageRow[];
  period: string;
  now: number;
}): SellerBill[] {
  const { view, period, now } = input;
  const settings = view.serviceSettings ?? { enabled: {}, prices: {} };
  const range = monthRange(period);
  const log = [
    ...operationLog(factsOf(view, input.archive)),
    ...storageEntries(input.storage, range.from, range.to, storageDay(now)),
  ];
  return (view.warehouse?.partners ?? []).flatMap(({ id }) => {
    const lines = serviceReport(log, settings, { ...range, partnerId: id }).rows.map((r) => ({
      name: serviceTitle(settings, r.kind),
      unit: r.unit,
      qty: r.qty,
      price: r.price,
      days: r.days,
    }));
    return lines.length > 0 ? [{ partnerId: id, lines }] : [];
  });
}
