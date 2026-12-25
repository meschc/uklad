// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { SortTh, useDataTable } from "../data-table";

const rows = [
  { name: "Бета", qty: 2 },
  { name: "Альфа", qty: 10 },
  { name: "Гамма", qty: undefined as number | undefined },
];
const cols = [
  { id: "name", value: (r: (typeof rows)[number]) => r.name },
  { id: "qty", value: (r: (typeof rows)[number]) => r.qty },
];

function Demo() {
  const t = useDataTable(rows, cols);
  return (
    <table>
      <thead>
        <tr>
          <SortTh table={t.table} id="name">
            Имя
          </SortTh>
          <SortTh table={t.table} id="qty">
            Штук
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {t.rows.map((r) => (
          <tr key={r.name}>
            <td>{r.name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const shown = () => screen.getAllByRole("cell").map((c) => c.textContent);

describe("useDataTable", () => {
  it("нажатие на заголовок: по возрастанию, по убыванию, как было", () => {
    render(<Demo />);
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    click("Штук");
    expect(shown()).toEqual(["Бета", "Альфа", "Гамма"]);
    click("Штук");
    expect(shown()).toEqual(["Альфа", "Бета", "Гамма"]);
    click("Штук");
    expect(shown()).toEqual(["Бета", "Альфа", "Гамма"]);
    click("Имя");
    expect(shown()).toEqual(["Альфа", "Бета", "Гамма"]);
  });

  it("сортирует числа как числа, пустое — в конец", () => {
    const { result } = renderHook(() => useDataTable(rows, cols, [{ id: "qty", desc: false }]));
    expect(result.current.rows.map((r) => r.name)).toEqual(["Бета", "Альфа", "Гамма"]);
  });

  it("ищет по всем колонкам без учёта регистра", () => {
    const { result } = renderHook(() => useDataTable(rows, cols));
    act(() => result.current.setQuery("альф"));
    expect(result.current.rows.map((r) => r.name)).toEqual(["Альфа"]);
    act(() => result.current.setQuery("10"));
    expect(result.current.rows.map((r) => r.name)).toEqual(["Альфа"]);
  });
});
