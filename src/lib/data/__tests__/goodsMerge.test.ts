import { describe, expect, it } from "vitest";
import { dropMoves, mergeOverWork } from "../goodsMerge";

/**
 * Руководитель и стол двигают товар в одну минуту. Закон один: движение
 * ложится целиком или не ложится вовсе. Половина движения — это задвоенная
 * или пропавшая штука, и сервер запись кабинета на это не проверяет.
 */
type Line = { productId: string; qty: number };
const box = (id: string, qty: number, over: object = {}) => ({
  id,
  lines: (qty > 0 ? [{ productId: "p", qty }] : []) as Line[],
  ...over,
});
const req = (over: object = {}) => ({ id: "r1", productId: "p", qty: 5, status: "new", ...over });
const wh = (id: string) => ({ id, name: id, floors: [], staff: [] });

const base = () => ({
  warehouse: wh("w1") as Record<string, unknown>,
  otherWarehouses: [] as Record<string, unknown>[],
  warehouseData: {} as Record<string, unknown>,
  boxes: [box("shelf", 10), box("tote", 0), box("side", 0)],
  requests: [req()] as Record<string, unknown>[],
  disputes: [] as Record<string, unknown>[],
  expectedShipments: [] as Record<string, unknown>[],
  receivingEvents: [] as Record<string, unknown>[],
  staffEvents: [] as Record<string, unknown>[],
  placements: {} as Record<string, unknown>,
});
type Cab = ReturnType<typeof base>;
const pick = (n: number, id: string) => ({ id, type: "pick_item", at: n });
/** Стол снял штуку с полки в тару. */
const scanned = (): Cab => ({
  ...base(),
  boxes: [box("shelf", 9), box("tote", 1), box("side", 0)],
  requests: [req({ status: "in_progress", pickedQty: 1, toteId: "tote" })],
  staffEvents: [pick(1, "desk-1")],
});
const sum = (c: Cab) => c.boxes.flatMap((b) => b.lines).reduce((n, l) => n + l.qty, 0);
const run = (mine: Cab, theirs: Cab, from = base()) => mergeOverWork(from, mine, theirs)!;

