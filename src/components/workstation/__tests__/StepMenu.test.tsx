// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { StepMenu } from "../StepMenu";
import { StepBarSlot, StepMenuSlot } from "../stepMenuSlot";

it("меню шага стоит в верхней полосе, а не в окне, и пункт срабатывает", async () => {
  const onSelect = vi.fn();
  function Desk() {
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    return (
      <StepMenuSlot.Provider value={slot}>
        <header ref={setSlot} />
        <main>
          <StepMenu items={[{ key: "a", label: "Это брак", icon: null, onSelect }]} />
        </main>
      </StepMenuSlot.Provider>
    );
  }
  render(<Desk />);
  const button = screen.getByRole("button", { name: "Другие действия" });
  expect(button.closest("header")).not.toBeNull();
  expect(button.closest("main")).toBeNull();
  await userEvent.click(button);
  await userEvent.click(screen.getByRole("menuitem", { name: "Это брак" }));
  expect(onSelect).toHaveBeenCalledOnce();
});

it("на компьютере действия открыты внизу, недоступное серое и не в меню", async () => {
  const onSelect = vi.fn();
  function Desk() {
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    return (
      <StepBarSlot.Provider value={slot}>
        <StepMenu
          items={[
            { key: "a", label: "Последний товар", icon: null, onSelect },
            { key: "b", label: "Закрыть тару", icon: null, onSelect, disabled: true },
          ]}
        />
        <footer ref={setSlot} />
      </StepBarSlot.Provider>
    );
  }
  render(<Desk />);
  const last = screen.getByRole("button", { name: "Последний товар" });
  expect(last.closest("footer")).not.toBeNull();
  await userEvent.click(last);
  expect(onSelect).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Закрыть тару" }).hasAttribute("disabled")).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Другие действия" }));
  expect(screen.queryByRole("menuitem", { name: "Закрыть тару" })).toBeNull();
});
