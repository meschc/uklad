import { describe, expect, it } from "vitest";
import { contactKind, maskContact, domainHints, nameError } from "../contact";

describe("contactKind", () => {
  it.each([
    ["+7 900 123-45-67", "phone"],
    ["89001234567", "phone"],
    ["9001234567", "phone"],
    ["8 (900) 123-45-67", "phone"],
    ["name@mail.ru", "email"],
    ["i.ivanov@sklad.example.com", "email"],
  ])("%s — %s", (v, kind) => {
    expect(contactKind(v)).toBe(kind);
  });

  it.each([
    "799423щшоуаыфа",
    "12345",
    "+1 202 555 0100",
    "name@mail",
    "+7 000 123-45-67",
    "a@gmail.com32йц",
    "@mail.ru",
    "имя",
    "",
  ])("«%s» не принимается", (v) => {
    expect(contactKind(v)).toBeNull();
  });
});

describe("maskContact", () => {
  it("приводит телефон к одному виду по ходу ввода", () => {
    expect(maskContact("8900123")).toBe("+7 900 123");
    expect(maskContact("89001234567")).toBe("+7 900 123-45-67");
    expect(maskContact("900")).toBe("+7 900");
  });

  it("двенадцатая цифра номера не вводится", () => {
    expect(maskContact("+7 900 123-45-678")).toBe("+7 900 123-45-67");
  });

  it("почту и текст не трогает", () => {
    expect(maskContact("name@mail.ru")).toBe("name@mail.ru");
    expect(maskContact("799423щшо")).toBe("799423щшо");
  });

  it("стирать маску можно: пустое остаётся пустым", () => {
    expect(maskContact("")).toBe("");
    expect(maskContact("+")).toBe("+");
  });
});

describe("nameError", () => {
  it.each(["Анна", "Анна-Мария", "О'Нил", "Li Wei"])("«%s» годится", (v) => {
    expect(nameError(v)).toBeNull();
  });
  it.each([
    ["  ", /Напишите имя/],
    ["12345", /цифр/],
    ["@@@", /буквами/],
    ["я", /буквами/],
  ])("«%s» — ошибка", (v, text) => {
    expect(nameError(v)?.ru).toMatch(text);
  });
});

describe("domainHints", () => {
  it("после «@» предлагает службы, начинающиеся с набранного", () => {
    expect(domainHints("ivan@")).toEqual(["yandex.ru", "mail.ru", "gmail.com", "icloud.com"]);
    expect(domainHints("ivan@g")).toEqual(["gmail.com"]);
  });
  it("молчит без «@», с двумя «@» и когда домен набран целиком", () => {
    expect(domainHints("ivan")).toEqual([]);
    expect(domainHints("@mail")).toEqual([]);
    expect(domainHints("a@b@c")).toEqual([]);
    expect(domainHints("ivan@mail.ru")).toEqual([]);
  });
});
