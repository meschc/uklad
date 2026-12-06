import { describe, expect, it } from "vitest";
import { whereElse } from "../disputeElsewhere";
import type { Box } from "../types";

const box = (id: string, lines: Box["lines"], sealed = false): Box => ({
  id,
  barcode: `UK-BOX-${id}`,
  createdAt: 0,
  lines,
  sealed,
});

describe("whereElse", () => {
  const boxes = [
    box("1", [{ productId: "p", qty: 2 }]),
    box("2", [{ productId: "p", qty: 5 }]),
    box("3", [{ productId: "q", qty: 9 }]),
    box("4", [{ productId: "p", qty: 7 }], true),
  ];
  it("находит другие тары с товаром, большие первыми", () => {
    expect(whereElse(boxes, "p", "1")).toEqual([{ code: "UK-BOX-2", qty: 5 }]);
    expect(whereElse(boxes, "p")).toEqual([
      { code: "UK-BOX-2", qty: 5 },
      { code: "UK-BOX-1", qty: 2 },
    ]);
  });
  it("не считает вскрытое и чужой товар; без товара пусто", () => {
    expect(whereElse(boxes, "q", "3")).toEqual([]);
    expect(whereElse(boxes, undefined)).toEqual([]);
  });
});
