// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import type { StaffOutput } from "@/lib/staffReport";
import { PayPanel } from "../PayPanel";

/**
 * Поправка часов (Кирилл 06.12): себе часы и деньги не добавляют — форма
 * заранее говорит об этом, а не ждёт отказа сервера (`selfPay`).
 */
const row = (staffId: string) =>
  ({
    staffId,
    name: "Олег",
    role: "Старший смены",
    paidMs: 0,
    addedMs: 0,
    earned: null,
    nightMs: 0,
    holidayMs: 0,
    nightPay: null,
    holidayPay: null,
    bonus: 0,
    allowance: 0,
    deduction: 0,
    toPay: null,
  }) as unknown as StaffOutput;

function setup() {
  useEditor.setState((s) => ({
    warehouse: {
      ...s.warehouse,
      staff: [
        { id: "oleg", name: "Олег", role: "Старший смены", email: "oleg@sklad.ru" },
        { id: "ivan", name: "Иван", role: "Кладовщик" },
      ] as never,
    },
    session: { ...s.session, user: { ...s.session.user, email: "oleg@sklad.ru" } } as never,
    payAdjustments: [],
  }));
}

describe("панель оплаты: свою оплату не правят", () => {
  test("своя строка — без формы, с объяснением", () => {
    setup();
    render(<PayPanel row={row("oleg")} from={0} to={Date.now()} canEdit onClose={() => {}} />);
    expect(screen.getByText(/себе часы и деньги не добавляют/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Добавить" })).toBeNull();
  });

  test("руководитель без карточки — чужую оплату тоже не правит", () => {
    setup();
    render(
      <PayPanel row={row("ivan")} from={0} to={Date.now()} canEdit cardless onClose={() => {}} />,
    );
    expect(screen.getByText(/Попросите владельца вписать вашу почту/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Добавить" })).toBeNull();
  });

  test("чужая строка — форма с видом «Часы»", () => {
    setup();
    render(<PayPanel row={row("ivan")} from={0} to={Date.now()} canEdit onClose={() => {}} />);
    expect(screen.getByRole("button", { name: "Добавить" })).toBeTruthy();
    expect(screen.getByText("Часы")).toBeTruthy();
  });
});
