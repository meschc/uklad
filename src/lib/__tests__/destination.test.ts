import { describe, expect, it } from "vitest";
import { groupRequestsByTarget } from "../fulfillment";
import { pickToteProblem } from "../packing";
import type { Box, FulfillmentRequest, Product } from "../types";

/**
 * Одно направление от сборки до машины (прогон FBS 29.11): заказ Ozon без
 * своего направления был «Без назначения» на отгрузке, хотя сортировка уже
 * раскладывала его в «Ozon · 30.11».
 */
const day = Date.UTC(2026, 10, 29, 21, 30); // 30.11 00:30 по Москве
const req = (id: string, over: Partial<FulfillmentRequest>) =>
  ({ id, productId: "p1", qty: 1, status: "new", ...over }) as unknown as FulfillmentRequest;

describe("направление заказа площадки", () => {
  it("отгрузка группирует по площадке и дню, а не «Без назначения»", () => {
    const groups = groupRequestsByTarget([
      req("a", { source: "ozon", truckDate: day }),
      req("b", { source: "ozon", truckDate: day, note: "звонить" }),
      req("c", { source: "wildberries", truckDate: day }),
      req("d", {}),
    ]);
    expect(groups.map((g) => [g.target, g.items.map((r) => r.id)])).toEqual([
      ["Ozon · 30.11", ["a", "b"]],
      ["Wildberries · 30.11", ["c"]],
      [null, ["d"]],
    ]);
  });

  it("заказ WB не собирается в тару, где уже собирают заказ Ozon", () => {
    const tote = { id: "t1", lines: [{ productId: "p1", qty: 1 }] } as unknown as Box;
    const products = [{ id: "p1", partnerId: "ptr" }] as unknown as Product[];
    const ozon = req("a", { source: "ozon", truckDate: day, toteId: "t1", status: "in_progress" });
    const wb = req("c", { source: "wildberries", truckDate: day });
    expect(pickToteProblem({ tote, request: wb, requests: [ozon, wb], products })).toBe(
      "tote_other_target",
    );
    const ozon2 = req("b", { source: "ozon", truckDate: day });
    expect(pickToteProblem({ tote, request: ozon2, requests: [ozon, ozon2], products })).toBe(null);
  });
});
