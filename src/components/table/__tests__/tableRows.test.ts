import { describe, expect, it } from "vitest";
import {
  makeFloor,
  makeProduct,
  makeSection,
  makeShelf,
  makeWarehouse,
} from "@/lib/__tests__/fixtures";
import { stockByProduct } from "@/lib/fulfillment";
import type { CellAddress } from "@/lib/types";
import { buildRows, filterAndSort, type Sort, type TableFilter, type TableRow } from "../tableRows";

/** Фильтр «ничего не выбрано»: тест меняет только то поле, ради которого написан. */
const ALL: TableFilter = { query: "", category: "all", partnerId: "all", place: "all" };
const BY_SKU: Sort = { key: "sku", dir: 1 };
const noPartners = () => "";

/** План из одной секции и адрес её ячейки по номеру полки. */
function plan() {
  const section = makeSection({ shelves: [makeShelf(), makeShelf()] });
  const floor = makeFloor([section]);
  const warehouse = makeWarehouse([floor]);
  const at = (shelfIndex: number): CellAddress => ({
    floorId: floor.id,
    moduleId: section.id,
    shelfIndex,
    cellIndex: 0,
  });
  return { warehouse, at };
}

function row(over: Partial<TableRow> = {}): TableRow {
  return { product: makeProduct(), place: null, qty: 0, ...over };
}

describe("строки таблицы номенклатуры", () => {
  it("товар без адреса получает пустое место и нулевой остаток", () => {
    const product = makeProduct();
    const warehouse = makeWarehouse([makeFloor([makeSection()])]);

    const rows = buildRows([product], {}, warehouse, new Map());

    expect(rows).toEqual([{ product, place: null, qty: 0 }]);
  });

  it("остаток берётся из посчитанного заранее", () => {
    const product = makeProduct();
    const warehouse = makeWarehouse([makeFloor([makeSection()])]);

    const rows = buildRows([product], {}, warehouse, new Map([[product.id, { qty: 7 }]]));

    expect(rows[0].qty).toBe(7);
  });

  // Прогон FBS 04.12, п. 6: товар в таре на 1-1-1-1, а продавец видел «—».
  it("товар в таре с адресом — размещён, место — адрес тары", () => {
    const product = makeProduct();
    const { warehouse: wh, at } = plan();
    const addr = at(0);
    const stock = stockByProduct({}, [
      {
        id: "b1",
        barcode: "UK-BOX-1",
        address: addr,
        lines: [{ productId: product.id, qty: 2 }],
      } as never,
    ]);

    const [r] = buildRows([product], {}, wh, stock);

    expect(r.place).not.toBeNull();
    expect(r.addr).toBe(addr);
    expect(r.more).toBeUndefined();
    expect(filterAndSort([r], { ...ALL, place: "placed" }, BY_SKU, noPartners)).toHaveLength(1);
  });

  it("тара без адреса и пустая строка тары места не дают", () => {
    const product = makeProduct();
    const { warehouse: wh, at } = plan();
    const addr = at(0);
    const stock = stockByProduct({}, [
      { id: "b1", barcode: "UK-BOX-1", lines: [{ productId: product.id, qty: 2 }] } as never,
      {
        id: "b2",
        barcode: "UK-BOX-2",
        address: addr,
        lines: [{ productId: product.id, qty: 0 }],
      } as never,
    ]);

    expect(buildRows([product], {}, wh, stock)[0].place).toBeNull();
  });

  it("назначенная ячейка первой, остальные адреса — числом, одна ячейка дважды не считается", () => {
    const product = makeProduct();
    const { warehouse: wh, at } = plan();
    const home = at(0);
    const other = at(1);
    const placements = { [product.id]: home };
    const stock = stockByProduct(placements, [
      {
        id: "b1",
        barcode: "UK-BOX-1",
        address: home,
        lines: [{ productId: product.id, qty: 1 }],
      } as never,
      {
        id: "b2",
        barcode: "UK-BOX-2",
        address: other,
        lines: [{ productId: product.id, qty: 1 }],
      } as never,
      {
        id: "b3",
        barcode: "UK-BOX-3",
        address: other,
        lines: [{ productId: product.id, qty: 1 }],
      } as never,
    ]);

    const [r] = buildRows([product], placements, wh, stock);

    expect(r.addr).toBe(home);
    expect(r.more).toBe(1);
  });
});