describe("mergeOverWork", () => {
  it("перекладка из той же тары: снята целиком, скан на месте, сказано", () => {
    const mine = {
      ...base(),
      boxes: [box("shelf", 9), box("tote", 0), box("side", 1)],
      disputes: [{ id: "d", resolution: "moved" }],
    };
    const out = run(mine, scanned());
    expect(out.goods).toBe(true);
    expect(out.data.boxes).toEqual(scanned().boxes);
    expect(out.data.disputes).toEqual([]);
  });

  it("оба собирают одну заявку в одну тару: вторая штука не проглочена молча", () => {
    const out = run({ ...scanned(), staffEvents: [pick(1, "boss-1")] }, scanned());
    expect(out.goods).toBe(true);
    // Выработки за снятую правку тоже нет.
    expect(out.data.staffEvents).toEqual([pick(1, "desk-1")]);
    expect(sum(out.data)).toBe(10);
  });

  it("ответ на прошлую запись потерялся: правка уже там, тревоги нет", () => {
    const out = run(scanned(), scanned());
    expect(out).toMatchObject({ goods: false, lost: 0, data: scanned() });
  });

  it("разная тара не спорит: ложатся оба движения", () => {
    const from = { ...base(), boxes: [...base().boxes, box("far", 4), box("near", 0)] };
    const theirs = { ...scanned(), boxes: [...scanned().boxes, box("far", 4), box("near", 0)] };
    const mine = { ...from, boxes: [...base().boxes, box("far", 1), box("near", 3)] };
    const out = run(mine, theirs, from);
    expect(out.goods).toBe(false);
    expect(out.data.boxes.map((b) => b.lines[0]?.qty ?? 0)).toEqual([9, 1, 0, 1, 3]);
  });

  it("движение снято, а новая заявка, место тары и отметка смены — нет", () => {
    const shift = { id: "s", type: "shift_start", at: 2 };
    const mine = {
      ...base(),
      boxes: [box("shelf", 9, { address: "A2" }), box("tote", 0), box("side", 1), box("new", 0)],
      requests: [{ ...req(), id: "r2" }, req()],
      receivingEvents: [{ id: "e", qty: 1 }],
      staffEvents: [shift],
    };
    const { data } = run(mine, scanned());
    expect(data.boxes[0]).toEqual(box("shelf", 9, { address: "A2" }));
    expect(data.boxes.map((b) => b.id)).toContain("new");
    expect(data.requests.map((r) => r.id)).toEqual(["r2", "r1"]);
    expect(data.receivingEvents).toEqual([]);
    expect(data.staffEvents).toContainEqual(shift);
    expect(sum(data)).toBe(10);
  });

  it("убрал тару с товаром, пока её собирали: тара осталась", () => {
    const mine = { ...base(), boxes: base().boxes.slice(1) };
    const out = run(mine, scanned());
    expect(out.goods).toBe(true);
    expect(sum(out.data)).toBe(10);
  });

  it("отмена главнее скана: собранное остаётся в таре, уехавшее не отменить", () => {
    const mine = { ...base(), requests: [req({ status: "cancelled", updatedAt: 7 })] };
    const out = run(mine, scanned());
    expect(out).toMatchObject({ goods: false, lost: 0 });
    expect(out.data.requests).toEqual([
      req({ status: "cancelled", updatedAt: 7, pickedQty: 1, toteId: "tote" }),
    ]);
    expect(sum(out.data)).toBe(10);
    const gone = { ...scanned(), requests: [req({ status: "shipped", shipmentId: "s1" })] };
    const late = run(mine, gone);
    expect(late.data.requests[0].status).toBe("shipped");
    expect(late.lost).toBeGreaterThan(0);
  });

  it("отмена не теряется, даже когда рядом снято движение", () => {
    const mine = {
      ...base(),
      boxes: [box("shelf", 9), box("tote", 0), box("side", 1)],
      requests: [req({ status: "cancelled", updatedAt: 7 })],
    };
    const out = run(mine, scanned());
    expect(out.goods).toBe(true);
    expect(out.data.requests[0].status).toBe("cancelled");
    expect(sum(out.data)).toBe(10);
  });

  it("открыл другой склад, пока на первом сканируют: тара складов не смешалась", () => {
    const south = { boxes: [box("south", 3)], requests: [], disputes: [] };
    const two = (c: Cab): Cab => ({
      ...c,
      otherWarehouses: [wh("w2")],
      warehouseData: { w2: south },
    });
    const mine = {
      ...base(),
      ...south,
      warehouse: wh("w2"),
      otherWarehouses: [wh("w1")],
      warehouseData: { w1: { boxes: base().boxes, requests: base().requests, disputes: [] } },
    } as unknown as Cab;
    const out = run(mine, two(scanned()), two(base()));
    expect(out.data.boxes).toEqual(south.boxes);
    expect((out.data.warehouseData.w1 as Cab).boxes).toEqual(scanned().boxes);
    expect(Object.keys(out.data.warehouseData)).toEqual(["w1"]);
    expect(mergeOverWork(base(), { ...base(), warehouse: wh("нет") }, scanned())).toBeNull();
  });

  it("сервер не принял движение: товар прежний, остальная правка остаётся", () => {
    const mine = {
      ...base(),
      boxes: [box("side", 3)],
      requests: [req({ id: "r2" }), ...base().requests],
      products: [{ id: "p", name: "Новое имя" }],
    } as unknown as Cab;
    const kept = dropMoves(base(), mine)!;
    expect(sum(kept)).toBe(10);
    expect(kept.requests.map((r) => r.id)).toEqual(["r2", "r1"]);
    expect(kept).toMatchObject({ products: [{ name: "Новое имя" }] });
  });
});
