// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { takeTyped } from "@/lib/typedCodes";
import { ScanField } from "../ScanField";

/** Набрать код с паузой `gap` между нажатиями и нажать Enter. */
function enter(code: string, gap: number) {
  const input = screen.getByLabelText("Скан");
  [...code].forEach((key, i) => {
    const e = createEvent.keyDown(input, { key });
    Object.defineProperty(e, "timeStamp", { value: 1000 + i * gap });
    fireEvent(input, e);
    fireEvent.change(input, { target: { value: code.slice(0, i + 1) } });
  });
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("ScanField: набрано руками", () => {
  beforeEach(() => void takeTyped());

  test("медленный набор запоминается, скан — нет", () => {
    const onSubmit = vi.fn();
    render(<ScanField label="Скан" onSubmit={onSubmit} />);
    enter("T-12", 8);
    expect(takeTyped()).toEqual({});
    enter("T-13", 150);
    expect(takeTyped()).toEqual({ typed: ["T-13"] });
    expect(onSubmit.mock.calls).toEqual([["T-12"], ["T-13"]]);
  });

  test("вставка из буфера — руками", () => {
    render(<ScanField label="Скан" onSubmit={vi.fn()} />);
    const input = screen.getByLabelText("Скан");
    fireEvent.paste(input);
    fireEvent.change(input, { target: { value: "T-14" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(takeTyped()).toEqual({ typed: ["T-14"] });
  });

  test("поле бейджа набранное не помнит", () => {
    render(<ScanField label="Скан" noTrace onSubmit={vi.fn()} />);
    enter("UK-STF-1", 150);
    enter("T-15", 150);
    expect(takeTyped()).toEqual({});
  });
});
