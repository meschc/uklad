import { describe, expect, it } from "vitest";
import { create, type StateCreator } from "zustand";
import { createWorkstationSlice } from "../store/workstation.slice";
import { createDisputesSlice } from "../store/disputes.slice";
import type { DisputesSlice, EditorState, WorkstationSlice } from "../store/state";
import { badgeCode } from "../workstation";
import {
  boxesHolding,
  cancelledInTote,
  explainScan,
  packSummary,
  pickToteProblem,
  toteOrders,
  orderCount,
  orderNumber,
} from "../packing";
import type { Box, FulfillmentRequest, Product } from "../types";

const slice = createWorkstationSlice as unknown as StateCreator<
  EditorState,
  [],
  [],
  WorkstationSlice
>;

const disputes = createDisputesSlice as unknown as StateCreator<EditorState, [], [], DisputesSlice>;

const prod = (id: string, barcode: string) =>
  ({ id, sku: `SKU-${id}`, barcode, name: id }) as Product;
const req = (p: Partial<FulfillmentRequest> & { id: string }): FulfillmentRequest => ({
  productId: "p1",
  qty: 1,
  status: "done",
  createdAt: 0,
  updatedAt: 0,
  ...p,
});

function stand(lines: Box["lines"], requests: FulfillmentRequest[] = []) {
  const store = create<EditorState>()(
    (...a) =>
      ({
        ...slice(...a),
        ...disputes(...a),
        warehouse: { staff: [{ id: "s1", name: "Упаковщик", role: "" }] },
        products: [
          prod("p1", "4600000000017"),
          prod("p2", "4600000000024"),
          prod("p3", "4600000000031"),
        ],
        boxes: [{ id: "b1", barcode: "UK-BOX-000001", createdAt: 0, lines }],
        requests,
        receivingEvents: [],
        expectedShipments: [],
      }) as unknown as EditorState,
  );
  const s = () => store.getState();
  s().badgeLogin(badgeCode("s1"), "pack");
  expect(s().packStart("UK-BOX-000001", "UK-OUT-1")).toBeNull();
  /** Полный цикл одной штуки: скан товара → скан напечатанной этикетки. */
  const packOne = (code: string) => {
    const r = s().packScanItem(code);
    if (r.kind === "ok")
      expect(s().packScanLabel(s().packSession!.units.at(-1)!.labelCode)).toBe(true);
    return r.kind;
  };
  return { s, packOne, store };
}

