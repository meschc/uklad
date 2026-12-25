import { describe, expect, it } from "vitest";
import { create, type StateCreator } from "zustand";
import { createFloorsSlice } from "../floors.slice";
import { createModulesSlice } from "../modules.slice";
import { createPlacementSlice } from "../placement.slice";
import { createShelvesSlice } from "../shelves.slice";
import { warehouseStock } from "../warehouseData";
import type { Box, CellAddress, PlacedModule, Warehouse } from "../../types";
import type { EditorState } from "../state";

/**
 * Правка плана, которая убирает ячейки с тарой. Было («Сломать Уклад» 24.12):
 * этаж с коробом на десять штук удалялся молча, короб оставался с адресом
 * этажа, которого нет.
 */
const at = (floorId: string, moduleId: string, shelfIndex = 0, cellIndex = 0): CellAddress => ({
  floorId,
  moduleId,
  shelfIndex,
  cellIndex,
});
const section = (id: string) =>
  ({
    id,
    type: "section",
    x: 0,
    y: 0,
    w: 2,
    h: 1,
    shelves: [
      { id: `${id}-1`, cells: 3 },
      { id: `${id}-2`, cells: 3 },
    ],
  }) as unknown as PlacedModule;
const box = (id: string, address?: CellAddress): Box => ({
  id,
  barcode: `UK-BOX-${id}`,
  createdAt: 1,
  lines: [{ productId: "p1", qty: 10 }],
  address,
});

type Any = StateCreator<EditorState, [], [], Partial<EditorState>>;
const slices = [
  createFloorsSlice,
  createModulesSlice,
  createShelvesSlice,
  createPlacementSlice,
] as unknown as Any[];

function stand(over: Partial<EditorState> = {}) {
  const floors = [
    { id: "f1", name: "Этаж 1", modules: [section("m1")] },
    { id: "f2", name: "Этаж 2", modules: [section("m2")] },
  ];
  return create<EditorState>()(
    (...a) =>
      ({
        ...Object.assign({}, ...slices.map((s) => s(...a))),
        warehouse: { id: "w1", name: "Склад", floors, partners: [] } as unknown as Warehouse,
        activeFloorId: "f1",
        products: [],
        placements: {},
        boxes: [box("b1", at("f1", "m1", 1, 2))],
        pallets: [],
        notify: () => {},
        ...over,
      }) as EditorState,
  );
}

describe("правка плана и тара в ячейках", () => {
  const edits: [string, (s: EditorState) => void][] = [
    ["этаж", (s) => s.deleteFloor("f1")],
    ["число полок", (s) => s.setShelfCount("m1", 1)],
    ["ячейки полки", (s) => s.setShelfCells("m1", 1, 2)],
  ];

  it.each(edits)("%s: сначала вопрос, а не молчаливое удаление", (_, edit) => {
    const store = stand();
    const before = store.getState().warehouse;
    edit(store.getState());
    expect(store.getState().pendingConflict?.boxIds).toEqual(["b1"]);
    expect(store.getState().warehouse).toBe(before);
    store.getState().cancelConflict();
    expect(store.getState().boxes[0].address).toEqual(at("f1", "m1", 1, 2));
  });

  it("стеллаж с паллетой: вопрос тоже есть", () => {
    const pallet = { id: "pl1", barcode: "UK-PLT-1", createdAt: 1, boxIds: [] };
    const store = stand({
      boxes: [],
      pallets: [{ ...pallet, address: at("f1", "m1") }],
      selection: ["m1"],
    });
    store.getState().deleteSelection();
    expect(store.getState().pendingConflict?.palletIds).toEqual(["pl1"]);
  });

  it("снять с мест: этажа нет, короб со всем товаром ждёт размещения", () => {
    const store = stand();
    store.getState().deleteFloor("f1");
    store.getState().resolveConflict("unplace");
    const s = store.getState();
    expect(s.warehouse.floors.map((f) => f.id)).toEqual(["f2"]);
    expect(s.boxes[0].address).toBeUndefined();
    expect(s.boxes[0].lines).toEqual([{ productId: "p1", qty: 10 }]);
  });

  it("пустые ячейки убираются без вопроса", () => {
    const store = stand();
    store.getState().deleteFloor("f2");
    expect(store.getState().pendingConflict).toBeNull();
    expect(store.getState().warehouse.floors).toHaveLength(1);
  });

  it("удалили этаж-источник: связанный этаж сохраняет стеллажи и товар", () => {
    const store = stand({ boxes: [box("b1", at("f2", "m1"))] });
    store.setState((s) => ({
      warehouse: {
        ...s.warehouse,
        floors: [
          s.warehouse.floors[0],
          { ...s.warehouse.floors[1], modules: [], aliasOf: "f1" },
          { id: "f3", name: "Этаж 3", modules: [], aliasOf: "f1" },
        ],
      },
    }));
    store.getState().deleteFloor("f1");
    const [f2, f3] = store.getState().warehouse.floors;
    expect(store.getState().pendingConflict).toBeNull();
    expect([f2.aliasOf, f2.modules.map((m) => m.id)]).toEqual([undefined, ["m1"]]);
    expect(f3.aliasOf).toBe("f2");
  });

  it("развязали этаж: короб стоит в той же ячейке нового стеллажа", () => {
    const store = stand({ boxes: [box("b1", at("f2", "m1", 1, 2))] });
    store.setState((s) => ({
      warehouse: {
        ...s.warehouse,
        floors: [s.warehouse.floors[0], { ...s.warehouse.floors[1], modules: [], aliasOf: "f1" }],
      },
    }));
    store.getState().toggleFloorLink("f2");
    const own = store.getState().warehouse.floors[1].modules[0].id;
    expect(own).not.toBe("m1");
    expect(store.getState().boxes[0].address).toEqual(at("f2", own, 1, 2));
  });

  it("связали этаж с товаром: свои стеллажи пропадут — сначала вопрос", () => {
    const store = stand({ boxes: [box("b1", at("f2", "m2"))] });
    store.getState().toggleFloorLink("f2");
    expect(store.getState().pendingConflict?.boxIds).toEqual(["b1"]);
    expect(store.getState().warehouse.floors[1].aliasOf).toBeUndefined();
  });
});

describe("остаток склада", () => {
  it("считает тару, неотгруженные короба и собранное без тары", () => {
    const out = (shipmentId?: string) => ({ lines: [{ productId: "p1", qty: 2 }], shipmentId });
    const s = stand({
      outboundBoxes: [out(), out("sh1")] as never,
      requests: [
        { pickedQty: 3, status: "done" },
        { pickedQty: 3, status: "done", toteId: "t" },
        { pickedQty: 4, status: "shipped" },
      ] as never,
    }).getState();
    expect(warehouseStock(s, "w1")).toBe(10 + 2 + 3);
    expect(warehouseStock({ ...s, warehouseData: {} }, "w2")).toBe(0);
  });
});
