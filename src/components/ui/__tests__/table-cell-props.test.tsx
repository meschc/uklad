// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Table, TableHeader, Td, Th, Tr } from "../table";

/**
 * Ячейка говорит, что в ней, — вид решает таблица (Кирилл 28.11: «почему у
 * нас для таблицы разные классы»). Своих классов экран не пишет.
 */
describe("настройки ячейки таблицы", () => {
  function renderRow() {
    const onToggle = vi.fn();
    render(
      <Table>
        <TableHeader>
          <Th sort={{ dir: "asc", onToggle }}>Артикул</Th>
          <Th num>Остаток</Th>
        </TableHeader>
        <tbody>
          <Tr onOpen={() => {}} dim>
            <Td mono muted>
              УК-1
            </Td>
            <Td num>12</Td>
            <Td num align="left">
              28.11.2026
            </Td>
          </Tr>
        </tbody>
      </Table>,
    );
    return onToggle;
  }

  it("число — по правому краю, цифры одной ширины, в одну строку; дата — слева", () => {
    renderRow();
    const n = screen.getByText("12");
    expect(n.className).toContain("text-right");
    expect(n.className).toContain("tabular-nums");
    expect(n.className).toContain("whitespace-nowrap");
    expect(screen.getByText("28.11.2026").className).toContain("text-left");
    expect(screen.getByText("Остаток").className).toContain("text-right");
  });

  it("код — моноширинным и серым, неактивная строка приглушена, открываемая помечена", () => {
    renderRow();
    const code = screen.getByText("УК-1");
    expect(code.className).toContain("font-mono");
    expect(code.className).toContain("text-muted-foreground");
    const row = code.closest("tr")!;
    expect(row.className).toContain("opacity-50");
    expect(row.hasAttribute("data-open")).toBe(true);
  });

  it("сортируемый заголовок — кнопка со стрелкой и aria-sort", () => {
    const onToggle = renderRow();
    const th = screen.getByText("Артикул").closest("th")!;
    expect(th.getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getByRole("button", { name: "Артикул" }));
    expect(onToggle).toHaveBeenCalledOnce();
  });
});