describe("стол упаковки от тары", () => {
  it("двадцать одинаковых штук — двадцать сканов, двадцать первая лишняя", () => {
    const { s, packOne } = stand([{ productId: "p1", qty: 20 }]);
    for (let i = 0; i < 20; i++) expect(packOne("4600000000017")).toBe("ok");
    expect(packOne("4600000000017")).toBe("extra");
    s().packFinish();
    expect(s().boxes[0].lines).toEqual([]);
  });

  it("пока этикетка не отсканирована, следующий товар не берётся", () => {
    const { s } = stand([{ productId: "p1", qty: 2 }]);
    expect(s().packScanItem("4600000000017").kind).toBe("ok");
    expect(s().packScanItem("4600000000017").kind).toBe("label_pending");
    expect(s().packScanLabel("UK-LBL-ЧУЖАЯ")).toBe(false);
  });

  it("товар не из тары и брак уходят в отказы, брак и недостача остаются в таре", () => {
    const { s, packOne } = stand([{ productId: "p1", qty: 3 }]);
    expect(packOne("4600000000024")).toBe("not_in_tote");
    packOne("4600000000017");
    s().packScanItem("4600000000017");
    s().packRejectPending();
    s().packFinish();
    // Одна упакована, одна брак, третья не дошла до стола. Брак не исчезает
    // из учёта: он в таре, пока старший его не спишет.
    expect(s().boxes[0].lines).toEqual([{ productId: "p1", qty: 2 }]);
    expect(s().disputes.map((d) => [d.kind, d.productId, d.qty])).toContainEqual([
      "not_packable",
      "p1",
      1,
    ]);
    const types = s().staffEvents.map((e) => e.type);
    expect(types).toContain("pack_reject");
    expect(types).toContain("pack_error");
  });

  it("ошибка скана и недостача сами становятся спорным для старшего", () => {
    const { s, packOne } = stand([{ productId: "p1", qty: 3 }]);
    packOne("4600000000024");
    s().packScanItem("4600000000024");
    packOne("4600000000017");
    s().packFinish();

    const found = s().disputes.map((d) => [d.kind, d.productId, d.qty, d.raisedBy]);
    // Лишний скан одного и того же — одна находка с количеством 2; недостача —
    // то, что осталось в таре.
    expect(found).toContainEqual(["not_in_tote", "p2", 2, "s1"]);
    expect(found).toContainEqual(["shortage", "p1", 2, "s1"]);
    expect(s().disputes.every((d) => d.toteCode === "UK-BOX-000001" && !d.resolution)).toBe(true);
  });

  it("несколько заказов в одной таре: штука находит свой, заказ закрывается своей этикеткой", () => {
    const requests = [
      req({ id: "r1", note: "Коледино", productId: "p1", qty: 1 }),
      req({ id: "r2", note: "Коледино", productId: "p2", qty: 1 }),
      req({ id: "r3", note: "Подольск", productId: "p1", qty: 1 }),
    ];
    const { s, packOne } = stand(
      [
        { productId: "p1", qty: 2 },
        { productId: "p2", qty: 1 },
      ],
      requests,
    );
    expect(toteOrders(requests, s().boxes[0]).map((o) => o.units)).toEqual([2, 1]);
    packOne("4600000000017");
    packOne("4600000000024");
    // Заказ из двух штук собран — ждём этикетку заказа, товар не берётся.
    const label = s().packSession!.orderLabels[0];
    expect(label?.orderId).toBe("r1");
    expect(s().packScanItem("4600000000017").kind).toBe("label_pending");
    expect(s().packScanLabel(label.labelCode)).toBe(true);
    packOne("4600000000017");
    s().packFinish();
    expect(s().requests.every((r) => r.packedAt)).toBe(true);
  });

  it("два заказа площадки на один пункт — две посылки, а не одна", () => {
    const requests = [
      req({ id: "a1", note: "ПВЗ Ленина 1", source: "ozon", externalId: "111", productId: "p1" }),
      req({ id: "a2", note: "ПВЗ Ленина 1", source: "ozon", externalId: "111", productId: "p2" }),
      req({ id: "b1", note: "ПВЗ Ленина 1", source: "ozon", externalId: "222", productId: "p1" }),
    ];
    const { s } = stand(
      [
        { productId: "p1", qty: 2 },
        { productId: "p2", qty: 1 },
      ],
      requests,
    );
    expect(toteOrders(requests, s().boxes[0]).map((o) => o.requestIds)).toEqual([
      ["a1", "a2"],
      ["b1"],
    ]);
  });

  it("заказ, который тара не покрывает целиком, в неё не попадает", () => {
    const requests = [req({ id: "r1", note: "Тула", productId: "p1", qty: 5 })];
    const { s } = stand([{ productId: "p1", qty: 2 }], requests);
    expect(toteOrders(requests, s().boxes[0])).toEqual([]);
  });

  it("тара закрывает только заказы, собранные в неё, даже если товар тот же", () => {
    const { s } = stand([{ productId: "p1", qty: 3 }], []);
    const tote = s().boxes[0];
    const requests = [
      // Казань собрана в другую тару: тот же товар, но это не её заказ.
      req({ id: "kzn", note: "Казань", productId: "p1", qty: 2, toteId: "box-other" }),
      req({ id: "tula", note: "Тула", productId: "p1", qty: 3, toteId: tote.id }),
    ];
    expect(toteOrders(requests, tote).map((o) => o.requestIds)).toEqual([["tula"]]);
  });
});

