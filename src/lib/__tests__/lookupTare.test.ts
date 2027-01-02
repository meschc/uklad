import { describe, expect, it } from "vitest";
import type { Box, Pallet, Product, Warehouse } from "../types";
import { lookup } from "../lookup";

const product = (id: string, sku: string) =>
  ({ id, sku, barcode: "", name: id, category: "other" }) as Product;
const data = {
  warehouse: { id: "w", name: "w", floors: [] } as unknown as Warehouse,
  products: [product("shirt", "T-1234"), product("mug", "T-77")],
  boxes: [{ id: "b", barcode: "T-1234", createdAt: 1, lines: [] }] as Box[],
  pallets: [{ id: "p", barcode: "P-5", createdAt: 1, boxIds: [] }] as Pallet[],
  placements: {},
  format: () => null,
};

// Номер тары короткий (01.01.2027), и у продавца бывает такой же артикул.
describe("«Что это?»: номер тары и артикул продавца", () => {
  it("совпали — тара, а рядом товар", () => {
    const res = lookup("t-1234", data);
    expect(res).toMatchObject({ kind: "box", box: { id: "b" } });
    expect(res.kind === "box" && res.sameCode?.product.id).toBe("shirt");
  });

  it("такой тары нет — находится товар", () => {
    expect(lookup("T-77", data)).toMatchObject({ kind: "product", product: { id: "mug" } });
  });

  it("паллета без совпадений, неизвестный номер — «не найден»", () => {
    expect(lookup("П-5", data)).toMatchObject({ kind: "pallet", sameCode: null });
    expect(lookup("P-6", data)).toEqual({ kind: "none", code: "P-6" });
  });
});
