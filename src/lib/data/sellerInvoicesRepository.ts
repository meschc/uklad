import type { MsgKey } from "../i18n";
import { buildInvoiceDoc, isClosed, liveInvoice, type SellerInvoice } from "../sellerInvoices";
import { sellerBills, type BillingSource, type SellerBill } from "../billing";
import { storageDay, storageTally } from "../storage";
import { nowMs, uid } from "../utils";
import { apiRequest } from "./api";
import { onServer } from "./badgeRepository";
import { storePort, type StorePort } from "./repository";
import { attempt, fail, ok, type Result } from "./result";

/** Отказ «данные изменились»: экран пересчитывает строки и показывает новую сумму. */
export const isStaleBill = (error: MsgKey | null | undefined) => error === CHANGED;

/**
 * Счёт и акт продавцу (миграция 080, `sellerInvoices.js`). На сервере счёт —
 * неизменная запись: строки, номер, суммы, реквизиты и НДС решает сервер. В
 * демо счета живут в сторе до перезагрузки, а считает их тот же модуль
 * (`billing.ts`) из данных стора.
 */
const CHANGED: MsgKey = "invoice.err.changed";
const ERRORS: Record<string, MsgKey> = {
  period_open: "invoice.err.periodOpen",
  changed: CHANGED,
  unpriced: "invoice.err.unpriced",
  empty: "invoice.err.empty",
  requisites: "invoice.err.requisites",
  customer_requisites: "invoice.err.customer",
  exists: "invoice.err.exists",
  paid: "invoice.err.paid",
  cancelled: "invoice.err.cancelled",
  not_found: "invoice.err.notFound",
};

function isInvoice(v: unknown): v is SellerInvoice {
  if (typeof v !== "object" || v === null) return false;
  const i = v as Record<string, unknown>;
  return (
    typeof i.id === "string" &&
    Number.isInteger(i.number) &&
    typeof i.warehouseId === "string" &&
    typeof i.partnerId === "string" &&
    typeof i.period === "string" &&
    typeof i.doc === "object" &&
    i.doc !== null &&
    Array.isArray((i.doc as { lines?: unknown }).lines) &&
    typeof i.totalKopecks === "number" &&
    typeof i.issuedAt === "number"
  );
}

export interface IssueInput {
  warehouseId: string;
  partnerId: string;
  period: string;
  /** Итог черновика, который видел человек: сервер сверит его со своим. */
  totalKopecks: number;
}

function isBill(v: unknown): v is SellerBill {
  if (typeof v !== "object" || v === null) return false;
  const b = v as Record<string, unknown>;
  return typeof b.partnerId === "string" && Array.isArray(b.lines);
}