describe("фильтр и сортировка таблицы", () => {
  it("«только размещённые» убирает товары без места, «только свободные» — наоборот", () => {
    const rows = [
      row({ product: makeProduct({ sku: "A" }), place: "1-1-1-1" }),
      row({ product: makeProduct({ sku: "B" }) }),
    ];

    const placed = filterAndSort(rows, { ...ALL, place: "placed" }, BY_SKU, noPartners);
    const free = filterAndSort(rows, { ...ALL, place: "free" }, BY_SKU, noPartners);

    expect(placed.map((r) => r.product.sku)).toEqual(["A"]);
    expect(free.map((r) => r.product.sku)).toEqual(["B"]);
  });

  it("пустой партнёр — это отдельный фильтр «без партнёра», а не «любой»", () => {
    const rows = [
      row({ product: makeProduct({ sku: "A", partnerId: "p-1" }) }),
      row({ product: makeProduct({ sku: "B" }) }),
    ];

    const nobody = filterAndSort(rows, { ...ALL, partnerId: "" }, BY_SKU, noPartners);

    expect(nobody.map((r) => r.product.sku)).toEqual(["B"]);
  });

  it("ищет и по адресу хранения, а не только по товару", () => {
    const rows = [
      row({ product: makeProduct({ sku: "A" }), place: "2-3-1-5" }),
      row({ product: makeProduct({ sku: "B" }), place: "1-1-1-1" }),
    ];

    const found = filterAndSort(rows, { ...ALL, query: "2-3-1" }, BY_SKU, noPartners);

    expect(found.map((r) => r.product.sku)).toEqual(["A"]);
  });

  it("сортирует по-русски: «ё» стоит после «е», а не в конце алфавита", () => {
    const rows = [
      row({ product: makeProduct({ name: "Ёлка" }) }),
      row({ product: makeProduct({ name: "Ель" }) }),
      row({ product: makeProduct({ name: "Ёж" }) }),
    ];

    const sorted = filterAndSort(rows, ALL, { key: "name", dir: 1 }, noPartners);

    expect(sorted.map((r) => r.product.name)).toEqual(["Ёж", "Ёлка", "Ель"]);
  });

  it("неразмещённые всегда в конце — и по возрастанию адреса, и по убыванию", () => {
    const rows = [
      row({ product: makeProduct({ sku: "A" }) }),
      row({ product: makeProduct({ sku: "B" }), place: "1-1-1-1" }),
      row({ product: makeProduct({ sku: "C" }), place: "2-1-1-1" }),
    ];

    const up = filterAndSort(rows, ALL, { key: "place", dir: 1 }, noPartners);
    const down = filterAndSort(rows, ALL, { key: "place", dir: -1 }, noPartners);

    expect(up.map((r) => r.product.sku)).toEqual(["B", "C", "A"]);
    expect(down.map((r) => r.product.sku)).toEqual(["C", "B", "A"]);
  });

  it("сортирует партнёров по имени, которое человек видит, а не по id", () => {
    const rows = [
      row({ product: makeProduct({ sku: "A", partnerId: "p-2" }) }),
      row({ product: makeProduct({ sku: "B", partnerId: "p-1" }) }),
    ];
    const name = (id?: string) => (id === "p-1" ? "Яблоко" : "Апельсин");

    const sorted = filterAndSort(rows, ALL, { key: "partner", dir: 1 }, name);

    expect(sorted.map((r) => r.product.sku)).toEqual(["A", "B"]);
  });

  it("исходный массив не трогает", () => {
    const rows = [
      row({ product: makeProduct({ sku: "B" }) }),
      row({ product: makeProduct({ sku: "A" }) }),
    ];

    filterAndSort(rows, ALL, BY_SKU, noPartners);

    expect(rows.map((r) => r.product.sku)).toEqual(["B", "A"]);
  });
});
