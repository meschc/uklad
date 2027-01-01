// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEditor } from "@/lib/store";
import { addressKey, formatAddress } from "@/lib/address";
import { allCells, buildOccupancy } from "@/lib/placement";
import { LookupScreen } from "../LookupScreen";
import { ScanField } from "../ScanField";

describe("переставить тару из «Что это?»", () => {
  test("поле скана одно, карточка показывает новый адрес", async () => {
    const user = userEvent.setup();
    const s = useEditor.getState();
    const taken = buildOccupancy(s.placements, s.boxes);
    const [from, to] = allCells(s.warehouse)
      .map((c) => c.addr)
      .filter((a) => !taken[addressKey(a)]);
    const box = s.createBox();
    s.placeBox(box.id, from);
    render(<LookupScreen />);
    const scan = () => document.querySelector<HTMLInputElement>("#scan-input")!;

    await user.type(scan(), `${box.barcode}{Enter}`);
    await user.click(screen.getByRole("button", { name: "Переставить тару" }));
    expect(document.querySelectorAll("#scan-input")).toHaveLength(1);
    await user.type(scan(), `${formatAddress(s.warehouse, to)}{Enter}`);

    expect(await screen.findByText(/переставлена/)).toBeInTheDocument();
    expect(screen.getByText(formatAddress(s.warehouse, to)!)).toBeInTheDocument();
  });
});

describe("два поля скана на экране", () => {
  test("скан в одно не принимает и второе", async () => {
    const user = userEvent.setup();
    const [first, second] = [vi.fn(), vi.fn()];
    render(
      <>
        <ScanField label="Поиск" onSubmit={first} />
        <ScanField label="Ячейка" onSubmit={second} />
      </>,
    );
    await user.type(screen.getAllByRole("textbox")[1], "UK-BOX-7{Enter}");
    expect(second).toHaveBeenCalledWith("UK-BOX-7");
    expect(first).not.toHaveBeenCalled();
  });
});