describe("тара посылок (FBS)", () => {
  it("короб не выбирают: каждый заказ площадки — своя посылка по своей этикетке", () => {
    const { s, packOne } = stand(
      [
        { productId: "p1", qty: 2 },
        { productId: "p2", qty: 1 },
      ],
      [
        req({ id: "a", note: "Коледино", productId: "p1", toteId: "b1", externalId: "1" }),
        req({ id: "b", note: "Коледино", productId: "p1", toteId: "b1", externalId: "2" }),
        req({ id: "b2", note: "Коледино", productId: "p2", toteId: "b1", externalId: "2" }),
      ],
    );
    expect(s().packSession!.targetCode).toBe("");
    packOne("4600000000017");
    packOne("4600000000017");
    packOne("4600000000024");
    const orderLabel = s().packSession!.orderLabels[0];
    expect(s().packScanLabel(orderLabel.labelCode)).toBe(true);
    const facts = s().packFinish()!;
    expect(facts).toHaveLength(2);
    const out = s().outboundBoxes!;
    expect(out.map((b) => b.requestIds)).toEqual([["a"], ["b", "b2"]]);
    expect(out[1].code).toBe(orderLabel.labelCode);
    expect(out[0].code.startsWith("UK-LBL-")).toBe(true);
    expect(s().boxes[0].lines).toEqual([]);
    expect(s().requests.every((r) => r.packedAt)).toBe(true);
  });
});

