// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEditor } from "@/lib/store";
import { addressKey, formatAddress } from "@/lib/address";
import { allCells, buildOccupancy } from "@/lib/placement";
import { EMPTY_RECEIVING } from "@/lib/receiving";
import { LookupScreen } from "../LookupScreen";
import { ReceivingScreen } from "../ReceivingScreen";
import { ScanField } from "../ScanField";

/** Перестановка тары: скан тары, скан новой ячейки, поставка не нужна. */
describe("переставить тару", () => {
  beforeEach(() => useEditor.setState({ receiving: EMPTY_RECEIVING, requests: [], disputes: [] }));

  test("тара уезжает в новую ячейку, экран ждёт следующую", async () => {
    const user = userEvent.setup();
    const s = useEditor.getState();
    const taken = buildOccupancy(s.placements, s.boxes);
    const [from, to] = allCells(s.warehouse)
      .map((c) => c.addr)
      .filter((a) => !taken[addressKey(a)]);
    const box = s.createBox();
    s.placeBox(box.id, from);
    render(<ReceivingScreen />);

    await user.click(screen.getByRole("button", { name: "Переставить тару" }));
    await user.type(screen.getByRole("textbox"), "UK-BOX-нет{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Такой тары нет");
    await user.type(screen.getByRole("textbox"), `${box.barcode}{Enter}`);
    await user.type(screen.getByRole("textbox"), `${formatAddress(s.warehouse, to)}{Enter}`);

    expect(await screen.findByText("Отсканируйте тару")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("переставлена");
    expect(useEditor.getState().boxes.find((b) => b.id === box.id)?.address).toEqual(to);
  });
});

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
