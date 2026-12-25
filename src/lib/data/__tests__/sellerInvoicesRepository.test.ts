import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorState } from "../../store/state";
import type { SellerInvoice } from "../../sellerInvoices";
import type { StorePort } from "../repository";
import { createSellerInvoicesRepository, isStaleBill } from "../sellerInvoicesRepository";

/** Демо: счета в сторе по тем же отказам, что у сервера. */
function setup() {
  let state = {
    session: { source: "local", user: {} },
    account: {
      type: "company",
      name: "Иван",
      org: "ООО Склад",
      inn: "7700000000",
      bik: "044525225",
      bankName: "Банк",
      bankAccount: "40702810000000000000",
    },
    warehouse: {
      id: "w",
      name: "Склад",
      partners: [{ id: "p1", name: "Ромашка", inn: "5000000001" }],
    },
    serviceSettings: { enabled: {}, prices: { marking: 50 } },
    tasks: [
      {
        id: "t1",
        kind: "marking",
        qty: 2,
        partnerId: "p1",
        status: "done",
        createdAt: Date.UTC(2026, 10, 5),
        doneAt: Date.UTC(2026, 10, 5),
      },
    ],
    sellerInvoices: [] as SellerInvoice[],
  } as unknown as EditorState;
  const port: StorePort = {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...(patch as Partial<EditorState>) };
    },
  };
  return { repo: createSellerInvoicesRepository(port), list: () => state.sellerInvoices };
}

const input = (period = "2026-11") => ({
  warehouseId: "w",
  partnerId: "p1",
  period,
  totalKopecks: 10000,
});

afterEach(() => vi.useRealTimers());

describe("счета в демо", () => {
  it("закрытый месяц — счёт с номером; второй за месяц — отказ; после отмены — новый номер", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 10) });
    const { repo, list } = setup();
    const first = await repo.issue(input());
    expect(first.ok && first.data.number).toBe(1);
    expect(first.ok && first.data.totalKopecks).toBe(10000);
    expect(await repo.issue(input())).toEqual({ ok: false, error: "invoice.err.exists" });
    if (!first.ok) throw new Error("нет счёта");
    expect((await repo.cancel(first.data.id, " ")).ok).toBe(false);
    expect((await repo.cancel(first.data.id, "опечатка")).ok).toBe(true);
    expect(await repo.markPaid(first.data.id)).toEqual({
      ok: false,
      error: "invoice.err.cancelled",
    });
    const again = await repo.issue(input());
    expect(again.ok && again.data.number).toBe(2);
    expect(list()).toHaveLength(2);
  });

  it("строки берутся из данных склада; чужая сумма — отказ «данные изменились»", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 10) });
    const { repo } = setup();
    const bills = await repo.bills("w", "2026-11");
    expect(bills.ok && bills.data).toEqual([
      {
        partnerId: "p1",
        lines: [
          {
            name: "Маркировка штрихкодом",
            unit: "unit",
            qty: 2,
            price: 50,
            days: [{ day: "2026-11-05", qty: 2 }],
          },
        ],
      },
    ]);
    const res = await repo.issue({ ...input(), totalKopecks: 1 });
    expect(!res.ok && isStaleBill(res.error)).toBe(true);
  });

  it("текущий месяц — отказ; оплаченный не отменить", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 10) });
    const { repo } = setup();
    expect(await repo.issue(input("2026-12"))).toEqual({
      ok: false,
      error: "invoice.err.periodOpen",
    });
    const inv = await repo.issue(input());
    if (!inv.ok) throw new Error("нет счёта");
    expect((await repo.markPaid(inv.data.id)).ok).toBe(true);
    expect(await repo.cancel(inv.data.id, "передумали")).toEqual({
      ok: false,
      error: "invoice.err.paid",
    });
  });
});
