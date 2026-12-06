import { describe, expect, it } from "vitest";
import { checkMarkScan, GS, parseMarkingCode, type MarkingCode } from "../markingCode";
import { freeInBox } from "../disputes";
import { planRecvUndo } from "../recvUndo";
import { makeBox } from "./fixtures";
import { makeFlowStore } from "../store/__tests__/harness";

/**
 * Честный знак на приёмке (Кирилл 05.12): стол не берёт код, который
 * площадка не примет, — чужой GTIN, без криптохвоста, повтор. Штука без кода —
 * спорным «Нет кода ЧЗ» и в карантин, а не в сборку.
 */

const EAN = "4601234567893";
const mark = (serial: string, ean = EAN) =>
  `010${ean}21${serial}${GS}91EE07${GS}92${"A".repeat(44)}`;
const product = { barcode: EAN };

describe("скан кода ЧЗ на приёмке", () => {
  it("код этого товара с криптохвостом принят", () => {
    const r = checkMarkScan(product, mark("ABCDEFGHIJKL1"), []);
    expect(r.ok && r.code.cis).toBe(`010${EAN}21ABCDEFGHIJKL1`);
  });

  it("GTIN из «других кодов» карточки тоже свой", () => {
    const r = checkMarkScan(
      { barcode: "UK-P-1", codes: ["4607654321015"] },
      mark("X1", "4607654321015"),
      [],
    );
    expect(r.ok).toBe(true);
  });

  it("чужой, нечитаемый, без хвоста, повтор, карточка без EAN — отказ с причиной", () => {
    const first = parseMarkingCode(mark("ABCDEFGHIJKL1")) as MarkingCode;
    const problem = (raw: string, p: { barcode: string } = product, seen: MarkingCode[] = []) => {
      const r = checkMarkScan(p, raw, seen);
      return r.ok ? null : r.problem;
    };
    expect(problem(mark("X1", "4607654321015"))).toBe("foreign");
    expect(problem("UK-BOX-1")).toBe("bad");
    expect(problem(`010${EAN}21ABCDEFGHIJKL1${GS}91EE07`)).toBe("noCrypto");
    expect(problem(mark("ABCDEFGHIJKL1"), product, [first])).toBe("dup");
    expect(problem(mark("ABCDEFGHIJKL1"), { barcode: "" })).toBe("noEan");
  });
});

describe("приёмка штук без кода", () => {
  it("спорное «Нет кода ЧЗ» на число штук без кода, они в карантине", () => {
    const store = makeFlowStore({ boxes: [makeBox({ id: "b1", lines: [] })], disputes: [] });
    const id = store.getState().receiveProduct({
      productId: "p1",
      qty: 3,
      boxId: "b1",
      staffId: "s1",
      marks: [mark("A1"), mark("A2")],
      unmarked: 1,
    });
    const s = store.getState();
    expect(s.boxes[0].lines).toEqual([{ productId: "p1", qty: 3 }]);
    expect(s.disputes.map((d) => [d.id, d.kind, d.qty])).toEqual([[`nom-${id}`, "no_mark", 1]]);
    expect(freeInBox(s.disputes, s.boxes[0], "p1")).toBe(2);
    // Коды в сторе не хранятся: только серверу.
    expect(JSON.stringify(s.receivingEvents)).not.toContain("A1");
    // Отмена скана со штукой без кода, по которой старший не решил, — к старшему.
    expect(planRecvUndo(s, id, "s1").ok).toBe(false);
  });
});
