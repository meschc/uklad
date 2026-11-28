// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { Segmented } from "../segmented";

/**
 * «Свой период» в отчёте: значение не из списка. Плашка мерила саму себя
 * (children[0]) и висела под первым сегментом, сдвигая его текст (Кирилл
 * 28.11: «надпись 7 дней смещается»).
 */
describe("Segmented без выбранного значения", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockReturnValue(0);
  });
  afterEach(() => vi.restoreAllMocks());

  it("плашка скрыта и не меряет себя", () => {
    const { container } = render(
      <Segmented
        value={"" as "7" | "30"}
        onChange={() => {}}
        options={[
          { value: "7", label: "7 дней" },
          { value: "30", label: "30 дней" },
        ]}
      />,
    );
    const thumb = container.querySelector("span[aria-hidden]") as HTMLElement;
    expect(thumb.className).toContain("opacity-0");
    expect(thumb.style.width).toBe("");
  });

  it("с выбранным значением плашка встаёт под сегмент", () => {
    const { container } = render(
      <Segmented
        value="30"
        onChange={() => {}}
        options={[
          { value: "7", label: "7 дней" },
          { value: "30", label: "30 дней" },
        ]}
      />,
    );
    const thumb = container.querySelector("span[aria-hidden]") as HTMLElement;
    expect(thumb.style.width).toBe("60px");
  });
});