export function createSellerInvoicesRepository(port: StorePort = storePort) {
  const list = () => port.get().sellerInvoices ?? [];
  const put = (inv: SellerInvoice) =>
    port.set({ sellerInvoices: [inv, ...list().filter((x) => x.id !== inv.id)] });

  const fetchList = async (path: string): Promise<Result<void>> => {
    if (!onServer(port)) return ok(undefined);
    const res = await attempt(() => apiRequest("GET", path), "sync.err.network");
    if (!res.ok) return res;
    const { status, body } = res.data;
    // Счета не положены этому входу — экран без них, а не ошибка.
    if (status === 403) return ok(undefined);
    if (status !== 200 || !Array.isArray(body.invoices)) return fail("sync.err.network");
    port.set({ sellerInvoices: (body.invoices as unknown[]).filter(isInvoice) });
    return ok(undefined);
  };

  const post = async (
    path: string,
    body: Record<string, unknown>,
  ): Promise<Result<SellerInvoice>> => {
    const res = await attempt(() => apiRequest("POST", path, body), "sync.err.network");
    if (!res.ok) return res;
    const { status, body: reply } = res.data;
    if (status === 200 && isInvoice(reply.invoice)) {
      put(reply.invoice);
      return ok(reply.invoice);
    }
    return fail(ERRORS[String(reply.error)] ?? "data.failed");
  };

  /** Демо: услуги месяца из стора. Истории хранения без сервера нет — только сегодня. */
  const localBills = (period: string): SellerBill[] => {
    const st = port.get();
    const now = nowMs();
    const day = storageDay(now);
    const tally = storageTally({
      floors: st.warehouse.floors ?? [],
      boxes: st.boxes ?? [],
      products: st.products ?? [],
      placements: st.placements ?? {},
    });
    return sellerBills({
      view: st as unknown as BillingSource,
      archive: [],
      storage: tally.map((r) => ({ ...r, day })),
      period,
      now,
    });
  };

  /** Демо: отметка на счёте из стора с теми же отказами, что у сервера. */
  const markLocal = (id: string, patch: Partial<SellerInvoice>): Result<SellerInvoice> => {
    const inv = list().find((x) => x.id === id);
    if (!inv) return fail(ERRORS.not_found);
    if (inv.cancelledAt) return fail(ERRORS.cancelled);
    if (inv.paidAt) return fail(ERRORS.paid);
    const next = { ...inv, ...patch };
    put(next);
    return ok(next);
  };

  return {
    /** Руководитель: счета склада с сервера в стор. В демо — то, что уже есть. */
    load: (warehouseId: string) =>
      fetchList(`/cabinet/seller-invoices?warehouse=${encodeURIComponent(warehouseId)}`),

    /** Продавец: свои счета. */
    loadMine: () => fetchList("/seller/invoices"),

    /** Услуги месяца по продавцам склада — строками будущего счёта. */
    bills: async (warehouseId: string, period: string): Promise<Result<SellerBill[]>> => {
      if (!onServer(port)) return ok(localBills(period));
      const path = `/cabinet/seller-bills?warehouse=${encodeURIComponent(warehouseId)}&period=${period}`;
      const res = await attempt(() => apiRequest("GET", path), "sync.err.network");
      if (!res.ok) return res;
      const { status, body } = res.data;
      if (status !== 200 || !Array.isArray(body.bills)) return fail("sync.err.network");
      return ok((body.bills as unknown[]).filter(isBill));
    },

    /** Выставить счёт за закрытый месяц. */
    issue: async (input: IssueInput): Promise<Result<SellerInvoice>> => {
      if (onServer(port)) {
        return post("/cabinet/seller-invoices", {
          warehouse: input.warehouseId,
          partner: input.partnerId,
          period: input.period,
          total: input.totalKopecks,
        });
      }
      const now = nowMs();
      if (!isClosed(input.period, now)) return fail(ERRORS.period_open);
      const st = port.get();
      const partner = (st.warehouse.partners ?? []).find((p) => p.id === input.partnerId);
      if (!partner) return fail(ERRORS.not_found);
      if (liveInvoice(list(), input.warehouseId, input.partnerId, input.period)) {
        return fail(ERRORS.exists);
      }
      const number = list().reduce((m, x) => Math.max(m, x.number), 0) + 1;
      const doc = buildInvoiceDoc({
        number,
        period: input.period,
        warehouseName: st.warehouse.name,
        account: st.account,
        partner,
        lines: localBills(input.period).find((b) => b.partnerId === partner.id)?.lines ?? [],
      });
      if (typeof doc === "string") return fail(ERRORS[doc]);
      if (doc.totalKopecks !== input.totalKopecks) return fail(CHANGED);
      const inv: SellerInvoice = {
        id: uid("inv"),
        number,
        warehouseId: input.warehouseId,
        partnerId: input.partnerId,
        period: input.period,
        doc,
        totalKopecks: doc.totalKopecks,
        issuedAt: now,
      };
      put(inv);
      return ok(inv);
    },

    /** Отметить оплату — один раз, отменённый не оплатить. */
    markPaid: async (id: string): Promise<Result<SellerInvoice>> =>
      onServer(port)
        ? post("/cabinet/seller-invoices/paid", { id })
        : markLocal(id, { paidAt: nowMs() }),

    /** Отменить с причиной — оплаченный не отменить; номер не переиспользуется. */
    cancel: async (id: string, reason: string): Promise<Result<SellerInvoice>> => {
      const why = reason.trim();
      if (!why) return fail("invoice.err.reason");
      return onServer(port)
        ? post("/cabinet/seller-invoices/cancel", { id, reason: why })
        : markLocal(id, { cancelledAt: nowMs(), cancelReason: why });
    },
  };
}

export const sellerInvoicesRepository = createSellerInvoicesRepository();
