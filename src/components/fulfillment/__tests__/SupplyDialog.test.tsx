// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { productsOfWarehouse } from "@/lib/warehouseProducts";
import { useEditor } from "@/lib/store";
import { SupplyDialog } from "../SupplyDialog";

const sheet = vi.hoisted(() => ({ rows: [] as string[][], broken: false }));
vi.mock("@/lib/sheets", () => ({
  downloadSheet: vi.fn(),
  readSheetMatrix: vi.fn(async () => {
    if (sheet.broken) throw new Error("не книга");
    return sheet.rows;
  }),
}));

/** Продавец грузит накладную в «Везу товар» (Кирилл 01.01.2027). */
describe("список поставки файлом", () => {
  const s = useEditor.getState();
  const [a, b] = productsOfWarehouse(s.products, s.warehouse);
  const file = () => new File(["x"], "nakladnaya.xlsx");
  const upload = (user: ReturnType<typeof userEvent.setup>) =>
    user.upload(screen.getByLabelText("Загрузить список"), file());

  beforeEach(() => {
    sheet.broken = false;
    useEditor.setState({ expectedShipments: [] });
  });

  test("шапка накладной пропущена, повторы сложены, ненайденное названо", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    sheet.rows = [
      ["Товарная накладная № 7"],
      ["Поставщик", "Завод"],
      ["№", "Артикул", "Наименование", "Количество"],
      ["1", a.sku, a.name, "24"],
      ["2", a.sku, a.name, "6"],
      ["3", b.barcode, b.name, "5"],
      ["4", "НЕТ-1", "Чужое", "3"],
      ["", "", "Итого", "38"],
    ];
    render(<SupplyDialog onClose={onClose} />);
    await upload(user);
    expect(await screen.findByText(/Товаров из файла: 2/)).toBeInTheDocument();
    expect(screen.getByText(/Не добавили строк: 1\..*НЕТ-1/)).toBeInTheDocument();

    // Второй раз тот же файл ничего не удваивает.
    await upload(user);
    await user.click(screen.getByRole("button", { name: "Отправить складу" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(useEditor.getState().expectedShipments[0].lines).toEqual([
      expect.objectContaining({ productId: a.id, expectedQty: 30 }),
      expect.objectContaining({ productId: b.id, expectedQty: 5 }),
    ]);
  });

  test("набранное руками файл не стирает; битый файл говорит, что делать", async () => {
    const user = userEvent.setup();
    sheet.rows = [
      ["Артикул", "Количество"],
      [b.sku, "5"],
    ];
    render(<SupplyDialog onClose={vi.fn()} />);
    await user.type(screen.getAllByRole("textbox")[1], "2");
    await upload(user);
    await screen.findByText(/Товаров из файла: 1/);
    expect(screen.getByDisplayValue("12")).toBeInTheDocument();
    expect(screen.getByDisplayValue("5")).toBeInTheDocument();

    sheet.broken = true;
    await upload(user);
    expect(await screen.findByText(/Файл не открылся/)).toBeInTheDocument();
  });

  test("больше 200 товаров одной поставкой не уходит", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 201 }, (_, i) => ({ ...a, id: `m${i}`, sku: `М-${i}` }));
    const before = useEditor.getState().products;
    useEditor.setState({ products: many });
    sheet.rows = [["Артикул", "Количество"], ...many.map((p) => [p.sku, "1"])];
    render(<SupplyDialog onClose={vi.fn()} />);
    await upload(user);
    expect(await screen.findByText(/до 200 товаров/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Отправить складу" })).toBeDisabled();
    useEditor.setState({ products: before });
  });
});
