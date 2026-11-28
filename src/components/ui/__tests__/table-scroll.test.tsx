// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TableScroll } from "../table-scroll";

describe("TableScroll", () => {
  it("рисует таблицу без рамки и с прокруткой по горизонтали", () => {
    const { container } = render(
      <TableScroll>
        <table>
          <tbody>
            <tr>
              <td>ячейка</td>
            </tr>
          </tbody>
        </table>
      </TableScroll>,
    );
    const scroller = screen.getByTestId("table-scroll");
    expect(scroller.className).toContain("overflow-x-auto");
    expect(container.firstElementChild?.className).not.toContain("border");
    // Край растворяется, только если есть куда прокручивать: в jsdom ширин нет.
    expect(scroller.dataset.fadeLeft).toBeUndefined();
    expect(scroller.dataset.fadeRight).toBeUndefined();
    expect(scroller.style.maskImage).toBe("");
  });
});
