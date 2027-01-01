import { nowMs, uid } from "../utils";
import { generateBoxBarcode, generatePalletBarcode, labelNumber } from "../barcode";
import { EMPTY_RECEIVING, resumeProgress } from "../receiving";
import { mergeCargo } from "../cargo";
import { planRecvUndo, takeOut } from "../recvUndo";
import { defectDisputeId, noMarkDisputeId, overageDisputeId, overReceived } from "../disputes";
import type { Box, Dispute, ExpectedShipment, OutboundBox, Pallet, ReceivingEvent } from "../types";
import type { EditorState, FulfillmentSlice, SliceCreator } from "./state";

/** Грузовое место `place` остаётся без посылок, когда вскрывают `parcel`. */
const emptied = (s: EditorState, parcel: OutboundBox, place: OutboundBox): boolean =>
  !!parcel.sortCode &&
  place.sortCode === parcel.sortCode &&
  !s.outboundBoxes.some(
    (b) => !b.place && !b.shipmentId && b.id !== parcel.id && b.sortCode === parcel.sortCode,
  );

/**
 * Приёмка: ожидаемые поставки, факты приёмки, коробки и паллеты.
 *
 * Главный принцип (уточнён пользователем): приёмка — это СВЕРКА факта с
 * ожиданием, а не поштучное сканирование. Сканируется одна единица, чтобы
 * опознать артикул; количество вводится руками и сверяется с остатком строки
 * поставки. Расхождение не блокирует приёмку, но и не проваливается молча —
 * оператор либо пересчитывает, либо явно записывает недостачу/перестачу.
 */
