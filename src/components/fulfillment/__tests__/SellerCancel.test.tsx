// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { FulfillmentRequest } from "@/lib/types";

/**
 * Отмена своей заявки продавцом: кнопка у своей заявки на любом шаге до
 * отгрузки (Кирилл 05.12, как у площадки), и
 * отменяет второе нажатие, а не первое — без окна, но и не случайным кликом.
 */
const setStatus = vi.fn(async () => ({ ok: true as const, data: undefined }));
vi.mock("@/lib/data", () => ({ requestsRepository: { setStatus: () => setStatus() } }));

const { SellerCancel } = await import("../SellerCancel");

const req = (over: Partial<FulfillmentRequest> = {}): FulfillmentRequest => ({
  id: "req_s1",
  productId: "p-1",
  qty: 2,
  by: "seller",
  status: "new",
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

describe("отмена заявки продавцом", () => {
  test("своя новая: первое нажатие спрашивает, второе отменяет", async () => {
    render(<SellerCancel request={req()} />);
    fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
    expect(setStatus).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Да, отменить" }));
    await vi.waitFor(() => expect(setStatus).toHaveBeenCalledOnce());
  });

  test("собранную и упакованную — можно отменить (прогон FBS 05.12, п. 20)", () => {
    for (const r of [
      req({ status: "in_progress", pickedQty: 1, toteId: "box-1" }),
      req({ status: "done", pickedQty: 2, toteId: "box-1" }),
      req({ status: "done", packedAt: 5 }),
    ]) {
      const { unmount } = render(<SellerCancel request={r} />);
      expect(screen.getByRole("button", { name: "Отменить" })).toBeTruthy();
      unmount();
    }
  });

  test("заведённую складом, уехавшую, отменённую и с бронью — кнопки нет", () => {
    for (const r of [
      req({ by: undefined }),
      req({ status: "shipped", shipmentId: "s" }),
      req({ status: "cancelled" }),
      req({ reservedShipmentId: "exp-1" }),
    ]) {
      const { container, unmount } = render(<SellerCancel request={r} />);
      expect(container.textContent).toBe("");
      unmount();
    }
  });

  // Кирилл 05.12: продавца предупреждаем, что работа склада останется в счёте.
  test("перед поздней отменой говорит, что сборка и упаковка останутся в счёте", () => {
    const cases: [FulfillmentRequest, RegExp][] = [
      [req(), /^Отменить заявку\?$/],
      [req({ status: "in_progress", pickedQty: 1, toteId: "box-1" }), /сборка останется в счёте/],
      [req({ status: "done", packedAt: 5 }), /сборка и упаковка останутся в счёте/],
    ];
    for (const [r, text] of cases) {
      const { unmount } = render(<SellerCancel request={r} />);
      fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
      expect(screen.getByText(text)).toBeTruthy();
      unmount();
    }
  });
});