describe("сервер принимает то, что пакует стол", () => {
  // Сервер сверяет этикетки с заказом сам (`cabinet/deskPack.js`): честная
  // упаковка стола должна проходить его проверку без единой пометки.
  it("посылки тары FBS: этикетки штук и заказа, закрытие — без отказов", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const server = require("../../../server/api/src/cabinet/deskPack.js") as {
      applyPackEvent: (d: unknown, b: unknown, who: string) => { data?: unknown; flag?: string };
      applyPackDone: (d: unknown, b: unknown, who: string) => { data?: unknown; flag?: string };
    };
    const requests = [
      req({ id: "a", note: "Коледино", productId: "p1", toteId: "b1", externalId: "1" }),
      req({ id: "b", note: "Коледино", productId: "p1", toteId: "b1", externalId: "2" }),
      req({ id: "b2", note: "Коледино", productId: "p2", toteId: "b1", externalId: "2" }),
    ];
    const lines = [
      { productId: "p1", qty: 2 },
      { productId: "p2", qty: 1 },
    ];
    const { s, packOne } = stand(lines, requests);
    let data: unknown = {
      products: s().products,
      boxes: s().boxes,
      requests,
      outboundBoxes: [],
      disputes: [],
      staffEvents: [],
    };
    packOne("4600000000017");
    packOne("4600000000017");
    packOne("4600000000024");
    expect(s().packScanLabel(s().packSession!.orderLabels[0].labelCode)).toBe(true);
    for (const e of s().staffEvents.filter((x) => x.type.startsWith("pack_"))) {
      const body = { ...e, eventId: e.id, toteId: "b1" };
      const r = server.applyPackEvent(data, body, "s1");
      expect(r.flag).toBeUndefined();
      data = r.data;
    }
    for (const f of s().packFinish()!) {
      const r = server.applyPackDone(data, f, "s1");
      expect(r.flag).toBeUndefined();
      data = r.data;
    }
    const after = data as { requests: FulfillmentRequest[] };
    expect(after.requests.every((r) => r.packedAt)).toBe(true);
  });

  it("отмена последней штуки: снова в таре, этикетки не в счёт, сервер принимает", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const server = require("../../../server/api/src/cabinet/deskPack.js") as {
      applyPackEvent: (d: unknown, b: unknown, who: string) => { data?: unknown; flag?: string };
      applyPackDone: (d: unknown, b: unknown, who: string) => { data?: unknown; flag?: string };
    };
    const requests = [
      req({ id: "b", note: "Коледино", productId: "p1", toteId: "b1", externalId: "2" }),
      req({ id: "b2", note: "Коледино", productId: "p2", toteId: "b1", externalId: "2" }),
    ];
    const { s, packOne } = stand(
      [
        { productId: "p1", qty: 1 },
        { productId: "p2", qty: 1 },
      ],
      requests,
    );
    let data: unknown = {
      products: s().products,
      boxes: s().boxes,
      requests,
      outboundBoxes: [],
      disputes: [],
      staffEvents: [],
    };
    packOne("4600000000017");
    packOne("4600000000024");
    expect(s().packScanLabel(s().packSession!.orderLabels[0].labelCode)).toBe(true);
    // Самокат упаковали не тот: отменяем — заказ снова не собран.
    expect(s().packUndoLast()).toBe(true);
    expect(s().packSession!.units).toHaveLength(1);
    expect(s().packSession!.orderLabels).toEqual([]);
    expect(s().staffEvents.filter((e) => e.type === "pack_undo")).toHaveLength(2);
    // Тот же товар снова: новая этикетка штуки и та же этикетка заказа.
    packOne("4600000000024");
    expect(s().packScanLabel(s().packSession!.orderLabels[0].labelCode)).toBe(true);
    for (const e of s().staffEvents.filter((x) => x.type.startsWith("pack_"))) {
      const r = server.applyPackEvent(data, { ...e, eventId: e.id, toteId: "b1" }, "s1");
      expect(r.flag).toBeUndefined();
      data = r.data;
    }
    for (const f of s().packFinish()!) {
      const r = server.applyPackDone(data, f, "s1");
      expect(r.flag).toBeUndefined();
      data = r.data;
    }
    expect(s().boxes[0].lines).toEqual([]);
    // Отменять больше нечего: сессия закрыта.
    expect(s().packUndoLast()).toBe(false);
  });

  it("тару на приёмке стол упаковать не даёт", () => {
    const store = stand([{ productId: "p1", qty: 1 }]);
    store.s().packFinish();
    store.store.setState({
      expectedShipments: [
        {
          id: "sh1",
          status: "receiving",
          lines: [{ id: "l1", productId: "p1", expectedQty: 1, receivedQty: 1 }],
        },
      ] as unknown as EditorState["expectedShipments"],
      receivingEvents: [
        {
          id: "e1",
          productId: "p1",
          qty: 1,
          boxId: "b1",
          timestamp: 0,
          expectedShipmentLineId: "l1",
        },
      ],
    });
    expect(store.s().packStart("UK-BOX-000001", "UK-OUT-1")).toBe("ws.tote.receiving");
  });
});

