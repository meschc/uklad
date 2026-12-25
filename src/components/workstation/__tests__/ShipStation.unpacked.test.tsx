// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import type { EditorState } from "@/lib/store/state";
import { ShipStation } from "../ShipStation";

vi.mock("@/lib/useNetwork", () => ({ useNetwork: () => "ok" }));

/**
 * Три заказа одного назначения, упакован один («Сломать Уклад», 24.12): раньше
 * «Завершить погрузку» отмечала уехавшими все три, а товар двух оставался в
 * таре сборки.
 */
const order = (id: string, extra: object) => ({
  id,
  productId: "p1",
  qty: 1,
  pickedQty: 1,
  status: "done",
  source: "ozon",
  externalId: `OZ-${id}`,
  vehicle: "А123ВС77",
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

test("неупакованные заказы остаются на складе, экран о них говорит", async () => {
  useEditor.setState({
    products: [{ id: "p1", name: "Кружка", sku: "A" }],
    boxes: [{ id: "t1", barcode: "UK-BOX-71", createdAt: 1, lines: [{ productId: "p1", qty: 2 }] }],
    requests: [
      order("r1", { packedAt: 5 }),
      order("r2", { toteId: "t1" }),
      order("r3", { toteId: "t1" }),
    ],
    outboundBoxes: [
      {
        id: "o1",
        code: "UK-OUT-AB12CD",
        lines: [{ productId: "p1", qty: 1 }],
        requestIds: ["r1"],
        createdAt: 1,
      },
    ],
  } as unknown as Partial<EditorState>);
  render(<ShipStation staffId="stf-ivan" />);
  const scan = async (code: string) => {
    const input = screen.getAllByRole("textbox")[0];
    fireEvent.change(input, { target: { value: code } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
  };

  await scan("UK-BOX-71");
  expect(screen.getByText(/неупакованные заказы/)).toBeTruthy();
  await scan("UK-OUT-AB12CD");
  expect(screen.getByText(/Не упаковано заказов: 2/)).toBeTruthy();
  expect(screen.queryByText(/Все короба этого назначения в машине/)).toBeNull();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /заказов останется: 2/ }));
  });
  expect(useEditor.getState().requests.map((r) => r.status)).toEqual(["shipped", "done", "done"]);
});
