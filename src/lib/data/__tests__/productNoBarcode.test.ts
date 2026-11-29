import { describe, expect, it } from "vitest";
import { sanitizeDomains } from "../sanitize";
import { matchesQuery } from "../../productSearch";
import type { Product } from "../../types";

/**
 * Сервер снимок кабинета по полям не разбирает и товар без штрихкода
 * принимает (старый архив, сторонний клиент API). Экраны на таком товаре
 * падали: `barcode.toLowerCase()` у undefined. Граница стора дописывает поля.
 */
describe("товар без штрихкода и категории", () => {
  const raw = { id: "p1", name: "Мыло", sku: "R-1", warehouseId: "w1" };

  it("доходит до стора с пустым кодом и категорией, а не теряется", () => {
    const out = sanitizeDomains({ products: [raw] });
    expect(out.products).toEqual([{ ...raw, barcode: "", category: "" }]);
  });

  it("то же для спящего склада", () => {
    const out = sanitizeDomains({ warehouseData: { w2: { products: [raw] } } }) as {
      warehouseData: Record<string, { products: Product[] }>;
    };
    expect(out.warehouseData.w2.products[0].barcode).toBe("");
  });

  it("поиск по товарам не падает", () => {
    const products = sanitizeDomains({ products: [raw] }).products as Product[];
    expect(() => products.filter((p) => matchesQuery(p, "мыл"))).not.toThrow();
  });

  it("битые коды отбрасываются, целый товар не трогается", () => {
    const whole = { ...raw, barcode: "46", category: "Одежда" };
    const out = sanitizeDomains({ products: [whole, { ...raw, id: "p2", codes: [1, "WB-1"] }] });
    const [a, b] = out.products as Product[];
    expect(a).toBe(whole);
    expect(b.codes).toEqual(["WB-1"]);
  });
});