export const createFulfillmentSlice: SliceCreator<FulfillmentSlice> = (set, get) => ({
  expectedShipments: [],
  receivingEvents: [],
  boxes: [],
  pallets: [],
  boxSeq: 0,
  palletSeq: 0,

  createExpectedShipment: (source, lines, title, opts) => {
    const shipment: ExpectedShipment = {
      id: uid("ship"),
      source,
      title: title?.trim() || undefined,
      createdAt: nowMs(),
      status: "pending",
      crossDock: opts?.crossDock || undefined,
      lines: lines
        .filter((l) => l.productId && l.expectedQty > 0)
        .map((l) => ({
          id: uid("shipline"),
          productId: l.productId,
          expectedQty: Math.round(l.expectedQty),
          receivedQty: 0,
        })),
    };
    set((s) => ({ expectedShipments: [shipment, ...s.expectedShipments] }));
    return shipment.id;
  },

  setShipmentStatus: (id, status) =>
    set((s) => ({
      expectedShipments: s.expectedShipments.map((sh) => (sh.id === id ? { ...sh, status } : sh)),
    })),

  setCrossDock: (id, on) =>
    set((s) => ({
      expectedShipments: s.expectedShipments.map((sh) =>
        sh.id === id ? { ...sh, crossDock: on || undefined } : sh,
      ),
    })),

  closeShipment: (id) =>
    set((s) => ({
      expectedShipments: s.expectedShipments.map((sh) =>
        sh.id === id ? { ...sh, status: "closed", closedAt: nowMs() } : sh,
      ),
    })),

  /**
   * Один подтверждённый факт приёмки. Пишем три вещи разом, одним `set`:
   * строку в коробку, прирост `receivedQty` у строки поставки и событие. Иначе
   * отмена откатывала бы приёмку по частям, а метрики дашборда ловили бы
   * промежуточное состояние.
   */
  receiveProduct: (input) => {
    const { productId, qty, boxId, shipmentId, lineId, staffId, discrepancy, defect } = input;
    const n = Math.max(1, Math.round(qty));
    const event: ReceivingEvent = {
      id: uid("recv"),
      productId,
      qty: n,
      boxId,
      staffId,
      timestamp: nowMs(),
      expectedShipmentLineId: lineId,
      discrepancy,
    };

    // Лишнее сверх заявленной строки — сразу спорным старшему и в карантин
    // (`heldQty`): то же, что делает сервер за столом приёмки. Принятое без
    // строки поставки склад заводит сам и в карантин не берёт.
    const line = get()
      .expectedShipments.find((sh) => sh.id === shipmentId)
      ?.lines.find((l) => l.id === lineId && l.productId === productId);
    const over = line ? overReceived(line, n) : 0;
    const held = (kind: Dispute["kind"], id: string, count: number): Dispute => ({
      id,
      kind,
      boxId,
      toteCode: get().boxes.find((b) => b.id === boxId)?.barcode,
      productId,
      qty: count,
      ...(kind === "receive_overage" ? { lineId } : {}),
      raisedBy: staffId ?? "manager",
      raisedAt: event.timestamp,
    });
    const hold: Dispute[] = over ? [held("receive_overage", overageDisputeId(event.id), over)] : [];
    // Брак — спорным «брак» старшему: штуки на учёте в таре, но в работу не
    // идут, пока он не решит (`heldQty`). То же заводит сервер (`deskReceive.js`).
    if (defect) hold.push(held("not_packable", defectDisputeId(event.id), n));
    // Штуки без кода ЧЗ — спорным «Нет кода ЧЗ», тоже в карантин (Кирилл 05.12).
    const unmarked = Math.min(n, Math.max(0, Math.round(input.unmarked ?? 0)));
    if (!defect && unmarked > 0) hold.push(held("no_mark", noMarkDisputeId(event.id), unmarked));

    set((s) => ({
      ...(hold.length ? { disputes: [...(s.disputes ?? []), ...hold] } : {}),
      boxes: s.boxes.map((b) => {
        if (b.id !== boxId) return b;
        const idx = b.lines.findIndex((l) => l.productId === productId);
        const lines =
          idx >= 0
            ? b.lines.map((l, i) => (i === idx ? { ...l, qty: l.qty + n } : l))
            : [...b.lines, { productId, qty: n }];
        return { ...b, lines };
      }),
      expectedShipments: s.expectedShipments.map((sh) => {
        if (sh.id !== shipmentId) return sh;
        return {
          ...sh,
          // Поставка, по которой начали принимать, переходит в «идёт приёмка».
          status: sh.status === "pending" ? "receiving" : sh.status,
          lines: sh.lines.map((l) =>
            l.id === lineId ? { ...l, receivedQty: l.receivedQty + n } : l,
          ),
        };
      }),
      receivingEvents: [...s.receivingEvents, event],
    }));

    return event.id;
  },

  undoReceive: (scanId, by) => {
    const res = planRecvUndo(get(), scanId, by);
    if (!res.ok) return { problem: res.problem };
    const { scan, box, shipmentId } = res.plan;
    const id = uid("recv");
    const at = nowMs();
    set((s) => ({
      boxes: s.boxes.map((b) =>
        b.id === box.id
          ? {
              ...b,
              lines: takeOut(b.lines, scan.productId, scan.qty),
            }
          : b,
      ),
      expectedShipments: s.expectedShipments.map((sh) =>
        sh.id === shipmentId
          ? {
              ...sh,
              lines: sh.lines.map((l) =>
                l.id === scan.expectedShipmentLineId
                  ? { ...l, receivedQty: Math.max(0, l.receivedQty - scan.qty) }
                  : l,
              ),
            }
          : sh,
      ),
      receivingEvents: [
        ...s.receivingEvents,
        {
          id,
          undoes: scan.id,
          productId: scan.productId,
          qty: scan.qty,
          boxId: box.id,
          staffId: by,
          timestamp: at,
        },
      ],
      receiving: { ...s.receiving, received: Math.max(0, s.receiving.received - scan.qty) },
    }));
    return { id, at };
  },

  createBox: (given) => {
    const seq = given ? Math.max(get().boxSeq, labelNumber(given.barcode) ?? 0) : get().boxSeq + 1;
    const box: Box = {
      id: given?.id ?? uid("box"),
      barcode: given?.barcode ?? generateBoxBarcode(seq),
      createdAt: nowMs(),
      ...(given ? { printedAt: nowMs(), printCount: 1 } : {}),
      lines: [],
    };
    set((s) => ({ boxes: [...s.boxes, box], boxSeq: seq }));
    return box;
  },

  markLabelsPrinted: (kind, codes) => {
    const set1 = new Set(codes);
    const now = nowMs();
    const mark = <T extends { barcode: string; printCount?: number }>(x: T): T =>
      set1.has(x.barcode) ? { ...x, printedAt: now, printCount: (x.printCount ?? 0) + 1 } : x;
    set((s) => (kind === "box" ? { boxes: s.boxes.map(mark) } : { pallets: s.pallets.map(mark) }));
  },

  openParcel: (outboundId, toteId) =>
    set((s) => {
      const parcel = s.outboundBoxes.find((b) => b.id === outboundId && !b.shipmentId);
      if (!parcel) return {};
      return {
        // Товар — в тару одной записью: посылки больше нет, остаток в таре.
        boxes: s.boxes.map((b) =>
          b.id === toteId ? { ...b, lines: parcel.lines.map((l) => ({ ...l })) } : b,
        ),
        // Посылка была на закрытом месте сортировки последней: ярлыки грузовых
        // мест без посылок звали бы грузить пустоту — место снова свободно.
        outboundBoxes: s.outboundBoxes.filter(
          (b) => b.id !== outboundId && !(b.place && !b.shipmentId && emptied(s, parcel, b)),
        ),
        // В посылке был и живой заказ: он не должен зависнуть упакованным без
        // посылки. Заявки посылки возвращаются в тару неупакованными: живую
        // пакуют заново, отменённую стол упаковки не даст упаковать
        // (`cancelledInTote`). Целиком отменённую не трогаем — тару ставят на полку.
        ...(parcel.requestIds.some((id) =>
          s.requests.some((r) => r.id === id && r.status !== "cancelled"),
        )
          ? {
              requests: s.requests.map((r) =>
                parcel.requestIds.includes(r.id)
                  ? { ...r, packedAt: undefined, packedBy: undefined, toteId, updatedAt: nowMs() }
                  : r,
              ),
            }
          : {}),
      };
    }),

  placeBox: (boxId, addr) =>
    set((s) => ({
      boxes: s.boxes.map((b) => (b.id === boxId ? { ...b, address: addr } : b)),
    })),

  createPallet: () => {
    const seq = get().palletSeq + 1;
    const pallet: Pallet = {
      id: uid("plt"),
      barcode: generatePalletBarcode(seq),
      createdAt: nowMs(),
      boxIds: [],
    };
    set((s) => ({ pallets: [...s.pallets, pallet], palletSeq: seq }));
    return pallet;
  },

  /**
   * Места заводятся одним `set`: паллеты, короба и отметка в поставке. По
   * частям отмена оставила бы поставку с принятыми местами, которых нет.
   */
  acceptCargo: ({
    shipmentId,
    pallets,
    boxes,
    declaredPallets,
    declaredBoxes,
    staffId,
    made,
    at,
  }) => {
    const now = at ?? nowMs();
    const nP = made ? made.pallets.length : Math.max(0, Math.round(pallets) || 0);
    const nB = made ? made.boxes.length : Math.max(0, Math.round(boxes) || 0);
    let pSeq = get().palletSeq;
    let bSeq = get().boxSeq;
    // Номер с сервера: свой счётчик догоняет его, чтобы следующая тара не
    // получила уже выданный код.
    const take = (code: string, seq: number) => Math.max(seq, labelNumber(code) ?? 0);
    const newPallets: Pallet[] = Array.from({ length: nP }, (_, i) => {
      const given = made?.pallets[i];
      const barcode = given ? given.barcode : generatePalletBarcode(++pSeq);
      if (given) pSeq = take(barcode, pSeq);
      return {
        id: given?.id ?? uid("plt"),
        barcode,
        createdAt: now,
        boxIds: [],
        sealed: true,
        shipmentId,
      };
    });
    const newBoxes: Box[] = Array.from({ length: nB }, (_, i) => {
      const given = made?.boxes[i];
      const barcode = given ? given.barcode : generateBoxBarcode(++bSeq);
      if (given) bSeq = take(barcode, bSeq);
      return {
        id: given?.id ?? uid("box"),
        barcode,
        createdAt: now,
        lines: [],
        sealed: true,
        shipmentId,
      };
    });
    const intake = {
      declaredPallets:
        declaredPallets == null ? undefined : Math.max(0, Math.round(declaredPallets)),
      declaredBoxes: declaredBoxes == null ? undefined : Math.max(0, Math.round(declaredBoxes)),
      pallets: nP,
      boxes: nB,
      at: now,
      staffId: staffId || undefined,
    };
    set((s) => ({
      pallets: [...s.pallets, ...newPallets],
      boxes: [...s.boxes, ...newBoxes],
      palletSeq: pSeq,
      boxSeq: bSeq,
      expectedShipments: s.expectedShipments.map((sh) =>
        sh.id === shipmentId
          ? {
              ...sh,
              status: sh.status === "pending" ? "receiving" : sh.status,
              cargo: mergeCargo(sh.cargo, intake),
            }
          : sh,
      ),
    }));
    return { palletIds: newPallets.map((p) => p.id), boxIds: newBoxes.map((b) => b.id) };
  },

  openUnit: (id) =>
    set((s) => ({
      pallets: s.pallets.map((p) => (p.id === id && p.sealed ? { ...p, sealed: undefined } : p)),
      boxes: s.boxes.map((b) => (b.id === id && b.sealed ? { ...b, sealed: undefined } : b)),
    })),

  attachBoxToPallet: (boxId, palletId) =>
    set((s) => ({
      boxes: s.boxes.map((b) => (b.id === boxId ? { ...b, palletId } : b)),
      pallets: s.pallets.map((p) => {
        if (p.id !== palletId) return p;
        return p.boxIds.includes(boxId) ? p : { ...p, boxIds: [...p.boxIds, boxId] };
      }),
    })),

  /**
   * Снять товар с коробки при сборке. Занятость должна уменьшаться так же
   * честно, как росла при приёмке: опустевшая строка удаляется, и пустая
   * коробка перестаёт занимать ячейку в `buildOccupancy` (см. 2.1).
   */
  removeFromBox: (boxId, productId, qty) => {
    const box = get().boxes.find((b) => b.id === boxId);
    const line = box?.lines.find((l) => l.productId === productId);
    if (!line) return 0;
    const take = Math.min(line.qty, Math.max(1, Math.round(qty)));
    set((s) => ({
      boxes: s.boxes.map((b) => {
        if (b.id !== boxId) return b;
        return {
          ...b,
          lines: b.lines
            .map((l) => (l.productId === productId ? { ...l, qty: l.qty - take } : l))
            .filter((l) => l.qty > 0),
        };
      }),
    }));
    return take;
  },

  // --- ход мастера приёмки (п.4.7) ------------------------------------------

  receiving: EMPTY_RECEIVING,

  setReceiving: (patch) => set((s) => ({ receiving: { ...s.receiving, ...patch } })),

  addReceived: (qty) =>
    set((s) => ({ receiving: { ...s.receiving, received: s.receiving.received + qty } })),

  resumeReceiving: () => set((s) => ({ receiving: resumeProgress(s.receiving, s) })),
});