describe("заказ в двух тарах", () => {
  const split = () => {
    const st = stand(
      [{ productId: "p1", qty: 1 }],
      [
        req({ id: "a", productId: "p1", toteId: "b1", externalId: "7", source: "ozon" }),
        req({ id: "b", productId: "p2", toteId: "b2", externalId: "7", source: "ozon" }),
      ],
    );
    st.store.setState({
      boxes: [
        ...st.s().boxes,
        { id: "b2", barcode: "UK-BOX-2", createdAt: 0, lines: [{ productId: "p2", qty: 1 }] },
      ],
    });
    return st;
  };

  it("половину заказа не пакуют: экран называет вторую тару", () => {
    const { s } = split();
    expect(s().packScanItem("4600000000017")).toMatchObject({ kind: "held", rest: ["UK-BOX-2"] });
    s().packFinish();
    // Штука осталась в таре и ждёт вторую часть: это не недостача.
    expect(s().disputes).toEqual([]);
    expect(s().boxes[0].lines).toEqual([{ productId: "p1", qty: 1 }]);
    expect(s().requests.some((r) => r.packedAt)).toBe(false);
  });

  it("вторая тара пересыпается, и заказ уходит одной посылкой", () => {
    const { s, packOne } = split();
    s().packScanItem("4600000000017");
    expect(s().packMergeTote("UK-BOX-2")).toMatchObject({ fromId: "b2" });
    expect(s().boxes.find((b) => b.id === "b2")!.lines).toEqual([]);
    expect(s().requests.map((r) => r.toteId)).toEqual(["b1", "b1"]);
    expect(packOne("4600000000017")).toBe("ok");
    expect(packOne("4600000000024")).toBe("ok");
    const label = s().packSession!.orderLabels[0];
    expect(s().packScanLabel(label.labelCode)).toBe(true);
    expect(s().packFinish()).toHaveLength(1);
    expect(s().outboundBoxes!.map((o) => o.requestIds)).toEqual([["a", "b"]]);
    expect(s().staffEvents.some((e) => e.type === "pack_merge")).toBe(true);
  });

  it("тару с чужим заказом упаковщик не пересыпает", () => {
    const { s, store } = split();
    store.setState({
      requests: [
        ...s().requests,
        req({ id: "c", productId: "p2", toteId: "b2", externalId: "8", source: "ozon" }),
      ],
    });
    expect(s().packMergeTote("UK-BOX-2")).toEqual({ problem: "mixed" });
  });
});

describe("заказ отменили после сборки", () => {
  const lines = [
    { productId: "p1", qty: 1 },
    { productId: "p2", qty: 1 },
  ];
  const requests = () => [
    req({ id: "live", note: "Тула", productId: "p1", toteId: "b1" }),
    req({ id: "gone", note: "Тула", productId: "p2", toteId: "b1", status: "cancelled" }),
  ];

  it("штуку отменённого не пакуют и не пишут в недостачу: она остаётся в таре", () => {
    const { s, packOne } = stand(lines, requests());
    expect(packOne("4600000000017")).toBe("ok");
    const r = s().packScanItem("4600000000024");
    expect(r).toMatchObject({ kind: "cancelled", orderId: "gone" });
    s().packFinish();
    // Старшему — «лишнее в таре», не недостача: товар есть, его вернут на полку.
    expect(s().disputes.map((d) => [d.kind, d.productId])).toEqual([["extra", "p2"]]);
    expect(s().outboundBoxes?.[0].lines).toEqual([{ productId: "p1", qty: 1 }]);
    expect(s().boxes[0].lines).toEqual([{ productId: "p2", qty: 1 }]);
  });

  it("несканированная штука отменённого заказа тоже не недостача", () => {
    const { s, packOne } = stand(lines, requests());
    packOne("4600000000017");
    s().packFinish();
    expect(s().disputes.filter((d) => d.kind === "shortage")).toEqual([]);
  });

  it("отменили, пока паковали: упакованное для него в короб не идёт", () => {
    const { s, packOne, store } = stand(lines, [
      req({ id: "live", note: "Тула", productId: "p1", toteId: "b1" }),
      req({ id: "gone", note: "Тула", productId: "p2", toteId: "b1", externalId: "9" }),
    ]);
    packOne("4600000000017");
    packOne("4600000000024");
    store.setState({
      requests: s().requests.map((r) => (r.id === "gone" ? { ...r, status: "cancelled" } : r)),
    });
    s().packFinish();
    expect(s().outboundBoxes?.[0].lines).toEqual([{ productId: "p1", qty: 1 }]);
    expect(s().boxes[0].lines).toEqual([{ productId: "p2", qty: 1 }]);
    expect(s().disputes.filter((d) => d.kind === "shortage")).toEqual([]);
  });
});

