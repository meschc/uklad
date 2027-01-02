import { expect, test } from "vitest";
import { deskCommandCode, parseDeskCommand } from "../deskCommands";

test("код команды читается обратно, в любом регистре", () => {
  for (const c of ["undo", "print", "defect", "yes", "no", "done"] as const) {
    expect(parseDeskCommand(deskCommandCode(c))).toBe(c);
    expect(parseDeskCommand(` ${deskCommandCode(c).toLowerCase()} `)).toBe(c);
  }
});

test("товар и этикетка — не команда, незнакомая команда в товары не идёт", () => {
  expect(parseDeskCommand("4601234567893")).toBeNull();
  expect(parseDeskCommand("UK-OUT-000001")).toBeNull();
  expect(parseDeskCommand("UK-CMD-FIRE")).toBe("unknown");
});
