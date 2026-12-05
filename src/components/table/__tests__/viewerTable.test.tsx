// @vitest-environment jsdom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { selectMayWrite, useEditor } from "@/lib/store";
import { makeProduct } from "@/lib/__tests__/fixtures";
import { TableToolbar } from "../TableToolbar";
import { ProductDialog } from "../ProductDialog";

/**
 * Прогон FBS 04.12, п. 5: роль с чтением номенклатуры видела «Импорт» и
 * «Добавить товар», а отказ приходил только после заполненной формы, и
 * введённое пропадало. Правило одно — `selectMayWrite`: то же, по которому
 * `readOnlyGuard` не пускает правку в стор.
 */
const session = useEditor.getState().session;
afterEach(() => {
  cleanup();
  useEditor.setState({ session });
});

const view = (writable?: string[]) =>
  useEditor.setState({ session: { ...session, readOnly: true, writable } });

describe("номенклатура в режиме просмотра", () => {
  test("право на поле: без режима просмотра — всё, в просмотре — только writable", () => {
    expect(selectMayWrite("products")(useEditor.getState())).toBe(true);
    view();
    expect(selectMayWrite("products")(useEditor.getState())).toBe(false);
    view(["products"]);
    expect(selectMayWrite("products")(useEditor.getState())).toBe(true);
    expect(selectMayWrite("placements")(useEditor.getState())).toBe(false);
  });

  test("без права тулбар не показывает импорт, поля и новый товар", () => {
    const noop = () => {};
    const props = {
      filter: { query: "", category: "all", partnerId: "all", place: "all" as const },
      onFilter: noop,
      categories: [],
      partners: [],
      counts: { shown: 0, total: 0, placed: 0 },
      readOnly: false,
      onAdd: noop,
      onImport: noop,
      onFields: noop,
    };
    const { rerender } = render(<TableToolbar {...props} canEdit />);
    expect(screen.getAllByText("Импорт").length).toBeGreaterThan(0);

    rerender(<TableToolbar {...props} canEdit={false} />);
    expect(screen.queryByText("Импорт")).toBeNull();
    expect(screen.queryByTitle("Добавить товар")).toBeNull();
  });

  test("карточка товара без права — поля закрыты, сохранять и удалять нечем", () => {
    view();
    const product = makeProduct({ name: "Кружка" });
    useEditor.setState({ products: [product] });

    render(<ProductDialog product={product} onClose={() => {}} />);

    expect(screen.getByText("Товар")).toBeTruthy();
    expect(screen.getByDisplayValue("Кружка").matches(":disabled")).toBe(true);
    expect(screen.queryByText("Сохранить")).toBeNull();
    expect(screen.queryByText("Удалить")).toBeNull();
    expect(screen.getByText("Закрыть")).toBeTruthy();
  });
});