describe("товар не из этой тары", () => {
  it("упаковщик видит, в какой таре товар числится по учёту", () => {
    const boxes: Box[] = [
      { id: "b1", barcode: "UK-BOX-000001", createdAt: 0, lines: [{ productId: "p1", qty: 1 }] },
      { id: "b2", barcode: "UK-BOX-000002", createdAt: 0, lines: [{ productId: "p2", qty: 3 }] },
      { id: "b3", barcode: "UK-BOX-000003", createdAt: 0, lines: [{ productId: "p2", qty: 0 }] },
    ];
    expect(boxesHolding(boxes, "p2", "b1")).toEqual(["UK-BOX-000002"]);
    expect(boxesHolding(boxes, "p3", "b1")).toEqual([]);
  });
});

describe("защита от ошибок упаковщика", () => {
  // Обход столов 15.11: «Этикетка не из этой тары» ловилась, но в «Ошибки» не шла.
  it("не та этикетка — в счётчике ошибок, а товар в таре не тронут", () => {
    const { s } = stand([{ productId: "p1", qty: 2 }]);
    s().packScanItem("4600000000017");
    s().packLabelMistake("UK-LBL-CHUZHAYA");
    const sum = packSummary(s().packSession!, s().boxes[0]);
    expect(sum.errors).toBe(1);
    expect(sum.shortage).toBe(1);
  });

  it("называет, что именно перепутано вместо напечатанной этикетки", () => {
    const { s, packOne } = stand([{ productId: "p1", qty: 3 }]);
    packOne("4600000000017");
    const used = s().packSession!.units[0].labelCode;
    s().packScanItem("4600000000017");
    const why = (code: string) => explainScan(s().packSession!, s().boxes[0], s().products, code);
    expect(why(used)).toBe("label_used");
    expect(why("UK-LBL-ЧУЖАЯ-001")).toBe("label_foreign");
    expect(why("UK-BOX-000001")).toBe("tote_code");
    expect(why("UK-OUT-1")).toBe("tote_code");
    expect(why("4600000000017")).toBe("product_not_label");
    expect(why(s().packSession!.units.at(-1)!.labelCode)).toBeNull();
  });

  it("этикетка, отсканированная вместо товара, — не товар", () => {
    const { s, packOne } = stand([{ productId: "p1", qty: 2 }]);
    packOne("4600000000017");
    const used = s().packSession!.units[0].labelCode;
    expect(explainScan(s().packSession!, s().boxes[0], s().products, used)).toBe("label_not_item");
    expect(explainScan(s().packSession!, s().boxes[0], s().products, "4600000000017")).toBeNull();
  });
});

