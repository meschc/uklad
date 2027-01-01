import { describe, expect, it } from "vitest";
import { splitCode, splitCodes } from "../codeTail";

describe("splitCode", () => {
  it("EAN и номер — последние 4 знака", () => {
    expect(splitCode("4601234567890")).toEqual({ head: "460123456", tail: "7890", rest: "" });
    expect(splitCode("123")).toEqual({ head: "", tail: "123", rest: "" });
  });

  it("наш ярлык — хвост номера после последнего дефиса", () => {
    expect(splitCode("T-28")).toEqual({ head: "T-", tail: "28", rest: "" });
    expect(splitCode("T-12345")).toEqual({ head: "T-1", tail: "2345", rest: "" });
    expect(splitCode("UK-OUT-7KQ2ZD")).toEqual({ head: "UK-OUT-7K", tail: "Q2ZD", rest: "" });
  });

  it("DataMatrix — хвост серийного номера, криптохвост не выделен", () => {
    expect(splitCode("010460123456789021XYZ9876 93ab")).toEqual({
      head: "010460123456789021XYZ",
      tail: "9876",
      rest: " 93ab",
    });
  });
});

describe("splitCodes", () => {
  it("выделяет коды в сообщении и не трогает слова и артикулы", () => {
    expect(splitCodes("Тара T-28 закреплена, TS-001-BLK × 2")).toEqual([
      "Тара ",
      { code: "T-28" },
      " закреплена, TS-001-BLK × 2",
    ]);
    expect(splitCodes("Посылка 87654321-0001-1 на месте")).toEqual([
      "Посылка ",
      { code: "87654321-0001-1" },
      " на месте",
    ]);
    expect(splitCodes("Готово: 3 из 5")).toEqual(["Готово: 3 из 5"]);
  });
});
