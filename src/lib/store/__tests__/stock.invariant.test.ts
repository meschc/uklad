import { describe, expect, it } from "vitest";
import { create, type StateCreator } from "zustand";
import { createCatalogSlice } from "../catalog.slice";
import { createDisputesSlice } from "../disputes.slice";
import { createFulfillmentSlice } from "../fulfillment.slice";
import { createPlacementSlice } from "../placement.slice";
import { createRequestsSlice } from "../requests.slice";
import { createWorkstationSlice } from "../workstation.slice";
import type { EditorState } from "../state";
import { badgeCode } from "../../workstation";
import { pendingLabel } from "../../packing";
import { makeProduct } from "../../__tests__/fixtures";
import type { CellAddress } from "../../types";
import { broken, onHand } from "./ledger";
import { liveReceipts } from "../../recvUndo";

// Сервер сверяет ту же книгу по разнице записей кабинета: честный шаг склада
// он обязан принять, иначе работа руководителя не сохранится.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const server = require("../../../../server/api/src/cabinet/stockBalance.js") as {
  stockRows: (d: unknown) => unknown[];
  stockMismatch: (was: unknown[], now: unknown[]) => unknown[];
};

/**
 * Сохранность товара на всём пути склада (просьба Кирилла 7.11.2026: «чтобы
 * товар просто так не потерялся, не раздублировался и не уехал не туда»).
 *
 * После КАЖДОГО шага сверяется книга остатков (`ledger.ts`): пришло =
 * на складе + ушло. Шаги идут так, как их делают люди: приёмка, место,
 * сборка в тару, упаковка с браком и недостачей, решение старшего, погрузка.
 */

type Slice = StateCreator<EditorState, [], [], object>;
const slices = [
  createCatalogSlice,
  createFulfillmentSlice,
  createRequestsSlice,
  createWorkstationSlice,
  createDisputesSlice,
  createPlacementSlice,
] as unknown as Slice[];

const A = makeProduct({ id: "p-a", sku: "A", partnerId: "seller", barcode: "4600000000017" });
const B = makeProduct({ id: "p-b", sku: "B", partnerId: "seller", barcode: "4600000000024" });
const C1: CellAddress = { floorId: "f1", moduleId: "m1", shelfIndex: 0, cellIndex: 0 };
const C2: CellAddress = { floorId: "f1", moduleId: "m1", shelfIndex: 0, cellIndex: 1 };

function warehouse() {
  const store = create<EditorState>()(
    (...a) =>
      ({
        ...Object.assign({}, ...slices.map((f) => f(...a))),
        products: [A, B],
        placements: {},
        notify: () => {},
        session: {},
        warehouse: {
          id: "w1",
          staff: [
            { id: "s1", name: "Упаковщик", role: "Упаковщик" },
            { id: "s2", name: "Старший", role: "Старший смены" },
          ],
        },
      }) as unknown as EditorState,
  );
  const s = () => store.getState();
  /** Книга сходится — иначе тест называет товар и все три суммы. */
  let was = s();
  const check = (step: string) => {
    expect(broken(s()), step).toEqual([]);
    const now = s();
    const refused = server.stockMismatch(server.stockRows(was), server.stockRows(now));
    expect(refused, `сервер: ${step}`).toEqual([]);
    was = now;
  };
  return { s, check, store };
}

/** Принять и поставить на место: короб с товаром в ячейке. */
function stock(w: ReturnType<typeof warehouse>, productId: string, qty: number, at: CellAddress) {
  const box = w.s().createBox();
  w.s().receiveProduct({ productId, qty, boxId: box.id, staffId: "s1" });
  w.s().placeBox(box.id, at);
  return box;
}

