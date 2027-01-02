// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEditor } from "@/lib/store";
import { parseAddress } from "@/lib/address";
import { allCells } from "@/lib/placement";
import { EMPTY_RECEIVING } from "@/lib/receiving";
import type { FulfillmentRequest } from "@/lib/types";
import { ReceivingScreen } from "../ReceivingScreen";

/**
 * Приёмка с подсказкой целиком: скан товара, скан тары, закрытие. Скан — клавиши
 * в документ, как у ТСД: поля ввода на экране нет.
 */
const s = () => useEditor.getState();
const STAFF = s().warehouse.staff![0].id;
const [P] = s().products.filter((p) => !p.marked && p.barcode);
const scan = (code: string) => {
  for (const key of [...code, "Enter"]) fireEvent.keyDown(document.body, { key });
};
const request = (id: string, over: Partial<FulfillmentRequest> = {}): FulfillmentRequest => ({
  id,
  productId: P.id,
  qty: 1,
  status: "new",
  source: "ozon",
  externalId: id,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
let totes: string[];

const open = async (requests: FulfillmentRequest[]) => {
  useEditor.setState({ requests });
  render(<ReceivingScreen staffId={STAFF} />);
  await userEvent.click(screen.getByRole("button", { name: /Поставка дня/ }));
};
const accept = async (tote: string) => {
  scan(P.barcode);
  await screen.findByRole("button", { name: "Отменить товар" });
  scan(tote);
  await screen.findByText(/^Лежит в таре/);
};
const boxOf = (code: string) => s().boxes.find((b) => b.barcode === code)!;

beforeEach(() => {
  useEditor.setState({
    expectedShipments: [],
    boxes: [],
    pallets: [],
    receivingEvents: [],
    disputes: [],
    placements: {},
    receiving: { ...EMPTY_RECEIVING, staffId: STAFF },
    products: s().products.map((p) =>
      p.id === P.id ? { ...p, widthCm: 10, heightCm: 10, depthCm: 10, weightKg: 1 } : p,
    ),
  });
  totes = [s().createBox(), s().createBox(), s().createBox()].map((b) => b.barcode);
  s().createExpectedShipment("manual", [{ productId: P.id, expectedQty: 3 }], "Поставка дня");
});

describe("приёмка с подсказкой", () => {
  test("заказ — на упаковку, заказов больше нет — на хранение; не та тара не принимается", async () => {
    await open([request("r1")]);
    scan(P.barcode);
    expect(await screen.findByText("Мелкий товар")).toBeInTheDocument();
    expect(screen.getByText(/Возьмите пустую тару/)).toBeInTheDocument();
    scan(totes[0]);
    await screen.findByText("Лежит в таре «Мелкий товар»");
    expect(s().requests[0]).toMatchObject({ status: "done", toteId: boxOf(totes[0]).id });

    scan(P.barcode);
    expect(await screen.findByText("На хранение")).toBeInTheDocument();
    scan(totes[0]);
    expect(await screen.findByText(/Это тара «Мелкий товар»/)).toBeInTheDocument();
    expect(s().receivingEvents).toHaveLength(1);
    scan(totes[1]);
    await screen.findByText("Лежит в таре «На хранение»");
    expect(boxOf(totes[1]).lines).toEqual([{ productId: P.id, qty: 1 }]);
  });

  test("«Отменить товар» до скана тары ничего не записывает", async () => {
    await open([]);
    scan(P.barcode);
    await userEvent.click(await screen.findByRole("button", { name: "Отменить товар" }));
    expect(screen.getByText("Отсканируйте товар")).toBeInTheDocument();
    expect(s().receivingEvents).toHaveLength(0);
  });

  test("закрытая тара на упаковку отпускается, хранение едет в ячейку", async () => {
    await open([request("r1")]);
    await accept(totes[0]);
    await accept(totes[1]);
    await userEvent.click(screen.getByRole("button", { name: "Закрыть тару" }));
    await userEvent.click(screen.getByRole("button", { name: /Мелкий товар/ }));
    expect(screen.getByText(/Отдайте её на упаковку/)).toBeInTheDocument();

    // Сдать поставку, пока тара стоит без места, нельзя.
    await userEvent.click(screen.getByRole("button", { name: "Другие действия" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Завершить/ }));
    expect(screen.getByText("Сначала закройте все тары")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /На\sхранение/ }));
    const cell = allCells(s().warehouse).find((c) => c.pickable)!;
    const field = screen.getByRole("textbox");
    await userEvent.type(field, `${cell.address}{Enter}`);
    await waitFor(() =>
      expect(boxOf(totes[1]).address).toEqual(parseAddress(s().warehouse, cell.address)),
    );
    expect(s().receiving.totes).toEqual([]);
  });

  test("брак из меню едет на хранение и к старшему, заказ его не получает", async () => {
    await open([request("r1")]);
    scan(P.barcode);
    await screen.findByText("Мелкий товар");
    await userEvent.click(screen.getByRole("button", { name: "Другие действия" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Это брак" }));
    expect(screen.getByText("На хранение")).toBeInTheDocument();
    scan(totes[0]);
    await screen.findByText("Лежит в таре «На хранение»");
    expect(s().disputes?.map((d) => d.kind)).toEqual(["not_packable"]);
    expect(s().requests[0].status).toBe("new");
  });

  test("последнюю штуку на хранении можно отменить из меню", async () => {
    await open([]);
    await accept(totes[0]);
    await userEvent.click(screen.getByRole("button", { name: "Другие действия" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Отменить последний скан" }));
    expect(await screen.findByText(/Достаньте товар из тары/)).toBeInTheDocument();
    expect(boxOf(totes[0]).lines).toEqual([]);
  });

  test("«Принять количеством» ведёт в прежний порядок шагов", async () => {
    await open([]);
    await userEvent.click(screen.getByRole("button", { name: "Другие действия" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Принять количеством" }));
    expect(screen.getByText("Отсканируйте тару")).toBeInTheDocument();
  });
});
