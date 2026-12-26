import { describe, expect, it } from "vitest";
import { planOzonImport } from "../ozonImport";
import type { OzonCard } from "../connectors/ozonCatalog";
import type { Product } from "../types";

const prod = (p: Partial<Product> & { id: string; sku: string }): Product => ({
  barcode: "",
  name: p.sku,
  category: "",
  ...p,
});
const card = (offerId: string, extra: Partial<OzonCard> = {}): OzonCard => ({
  offerId,
  name: `Ozon ${offerId}`,
  barcodes: [`46${offerId}`],
  ...extra,
});

describe("импорт карточек Ozon", () => {
  it("новый товар заводится на продавца подключения со всеми полями", () => {
    const r = planOzonImport(
      [
        card("A1", {
          widthCm: 10,
          heightCm: 5,
          depthCm: 2,
          weightKg: 0.3,
          imageUrl: "https://ir.ozone.ru/a.jpg",
          barcodes: ["111", "222"],
        }),
      ],
      [],
      "p1",
    );
    expect(r.counts.create).toBe(1);
    expect(r.plan.create[0]).toMatchObject({
      sku: "A1",
      barcode: "111",
      codes: ["222"],
      partnerId: "p1",
      widthCm: 10,
      weightKg: 0.3,
      imageUrl: "https://ir.ozone.ru/a.jpg",
    });
    expect(r.plan.opening).toEqual([]);
  });

  it("товар из Excel с тем же артикулом не дублируется: дописываем только пустое", () => {
    const excel = prod({
      id: "x",
      sku: "a1",
      partnerId: "p1",
      name: "Своё название",
      widthCm: 30,
      heightCm: 20,
      depthCm: 10,
    });
    const r = planOzonImport(
      [card("A1", { widthCm: 1, heightCm: 1, depthCm: 1, weightKg: 0.5, barcodes: ["777"] })],
      [excel],
      "p1",
    );
    expect(r.counts).toMatchObject({ create: 0, fill: 1 });
    const patch = r.plan.update[0].patch;
    expect(patch).toEqual({ barcode: "777", weightKg: 0.5 });
    expect(r.rows[0].fills).toEqual(["barcode", "weight"]);
  });

  it("повторный импорт — без изменений, писать нечего", () => {
    const first = planOzonImport([card("A1", { weightKg: 1 })], [], "p1");
    const made = { ...first.plan.create[0], id: "n1" } as Product;
    const again = planOzonImport([card("A1", { weightKg: 1 })], [made], "p1");
    expect(again.counts).toMatchObject({ create: 0, fill: 0, same: 1 });
    expect(again.plan.update).toEqual([]);
    expect(again.plan.create).toEqual([]);
  });

  it("артикул у товара другого продавца — пропуск, чужой товар не трогаем", () => {
    const foreign = prod({ id: "f", sku: "A1", partnerId: "p2" });
    const r = planOzonImport([card("A1")], [foreign], "p1");
    expect(r.rows[0]).toMatchObject({ action: "conflict", note: "ozonImport.row.foreignSku" });
    expect(r.plan.update).toEqual([]);
    expect(r.plan.create).toEqual([]);
  });

  it("найден по штрихкоду с другим артикулом — дописываем и предупреждаем", () => {
    const own = prod({ id: "o", sku: "LOCAL-1", partnerId: "p1", barcode: "4601" });
    const r = planOzonImport(
      [card("A1", { barcodes: ["4601"], imageUrl: "https://ir.ozone.ru/i.jpg" })],
      [own],
      "p1",
    );
    expect(r.rows[0]).toMatchObject({
      action: "fill",
      stockSku: "LOCAL-1",
      note: "ozonImport.row.otherSku",
    });
    expect(r.plan.update[0].patch).toEqual({ imageUrl: "https://ir.ozone.ru/i.jpg" });
  });

  it("штрихкод подходит двум товарам — пропуск, а не угадывание", () => {
    const a = prod({ id: "a", sku: "S1", partnerId: "p1", barcode: "999" });
    const b = prod({ id: "b", sku: "S2", partnerId: "p1", codes: ["999"] });
    const r = planOzonImport([card("A1", { barcodes: ["999"] })], [a, b], "p1");
    expect(r.rows[0]).toMatchObject({ action: "conflict", note: "ozonImport.row.ambiguous" });
  });

  it("карточка без штрихкода заводится с пометкой", () => {
    const r = planOzonImport([card("A1", { barcodes: [] })], [], undefined);
    expect(r.plan.create[0]).toMatchObject({ sku: "A1", barcode: "" });
    expect(r.plan.create[0]).not.toHaveProperty("partnerId");
    expect(r.rows[0].note).toBe("ozonImport.row.noBarcode");
  });

  it("свой товар склада и товар продавца не путаются", () => {
    const sellers = prod({ id: "s", sku: "A1", partnerId: "p1" });
    const r = planOzonImport([card("A1")], [sellers], undefined);
    expect(r.rows[0].action).toBe("conflict");
  });
});