describe("тара сборки", () => {
  const products = [
    { id: "pA", partnerId: "A" },
    { id: "pA2", partnerId: "A" },
    { id: "pB", partnerId: "B" },
  ] as Product[];
  const tote = (lines: Box["lines"], patch: Partial<Box> = {}) =>
    ({ id: "t1", barcode: "UK-BOX-7", createdAt: 0, lines, ...patch }) as Box;
  const req = (id: string, productId: string, note: string, patch = {}) =>
    ({
      id,
      productId,
      qty: 1,
      note,
      status: "in_progress",
      createdAt: 0,
      ...patch,
    }) as FulfillmentRequest;

  it("пустая тара подходит любой заявке, короб на полке и невскрытое место — нет", () => {
    const r = req("r1", "pA", "Тула");
    expect(pickToteProblem({ tote: tote([]), request: r, requests: [r], products })).toBeNull();
    expect(
      pickToteProblem({
        tote: tote([], { address: { floorId: "f", rowId: "r", section: 1, shelf: 1 } as never }),
        request: r,
        requests: [r],
        products,
      }),
    ).toBe("tote_placed");
    expect(
      pickToteProblem({ tote: tote([], { sealed: true }), request: r, requests: [r], products }),
    ).toBe("tote_sealed");
  });

  it("короб с товаром без открытых заявок — не тара сборки", () => {
    const r = req("r1", "pA", "Тула");
    const t = tote([{ productId: "pA", qty: 3 }]);
    expect(pickToteProblem({ tote: t, request: r, requests: [r], products })).toBe("tote_busy");
    // Заявки с этой тарой уже упакованы или уехали — их товар не «собирается».
    const packed = req("r0", "pA", "Тула", { toteId: "t1", packedAt: 5 });
    const gone = req("r2", "pA", "Тула", { toteId: "t1", status: "shipped" });
    expect(pickToteProblem({ tote: t, request: r, requests: [r, packed, gone], products })).toBe(
      "tote_busy",
    );
  });

  it("в одной таре — один продавец и одно назначение", () => {
    const inTote = req("r0", "pA", "Тула", { pickedQty: 1, toteId: "t1" });
    const t = tote([{ productId: "pA", qty: 1 }]);
    const sameAll = req("r1", "pA2", "Тула");
    const otherSeller = req("r2", "pB", "Тула");
    const otherTarget = req("r3", "pA2", "Самара");
    const all = [inTote, sameAll, otherSeller, otherTarget];
    expect(pickToteProblem({ tote: t, request: sameAll, requests: all, products })).toBeNull();
    expect(pickToteProblem({ tote: t, request: otherSeller, requests: all, products })).toBe(
      "tote_other_seller",
    );
    expect(pickToteProblem({ tote: t, request: otherTarget, requests: all, products })).toBe(
      "tote_other_target",
    );
  });

  it("начатая заявка — только в свою тару, даже пустая другая не подходит", () => {
    const started = req("r1", "pA", "Тула", { pickedQty: 1, toteId: "own" });
    const empty = tote([]);
    expect(pickToteProblem({ tote: empty, request: started, requests: [started], products })).toBe(
      "tote_started",
    );
    const own = tote([{ productId: "pA", qty: 1 }], { id: "own" });
    expect(
      pickToteProblem({ tote: own, request: started, requests: [started], products }),
    ).toBeNull();
    // Начали без тары (старые данные) — любая тара отвергается, решает старший.
    const lost = req("r2", "pA", "Тула", { pickedQty: 2 });
    expect(pickToteProblem({ tote: empty, request: lost, requests: [lost], products })).toBe(
      "tote_started",
    );
  });
});

describe("cancelledInTote", () => {
  it("отменили на середине сборки: в таре ждём собранное, а не заказанное", () => {
    const box = {
      id: "b1",
      barcode: "UK-BOX-1",
      createdAt: 0,
      lines: [{ productId: "p1", qty: 1 }],
    };
    const r = {
      id: "r1",
      productId: "p1",
      qty: 3,
      pickedQty: 1,
      toteId: "b1",
      status: "cancelled",
      createdAt: 0,
      updatedAt: 0,
    } as FulfillmentRequest;
    expect(cancelledInTote([r], box)[0].need.get("p1")).toBe(1);
  });
});

describe("сколько заказов в заявках", () => {
  // Прогон FBS 04.12, п. 9: заказ Ozon из двух строк считался «заявок: 2».
  it("две строки одного заказа площадки — один заказ, заявки без номера — каждая своя", () => {
    const r = (id: string, externalId?: string) =>
      ({ id, productId: "p", qty: 1, status: "done", source: "ozon", externalId }) as never;
    expect(orderCount([r("a", "OZ-1"), r("b", " oz-1 "), r("c", "OZ-2")])).toBe(2);
    expect(orderCount([r("d"), r("e")])).toBe(2);
  });
});

describe("номер заказа на упаковке", () => {
  // Прогон FBS 04.12, п. 9: упаковка показывала хвост id «3997_0», а не номер Ozon.
  it("у заказа площадки — номер площадки, без номера — null", () => {
    const reqs = [
      { id: "req-ozon-3997_0", externalId: " 0123456789-0001-1 " },
      { id: "req-manual" },
    ] as never[];
    expect(orderNumber(reqs, "req-ozon-3997_0")).toBe("0123456789-0001-1");
    expect(orderNumber(reqs, "req-manual")).toBeNull();
  });
});