describe("товар не теряется и не двоится на пути склада", () => {
  it("ввод начальных остатков: пришло без приёмки, сборка берёт из этой тары, счёт не видит", () => {
    const w = warehouse();
    const { s, check } = w;
    s().importProducts(
      [],
      [],
      [],
      [
        { sku: A.sku, qty: 5, cell: C1 },
        { sku: B.sku, qty: 3, cell: C1 },
        { sku: A.sku, qty: 2 },
        { sku: "нет-такого", qty: 9 },
        { sku: B.sku, qty: -4 },
      ],
    );
    check("ввели остатки");
    expect(onHand(s()).get("p-a")).toBe(7);
    expect(onHand(s()).get("p-b")).toBe(3);
    // Одна тара на ячейку, строка без ячейки — своя тара, ждёт размещения.
    expect(s().boxes.map((b) => [b.address ?? null, b.lines.length])).toEqual([
      [C1, 2],
      [null, 1],
    ]);
    expect(liveReceipts(s().receivingEvents)).toEqual([]);

    const r = s().createRequest({ productId: "p-a", qty: 1, note: "Тула" });
    s().recordPick(r, "p-a", C1);
    s().completeRequest(r);
    s().shipRequests([r], { vehicle: "А123ВС" });
    check("собрали и отгрузили из введённого");
    expect(onHand(s()).get("p-a")).toBe(6);
  });

  it("приёмка → место → сборка в тару → упаковка с браком → старший → рейс", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 10, C1);
    check("приёмка A");
    stock(w, "p-b", 3, C2);
    check("приёмка B");

    // Заказ в Тулу: 3 A и 2 B — одна тара.
    const r1 = s().createRequest({ productId: "p-a", qty: 3, note: "Тула" });
    const r2 = s().createRequest({ productId: "p-b", qty: 2, note: "Тула" });
    const tote = s().createBox();
    for (let i = 0; i < 3; i++) s().recordPick(r1, "p-a", C1, tote.id);
    for (let i = 0; i < 2; i++) s().recordPick(r2, "p-b", C2, tote.id);
    s().completeRequest(r1);
    s().completeRequest(r2);
    check("сборка в тару");
    expect(onHand(s()).get("p-a")).toBe(10);

    // Заказ в Казань: 2 A, вторая штука — брак.
    const r3 = s().createRequest({ productId: "p-a", qty: 2, note: "Казань" });
    const tote2 = s().createBox();
    for (let i = 0; i < 2; i++) s().recordPick(r3, "p-a", C1, tote2.id);
    s().completeRequest(r3);
    check("сборка второй тары");

    s().badgeLogin(badgeCode("s1"), "pack");
    expect(s().packStart(tote.barcode, "UK-OUT-1")).toBeNull();
    const packOne = (code: string) => {
      expect(s().packScanItem(code).kind).toBe("ok");
      expect(s().packScanLabel(s().packSession!.units.at(-1)!.labelCode)).toBe(true);
      // Последняя штука заказа печатает этикетку заказа — её тоже сканируют.
      const order = pendingLabel(s().packSession!);
      if (order) expect(s().packScanLabel(order)).toBe(true);
      check(`упаковка ${code}`);
    };
    for (let i = 0; i < 3; i++) packOne(A.barcode!);
    for (let i = 0; i < 2; i++) packOne(B.barcode!);
    s().packFinish();
    check("тара закрыта");
    expect(s().outboundBoxes[0].lines).toEqual([
      { productId: "p-a", qty: 3 },
      { productId: "p-b", qty: 2 },
    ]);

    expect(s().packStart(tote2.barcode, "UK-OUT-2")).toBeNull();
    packOne(A.barcode!);
    expect(s().packScanItem(A.barcode!).kind).toBe("ok");
    s().packRejectPending();
    check("брак отложен");
    s().packFinish();
    check("тара с браком закрыта");
    // Брак лежит в таре на учёте, пока старший не решит.
    expect(s().boxes.find((b) => b.id === tote2.id)!.lines).toEqual([{ productId: "p-a", qty: 1 }]);
    const defect = s().disputes.find((d) => d.kind === "not_packable")!;
    // Списывает не тот, кто нашёл.
    expect(s().resolveDispute(defect.id, "written_off", "s1", "мятая упаковка")).toBe(false);
    expect(s().resolveDispute(defect.id, "written_off", "s2", "мятая упаковка")).toBe(true);
    check("брак списан старшим");
    expect(s().boxes.find((b) => b.id === tote2.id)!.lines).toEqual([]);

    // Погрузка: короб Тулы уехал, короб Казани ещё у ворот.
    expect(s().shipRequests([r1, r2], { vehicle: "А123ВС", units: ["UK-OUT-1"] })).not.toBeNull();
    check("рейс");
    expect(onHand(s()).get("p-a")).toBe(10 - 3 - 1);
  });

  it("назначенная ячейка не создаёт товар, сколько её ни назначай", () => {
    const w = warehouse();
    const { s, check } = w;
    const r = s().createRequest({ productId: "p-a", qty: 3, note: "Тула" });
    const tote = s().createBox();
    for (let i = 0; i < 3; i++) {
      s().placeProduct("p-a", C1);
      expect(s().recordPick(r, "p-a", C1, tote.id)).toBe(0);
      check(`назначили и собирают, ${i + 1}`);
    }
    expect(onHand(s()).get("p-a") ?? 0).toBe(0);
    // После приёмки собирается из тары в той же ячейке, назначение остаётся.
    stock(w, "p-a", 2, C1);
    expect(s().recordPick(r, "p-a", C1, tote.id)).toBe(1);
    check("собрано из тары");
    expect(s().placements["p-a"]).toEqual(C1);
  });

  it("сборка без тары: снятое едет с заявкой и уходит рейсом", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 4, C1);
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула" });
    s().recordPick(r, "p-a", C1);
    s().recordPick(r, "p-a", C1);
    check("собрано");
    // Лишний скан на собранной заявке не снимает с полки ещё одну штуку.
    expect(s().recordPick(r, "p-a", C1)).toBe(2);
    check("лишний скан");
    s().completeRequest(r);
    s().shipRequests([r], { vehicle: "А123ВС" });
    check("уехало");
    expect(onHand(s()).get("p-a")).toBe(2);
  });

  it("отмена скана приёмки: штуки уходят из тары, учёт сходится, второй раз нельзя", () => {
    const w = warehouse();
    const { s, check } = w;
    const box = s().createBox();
    const id = s().receiveProduct({ productId: "p-a", qty: 10, boxId: box.id, staffId: "s1" });
    expect(s().undoReceive(id, "s2")).toEqual({ problem: "not_yours" });
    expect("id" in s().undoReceive(id, "s1")).toBe(true);
    check("скан отменён");
    expect(onHand(s()).get("p-a") ?? 0).toBe(0);
    expect(s().undoReceive(id, "s1")).toEqual({ problem: "missing" });
    s().receiveProduct({ productId: "p-a", qty: 8, boxId: box.id, staffId: "s1" });
    check("принято верное число");
    expect(onHand(s()).get("p-a")).toBe(8);
  });

  it("кроссдок: принятое под заявку не лежит в таре второй раз", () => {
    const w = warehouse();
    const { s, check } = w;
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула" });
    const box = s().createBox();
    s().receiveProduct({ productId: "p-a", qty: 2, boxId: box.id, staffId: "s1" });
    expect(s().applyCrossDock("p-a", 2, undefined, box.id)).toBe(2);
    check("кроссдок");
    // Тара приёмки стала тарой заказа: штуки в ней, заказ упакуют из неё.
    expect(s().boxes.find((b) => b.id === box.id)!.lines).toEqual([{ productId: "p-a", qty: 2 }]);
    expect(s().requests.find((x) => x.id === r)!.toteId).toBe(box.id);
    s().badgeLogin(badgeCode("s1"), "pack");
    s().packStart(box.barcode, "UK-OUT-1");
    expect(s().packSession).toBeTruthy();
    for (let i = 0; i < 2; i++) {
      expect(s().packScanItem(A.barcode!).kind).toBe("ok");
      s().packScanLabel(pendingLabel(s().packSession!)!);
    }
    while (pendingLabel(s().packSession!)) s().packScanLabel(pendingLabel(s().packSession!)!);
    s().packFinish();
    check("кроссдок упакован");
    expect(s().requests.find((x) => x.id === r)!.packedAt).toBeTruthy();
    expect(s().disputes.filter((x) => x.kind === "shortage")).toEqual([]);
    expect(onHand(s()).get("p-a")).toBe(2);
  });

  it("кроссдок отменили: товар остался в таре приёмки", () => {
    const w = warehouse();
    const { s, check } = w;
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула" });
    const box = s().createBox();
    s().receiveProduct({ productId: "p-a", qty: 2, boxId: box.id, staffId: "s1" });
    s().applyCrossDock("p-a", 2, undefined, box.id);
    s().updateRequestStatus(r, "cancelled");
    check("кроссдок отменён");
    expect(s().boxes.find((b) => b.id === box.id)!.lines).toEqual([{ productId: "p-a", qty: 2 }]);
  });

  it("старший списал брак, пока тара на столе: при закрытии он не возвращается", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 2, C1);
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула" });
    const tote = s().createBox();
    s().recordPick(r, "p-a", C1, tote.id);
    s().recordPick(r, "p-a", C1, tote.id);
    s().completeRequest(r);
    s().badgeLogin(badgeCode("s1"), "pack");
    s().packStart(tote.barcode, "UK-OUT-1");
    expect(s().packScanItem(A.barcode!).kind).toBe("ok");
    s().packScanLabel(pendingLabel(s().packSession!)!);
    expect(s().packScanItem(A.barcode!).kind).toBe("ok");
    s().packRejectPending();
    const d = s().disputes.find((x) => x.kind === "not_packable")!;
    expect(s().resolveDispute(d.id, "written_off", "s2", "разбит")).toBe(true);
    check("списано, тара ещё на столе");
    s().packFinish();
    check("тара закрыта");
    // Одна в коробе, одна списана — в таре ничего, брак не вернулся.
    expect(s().boxes.find((b) => b.id === tote.id)!.lines).toEqual([]);
    expect(s().outboundBoxes[0].lines).toEqual([{ productId: "p-a", qty: 1 }]);
  });

  it("отмена скана сборки: штука из тары обратно в свой короб, учёт сходится", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 3, C1);
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула" });
    const tote = s().createBox();
    s().recordPick(r, "p-a", C1, tote.id, "s1");
    s().recordPick(r, "p-a", C1, tote.id, "s1");
    s().completeRequest(r);
    const last = s()
      .staffEvents.filter((e) => e.type === "pick_scan")
      .at(-1)!;
    // Чужой скан не отменить.
    expect(s().undoPick(last.id, "s2")).toEqual({ problem: "not_yours" });
    expect("id" in s().undoPick(last.id, "s1")).toBe(true);
    check("отменён скан закрытой заявки");
    const req = s().requests.find((x) => x.id === r)!;
    expect([req.status, req.pickedQty]).toEqual(["in_progress", 1]);
    expect(s().boxes.find((b) => b.id === tote.id)!.lines).toEqual([{ productId: "p-a", qty: 1 }]);
    expect(onHand(s()).get("p-a")).toBe(3);
    // Второй раз тот же скан не отменяется; скан остаётся в журнале.
    expect(s().undoPick(last.id, "s1")).toEqual({ problem: "missing" });
    expect(s().staffEvents.some((e) => e.id === last.id)).toBe(true);
    const first = s().staffEvents.find((e) => e.type === "pick_scan")!;
    s().undoPick(first.id, "s1");
    check("отменены оба");
    const empty = s().requests.find((x) => x.id === r)!;
    expect([empty.status, empty.pickedQty, empty.toteId]).toEqual(["new", 0, undefined]);
  });

  it("брак на сборке: штука в свой короб на учёт, в карантин, следующую берут другую", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 2, C1);
    const r = s().createRequest({ productId: "p-a", qty: 1, note: "Тула" });
    const tote = s().createBox();
    s().recordPick(r, "p-a", C1, tote.id, "s1");
    const pick = s().staffEvents.find((e) => e.type === "pick_scan")!;
    const out = s().undoPick(pick.id, "s1", true);
    expect("id" in out).toBe(true);
    check("брак вернулся в короб");
    expect(onHand(s()).get("p-a")).toBe(2);
    const d = s().disputes.find((x) => x.kind === "not_packable")!;
    expect([d.id, d.qty, d.raisedBy]).toEqual([`def-${"id" in out ? out.id : ""}`, 1, "s1"]);
    // Вторая штука из того же короба снимается, бракованная — уже нет.
    expect(s().recordPick(r, "p-a", C1, tote.id, "s1")).toBe(1);
    const r2 = s().createRequest({ productId: "p-a", qty: 1, note: "Тула" });
    expect(s().recordPick(r2, "p-a", C1, tote.id, "s1")).toBe(0);
    check("карантин держит брак");
  });

  it("«нет на месте»: короб на пересчёт, сборка берёт из другой ячейки, учёт не двигается", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 2, C1);
    stock(w, "p-a", 1, C2);
    const r = s().createRequest({ productId: "p-a", qty: 1, note: "Тула" });
    const tote = s().createBox();
    expect(s().reportPickMissing("zz", "p-a", C1, "s1")).toEqual({ problem: "stock" });
    const out = s().reportPickMissing(r, "p-a", C1, "s1");
    expect("id" in out).toBe(true);
    check("отметка «нет на месте»");
    expect(onHand(s()).get("p-a")).toBe(3);
    const d = s().disputes.find((x) => x.kind === "inventory_short")!;
    expect([d.id.startsWith("mis-"), d.qty, d.raisedBy]).toEqual([true, 2, "s1"]);
    // Из замороженного короба не собрать, из другой ячейки — можно.
    expect(s().recordPick(r, "p-a", C1, tote.id, "s1")).toBe(0);
    expect(s().reportPickMissing(r, "p-a", C1, "s1")).toEqual({ problem: "stock" });
    expect(s().recordPick(r, "p-a", C2, tote.id, "s1")).toBe(1);
    check("собрано из другой ячейки");
  });

  it("заказ в двух тарах: вторая пересыпается в первую, уходит одной посылкой", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 2, C1);
    stock(w, "p-b", 2, C2);
    const order = { note: "Коледино", externalId: "OZ-7", source: "ozon" as const };
    const ra = s().createRequest({ productId: "p-a", qty: 1, ...order });
    const rb = s().createRequest({ productId: "p-b", qty: 1, ...order });
    const [t1, t2] = [s().createBox(), s().createBox()];
    s().recordPick(ra, "p-a", C1, t1.id);
    s().recordPick(rb, "p-b", C2, t2.id);
    s().completeRequest(ra);
    s().completeRequest(rb);
    check("заказ разложен по двум тарам");
    s().badgeLogin(badgeCode("s1"), "pack");
    expect(s().packStart(t1.barcode)).toBeNull();
    expect("id" in s().packMergeTote(t2.barcode)).toBe(true);
    check("вторая тара пересыпана");
    for (const code of ["4600000000017", "4600000000024"]) {
      expect(s().packScanItem(code).kind).toBe("ok");
      expect(s().packScanLabel(s().packSession!.units.at(-1)!.labelCode)).toBe(true);
    }
    expect(s().packScanLabel(pendingLabel(s().packSession!)!)).toBe(true);
    s().packFinish();
    check("заказ упакован");
    expect(s().outboundBoxes!.map((o) => o.requestIds.length)).toEqual([2]);
    expect(onHand(s()).get("p-a")).toBe(2);
  });

  it("старший перекладывает тару с чужим заказом целиком, упаковка находит его в новой", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 2, C1);
    const r = s().createRequest({ productId: "p-a", qty: 1, note: "Тула", externalId: "WB-1" });
    const [t1, t2] = [s().createBox(), s().createBox()];
    expect("problem" in s().seniorMoveTote(t1.barcode, t2.barcode)).toBe(true);
    s().recordPick(r, "p-a", C1, t1.id);
    s().badgeLogin(badgeCode("s1"), "pack");
    expect(s().seniorMoveTote(t1.barcode, t2.barcode)).toEqual({ problem: "busy" });
    s().completeRequest(r);
    expect("id" in s().seniorMoveTote(t1.barcode, t2.barcode)).toBe(true);
    check("тара переложена");
    expect(s().requests.find((x) => x.id === r)!.toteId).toBe(t2.id);
    expect(s().packStart(t2.barcode)).toBeNull();
    expect(s().packScanItem("4600000000017").kind).toBe("ok");
    check("заказ пакуется из новой тары");
  });

  it("заказ отменили после упаковки: посылку вскрыли в тару, товар снова в остатке (23.11)", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 3, C1);
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула", externalId: "OZ-1" });
    const tote = s().createBox();
    for (let i = 0; i < 2; i++) s().recordPick(r, "p-a", C1, tote.id);
    s().completeRequest(r);
    s().badgeLogin(badgeCode("s1"), "pack");
    expect(s().packStart(tote.barcode, "UK-OUT-9")).toBeNull();
    for (let i = 0; i < 2; i++) {
      expect(s().packScanItem(A.barcode!).kind).toBe("ok");
      expect(s().packScanLabel(s().packSession!.units.at(-1)!.labelCode)).toBe(true);
      const order = pendingLabel(s().packSession!);
      if (order) expect(s().packScanLabel(order)).toBe(true);
    }
    s().packFinish();
    check("упаковано");
    // Площадка отменила заказ (`orderCancel.js`), старший вскрыл посылку в пустую тару.
    w.store.setState((x) => ({
      requests: x.requests.map((q) => (q.id === r ? { ...q, status: "cancelled" as const } : q)),
    }));
    const empty = s().createBox();
    const parcel = s().outboundBoxes.find((b) => b.requestIds.includes(r))!;
    s().openParcel(parcel.id, empty.id);
    check("посылка вскрыта в тару");
    expect(s().boxes.find((b) => b.id === empty.id)!.lines).toEqual([{ productId: "p-a", qty: 2 }]);
    s().placeBox(empty.id, C2);
    check("тара на месте");
    s().placeBox(empty.id, C1);
    check("тара переставлена");
    expect(onHand(s()).get("p-a")).toBe(3);
  });

  it("начатая заявка не докладывается в другую тару", () => {
    const w = warehouse();
    const { s, check } = w;
    stock(w, "p-a", 3, C1);
    const r = s().createRequest({ productId: "p-a", qty: 2, note: "Тула" });
    const [t1, t2] = [s().createBox(), s().createBox()];
    expect(s().recordPick(r, "p-a", C1, t1.id)).toBe(1);
    expect(s().recordPick(r, "p-a", C1, t2.id)).toBe(1);
    expect(s().recordPick(r, "p-a", C1)).toBe(1);
    check("чужая тара и без тары — отказ");
    expect(onHand(s()).get("p-a")).toBe(3);
  });

  it("списать можно только то, что лежит в таре", () => {
    const w = warehouse();
    const { s, check } = w;
    const box = s().createBox();
    s().receiveProduct({ productId: "p-a", qty: 2, boxId: box.id, staffId: "s1" });
    const id = s().raiseDispute({
      kind: "shortage",
      boxId: box.id,
      toteCode: box.barcode,
      productId: "p-a",
      qty: 5,
      raisedBy: "s1",
    });
    expect(s().resolveDispute(id, "written_off", "s2", "не нашли")).toBe(false);
    check("лишнее не списано");
    expect(s().boxes[0].lines).toEqual([{ productId: "p-a", qty: 2 }]);
  });

  it("инвентаризация: пересчёт товар не двигает, правит только старший с причиной", () => {
    const w = warehouse();
    const { s, check } = w;
    const box = stock(w, "p-a", 10, C1);
    const count = (qty: number, eventId: string) =>
      s().countBox({
        boxId: box.id,
        lines: [{ productId: "p-a", qty }],
        staffId: "s1",
        at: 1,
        eventId,
      });

    // Сошлось: отметка есть, спорного нет.
    expect(count(10, "e1")).toEqual({ diffs: [] });
    expect(s().boxes[0].countedBy).toBe("s1");
    expect(s().disputes).toEqual([]);
    check("сошлось");

    // Нашли 7 из 10: пересчёт сам остаток не двигает.
    expect("diffs" in count(7, "e2")).toBe(true);
    check("недостача заведена");
    expect(s().boxes[0].lines).toEqual([{ productId: "p-a", qty: 10 }]);
    // Пока старший не решил, второй пересчёт той же тары не принимается.
    expect(count(9, "e3")).toEqual({ problem: "open" });
    const short = s().disputes[0];
    expect(short.kind).toBe("inventory_short");
    // Нашедший не решает, причина обязательна, оприходовать недостачу нельзя.
    expect(s().resolveDispute(short.id, "written_off", "s1", "нет")).toBe(false);
    expect(s().resolveDispute(short.id, "written_off", "s2", "")).toBe(false);
    expect(s().resolveDispute(short.id, "accepted", "s2", "нет")).toBe(false);
    expect(s().resolveDispute(short.id, "written_off", "s2", "пересчитали дважды")).toBe(true);
    check("недостача списана");
    expect(s().boxes[0].lines).toEqual([{ productId: "p-a", qty: 7 }]);

    // Теперь нашли 9 при учёте 7: излишек оприходует старший, не нашедший.
    expect("diffs" in count(9, "e4")).toBe(true);
    const over = s().disputes.find((d) => d.kind === "inventory_over")!;
    expect(s().resolveDispute(over.id, "written_off", "s2", "нет")).toBe(false);
    expect(s().resolveDispute(over.id, "accepted", "s1", "нашли")).toBe(false);
    expect(s().resolveDispute(over.id, "accepted", "s2", "нашли за стеллажом")).toBe(true);
    check("излишек оприходован");
    expect(s().boxes[0].lines).toEqual([{ productId: "p-a", qty: 9 }]);
    // Закрытие без правки учёта остаток не трогает.
    expect("diffs" in count(5, "e5")).toBe(true);
    const close = s().disputes.find((d) => !d.resolution)!;
    expect(s().resolveDispute(close.id, "returned", "s2")).toBe(true);
    check("закрыто без правки");
    expect(s().boxes[0].lines).toEqual([{ productId: "p-a", qty: 9 }]);
  });

  it("случайная смена склада: шаги в любом порядке, книга сходится всегда", () => {
    let shipped = 0;
    let writtenOff = 0;
    let adopted = 0;
    for (const start of [7, 11, 23, 42, 99]) {
      // Свой генератор с затравкой: падение повторяется один в один.
      let seed = start;
      const rnd = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31;
        // Младшие биты такого генератора ходят по кругу — берём старшие.
        return Math.floor((seed / 2 ** 31) * n);
      };
      const w = warehouse();
      const { s, check } = w;
      stock(w, "p-a", 20, C1);
      stock(w, "p-b", 10, C2);
      s().badgeLogin(badgeCode("s1"), "pack");
      const totes = [s().createBox(), s().createBox()];
      const targets = ["Тула", "Казань"];
      const packScan = () => {
        const ps = s().packSession;
        if (!ps) return "тары нет";
        const label = pendingLabel(ps);
        if (label) {
          s().packScanLabel(label);
          return "скан этикетки";
        }
        // Чаще товар из тары, иногда чужой код.
        const code = [A.barcode!, B.barcode!, "мусор"][rnd(10) < 9 ? rnd(2) : 2];
        s().packScanItem(code);
        return `скан ${code}`;
      };
      const steps: (() => string)[] = [
        () => {
          const p = rnd(2) ? "p-a" : "p-b";
          s().createRequest({ productId: p, qty: 1 + rnd(3), note: targets[rnd(2)] });
          return "заявка";
        },
        () => {
          const open = s().requests.filter((r) => r.status === "new" || r.status === "in_progress");
          const r = open[rnd(open.length)];
          if (!r) return "нечего собирать";
          const tote = rnd(4) ? (r.toteId ?? totes[rnd(2)].id) : undefined;
          s().startPicking(r.id);
          s().recordPick(r.id, r.productId, r.productId === "p-a" ? C1 : C2, tote);
          return `сборка ${r.productId} ${tote ? "в тару" : "без тары"}`;
        },
        () => {
          const r = s().requests.find((x) => x.status === "in_progress" && x.pickedQty);
          if (r) s().completeRequest(r.id, (r.pickedQty ?? 0) < r.qty);
          return "собрана";
        },
        () => {
          if (!s().packSession) s().packStart(totes[rnd(2)].barcode, `UK-OUT-${rnd(3)}`);
          return "тара открыта";
        },
        packScan,
        packScan,
        packScan,
        packScan,
        () => {
          if (rnd(3) === 0) s().packRejectPending();
          return "брак";
        },
        () => {
          if (rnd(3) === 0) s().packFinish();
          return "тара закрыта";
        },
        () => {
          const d = s().disputes.find((x) => !x.resolution);
          const res =
            d?.kind === "inventory_over"
              ? rnd(2)
                ? "accepted"
                : "returned"
              : rnd(3)
                ? "returned"
                : "written_off";
          if (d) s().resolveDispute(d.id, res, "s2", "решил");
          return `решение старшего: ${res}`;
        },
        () => {
          // Переложить найденное в другую тару: итог по товару не меняется.
          const d = s().disputes.find((x) => !x.resolution && x.kind !== "receive_overage");
          const to = s().boxes.find((b) => b.id !== d?.boxId && !b.sealed);
          if (!d || !to) return "нечего перекладывать";
          s().resolveDispute(d.id, "moved", "s2", undefined, { to: to.id });
          return "переложили";
        },
        () => {
          // Пересчёт тары на полке: то совпадает, то нет — от нуля до «в два раза больше».
          const shelf = s().boxes.filter((b) => b.address);
          const b = shelf[rnd(shelf.length)];
          if (!b) return "нечего считать";
          const had = b.lines.find((l) => l.productId === "p-a")?.qty ?? 0;
          const qty = rnd(3) === 0 ? had : rnd(2 * had + 2);
          s().countBox({
            boxId: b.id,
            lines: [{ productId: "p-a", qty }],
            staffId: "s1",
            at: 1,
            eventId: `e${rnd(1_000_000)}`,
          });
          return `пересчёт ${b.barcode}: ${qty} при учёте ${had}`;
        },
        () => {
          const done = s().requests.filter((r) => r.status === "done");
          const units = (s().outboundBoxes ?? []).filter((b) => !b.shipmentId).map((b) => b.code);
          if (done.length > 0)
            s().shipRequests(
              done.map((r) => r.id),
              { vehicle: "А1", units },
            );
          return "рейс";
        },
      ];
      for (let i = 0; i < 400; i++) {
        const what = steps[rnd(steps.length)]();
        check(`затравка ${start}, шаг ${i}: ${what}`);
      }
      shipped += s().outboundBoxes.filter((b) => b.shipmentId).length;
      writtenOff += s().disputes.filter((d) => d.resolution === "written_off").length;
      adopted += s().disputes.filter((d) => d.resolution === "accepted").length;
    }
    // Прогоны действительно дошли до упаковки, списаний и рейсов.
    expect(shipped).toBeGreaterThan(0);
    expect(writtenOff).toBeGreaterThan(0);
    // И до оприходования излишка по инвентаризации.
    expect(adopted).toBeGreaterThan(0);
  });
});
