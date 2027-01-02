import { looseQty, putBackTargets } from "../cancelledLoose";
import { frozenBoxes } from "../inventory";
import { dockQueue, orderedInTote } from "../crossDock";
import { takeOut } from "../recvUndo";
import { requestTarget } from "../destination";
import { defectDisputeId, freeInBox } from "../disputes";
import { planPickUndo, stepBack } from "../pickUndo";
import { nowMs, uid } from "../utils";
import { addressKey } from "../address";
import { planLoad, shipOutbound, unpackedIds } from "../outbound";
import { normalizeCode } from "../barcode";
import { isSortClosed, placeCodes, planSortUndo, pointParcels } from "../sorting";
import {
  isOrderSource,
  type Box,
  type FulfillmentRequest,
  type OutboundBox,
  type Shipment,
} from "../types";
import type { RequestsSlice, SliceCreator } from "./state";
import { orderCount } from "../packing";
import { takeTyped } from "../typedCodes";

const MAX_EXTERNAL_ID = 64;

function orderOrigin(
  source: unknown,
  externalId: string | undefined,
): Pick<FulfillmentRequest, "source" | "externalId"> {
  if (!isOrderSource(source) || source === "manual") return {};
  return { source, externalId: externalId?.trim().slice(0, MAX_EXTERNAL_ID) || undefined };
}

/**
 * Заявки продавца на отгрузку и переключатель роли.
 *
 * Роль — это режим просмотра одних и тех же локальных данных, а не второй
 * аккаунт: backend в прототипе нет (см. CLAUDE.md). Сама сущность заявки
 * спроектирована плоской, чтобы позже лечь в таблицу Supabase без правок.
 */
const toteQty = (box: Box, productId: string) =>
  box.lines.reduce((n, l) => (l.productId === productId ? n + l.qty : n), 0);

export const createRequestsSlice: SliceCreator<RequestsSlice> = (set, get) => ({
  requests: [],
  shipments: [],
  outboundBoxes: [],

  createRequest: (input) => {
    const now = nowMs();
    const req: FulfillmentRequest = {
      ...input,
      id: uid("req"),
      qty: Math.max(1, Math.round(input.qty)),
      status: "new",
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ requests: [req, ...s.requests] }));
    return req.id;
  },

  createRequests: (items, truckDate) => {
    const now = nowMs();
    const created = items
      .filter((it) => it.productId && it.qty > 0)
      .map<FulfillmentRequest>((it) => ({
        id: uid("req"),
        productId: it.productId,
        qty: Math.max(1, Math.round(it.qty)),
        note: it.note?.trim() || undefined,
        vehicle: it.vehicle?.trim() || undefined,
        // «Своя» заявка источника не хранит: пусто и значит «вручную». Номер
        // заказа живёт только вместе с принятой площадкой и не длиннее 64
        // знаков: он уходит в снимок компании и в localStorage.
        ...orderOrigin(it.source, it.externalId),
        // Демо: продавец заводит заявку сам — склад видит ту же отметку, что на сервере.
        ...(get().session?.user.role === "seller" ? { by: "seller" as const } : {}),
        truckDate,
        status: "new",
        createdAt: now,
        updatedAt: now,
      }));
    if (!created.length) return [];
    set((s) => ({ requests: [...created, ...s.requests] }));
    return created.map((r) => r.id);
  },

  updateRequestStatus: (id, status) => {
    // Отменить можно на любом шаге, пока заказ на складе (Кирилл 05.12, как у
    // площадки). Собранное остаётся в таре, а не пропадает: стол упаковки его
    // не пакует (`cancelledInTote`), очередь склада зовёт вернуть на полку.
    // Уехавшую отменой не вернуть — это возврат.
    const cur = get().requests.find((r) => r.id === id);
    if (status === "cancelled" && (cur?.status === "shipped" || cur?.shipmentId)) return;
    set((s) => ({
      requests: s.requests.map((r) => {
        if (r.id !== id) return r;
        return {
          ...r,
          status,
          updatedAt: nowMs(),
          // Момент взятия в работу фиксируем один раз — на нём стоит метрика
          // «среднее время сборки» в дашборде.
          startedAt: status === "in_progress" ? (r.startedAt ?? nowMs()) : r.startedAt,
          pickedAt: status === "done" ? (r.pickedAt ?? nowMs()) : r.pickedAt,
        };
      }),
    }));
    // Отменённая заявка ничего не ждёт — освобождаем забронированное под неё
    // количество, иначе поставка выглядела бы распроданной впустую.
    if (status === "cancelled") get().releaseReservation(id);
  },

  /**
   * Заявка переходит в «в работе» в момент, когда сборщик открывает её на
   * экране «Сборка». Решение осознанное: до этого момента никто физически
   * ничего не делает, а список «Задания» показывает честную картину.
   */
  startPicking: (id) => {
    const req = get().requests.find((r) => r.id === id);
    if (!req || req.status === "done" || req.status === "cancelled") return;
    if (req.status === "in_progress") return;
    get().updateRequestStatus(id, "in_progress");
  },

  /**
   * Одна собранная единица: списываем её с места (из коробки или с прямого
   * размещения) и увеличиваем счётчик заявки. Списание обязательно — иначе
   * занятость росла бы при приёмке и никогда не падала при отгрузке (см. 2.1).
   */
  recordPick: (id, productId, addr, toteId, by) => {
    const s = get();
    const req = s.requests.find((r) => r.id === id);
    if (!req) return 0;
    // Заявка уже собрана: лишний скан не снимает с полки ещё одну штуку —
    // иначе она ушла бы с места и не пришла никуда.
    if ((req.pickedQty ?? 0) >= req.qty) return req.pickedQty ?? 0;
    // Начатая заявка собирается в ту же тару: штука в другой таре (или в
    // руках, без тары) потерялась бы для упаковки и для остатков — заявка
    // помнит одну тару (`toteId`).
    if ((req.pickedQty ?? 0) > 0 && req.toteId !== toteId) return req.pickedQty ?? 0;

    const key = addressKey(addr);
    // Тара с нерешённым расхождением инвентаризации заморожена: снятая из
    // неё штука сдвинула бы то, что старший сейчас списывает или оприходует.
    // Излишек с приёмки, по которому старший не решил, в сборку не идёт.
    const frozen = frozenBoxes(s.disputes ?? []);
    const box = s.boxes.find(
      (b) =>
        !frozen.has(b.id) &&
        b.address &&
        addressKey(b.address) === key &&
        freeInBox(s.disputes ?? [], b, productId) > 0,
    );
    // Назначенная товару ячейка — место, а не штука: собирают только из тары.
    const taken = box ? s.removeFromBox(box.id, productId, 1) : 0;
    if (!taken) return req.pickedQty ?? 0;

    const picked = Math.min(req.qty, (req.pickedQty ?? 0) + taken);
    const at = nowMs();
    const tote = toteId ? s.boxes.find((b) => b.id === toteId) : undefined;
    // На сервере набранное уходит с операцией стола (`opQueue.ts`).
    const typed = by && s.session.source !== "server" ? takeTyped() : {};
    set((st) => ({
      // Кто снял, что и в какую тару — в журнал сотрудника, до секунды.
      ...(by
        ? {
            staffEvents: [
              ...st.staffEvents,
              {
                id: uid("sev"),
                staffId: by,
                type: "pick_scan" as const,
                at,
                station: "picking" as const,
                productId,
                ...(tote ? { code: tote.barcode } : {}),
                ...typed,
                // Откуда и под какую заявку: по этому отмена скана вернёт
                // штуку в тот же короб (`pickUndo.ts`).
                requestId: id,
                cell: addr,
                ...(box ? { boxId: box.id } : {}),
              },
            ],
          }
        : {}),
      requests: st.requests.map((r) =>
        r.id === id
          ? { ...r, pickedQty: picked, updatedAt: nowMs(), ...(toteId ? { toteId } : {}) }
          : r,
      ),
      // Снятое с полки не исчезает, а едет к столу упаковки в таре сборки:
      // иначе упаковщику нечего сканировать, а остатки не сходятся.
      boxes: toteId
        ? st.boxes.map((b) => (b.id === toteId ? addLine(b, productId, taken) : b))
        : st.boxes,
    }));
    return picked;
  },

  undoPick: (pickId, by, defect) => {
    const s = get();
    const res = planPickUndo(s, pickId, by);
    if (!res.ok) return { problem: res.problem };
    const { pick, request, tote, from } = res.plan;
    const productId = pick.productId ?? "";
    const at = nowMs();
    const undoId = uid("sev");
    set((st) => ({
      boxes: st.boxes.map((b) =>
        b.id === from.id
          ? addLine(b, productId, 1)
          : b.id === tote.id
            ? {
                ...b,
                lines: b.lines
                  .map((l) => (l.productId === productId ? { ...l, qty: l.qty - 1 } : l))
                  .filter((l) => l.qty > 0),
              }
            : b,
      ),
      requests: st.requests.map((r) => (r.id === request.id ? stepBack(r, at) : r)),
      staffEvents: [
        ...st.staffEvents,
        {
          id: undoId,
          staffId: by,
          type: "pick_undo" as const,
          at,
          station: "picking" as const,
          productId,
          code: tote.barcode,
          requestId: request.id,
          undoes: pick.id,
        },
      ],
      // Брак на сборке: штука в коробе на учёте, но в карантине до решения
      // старшего (`heldQty`). То же заводит сервер (`deskPick.js`).
      ...(defect
        ? {
            disputes: [
              ...(st.disputes ?? []),
              {
                id: defectDisputeId(undoId),
                kind: "not_packable" as const,
                boxId: from.id,
                toteCode: from.barcode,
                productId,
                qty: 1,
                raisedBy: by,
                raisedAt: at,
              },
            ],
          }
        : {}),
    }));
    return { id: undoId };
  },

  reportPickMissing: (requestId, productId, addr, by) => {
    const s = get();
    const req = s.requests.find((r) => r.id === requestId);
    if (!req || req.productId !== productId) return { problem: "stock" };
    const key = addressKey(addr);
    const frozen = frozenBoxes(s.disputes ?? []);
    const box = s.boxes.find(
      (b) =>
        !frozen.has(b.id) &&
        b.address &&
        addressKey(b.address) === key &&
        freeInBox(s.disputes ?? [], b, productId) > 0,
    );
    if (!box) return { problem: "stock" };
    const eventId = uid("sev");
    const at = nowMs();
    const id = `mis-${eventId}`.slice(0, 100);
    set((st) => ({
      disputes: [
        ...(st.disputes ?? []),
        {
          id,
          kind: "inventory_short" as const,
          boxId: box.id,
          toteCode: box.barcode,
          productId,
          qty: freeInBox(st.disputes ?? [], box, productId),
          raisedBy: by,
          raisedAt: at,
        },
      ],
    }));
    return { id, eventId, at };
  },

  completeRequest: (id, partial = false) => {
    set((s) => ({
      requests: s.requests.map((r) =>
        r.id === id
          ? { ...r, status: "done", partial, pickedAt: r.pickedAt ?? nowMs(), updatedAt: nowMs() }
          : r,
      ),
    }));
    // Собранная заявка больше ничего не ждёт: бронь под поставку снимается,
    // иначе она вечно висела бы на строке и съедала свободное количество.
    get().releaseReservation(id);
  },

  /**
   * Дропшиппинг (п.10.1): продать то, чего ещё нет. Ищем строку ожидаемой
   * поставки с этим товаром и свободным количеством — «свободное» считается
   * как ожидаемое минус уже забронированное другими заявками, иначе одну
   * коробку можно продать дважды.
   */
  reserveRequest: (id) => {
    const s = get();
    const req = s.requests.find((r) => r.id === id);
    if (!req || req.reservedShipmentId) return req?.reservedShipmentId ?? null;

    const qtyOf = (rid: string) => s.requests.find((r) => r.id === rid)?.qty ?? 0;

    for (const sh of s.expectedShipments) {
      if (sh.status === "closed") continue;
      const line = sh.lines.find((l) => {
        if (l.productId !== req.productId) return false;
        const booked = (l.reservedFor ?? []).reduce((sum, rid) => sum + qtyOf(rid), 0);
        return l.expectedQty - l.receivedQty - booked >= req.qty;
      });
      if (!line) continue;

      set((st) => ({
        expectedShipments: st.expectedShipments.map((x) =>
          x.id !== sh.id
            ? x
            : {
                ...x,
                lines: x.lines.map((l) =>
                  l.id === line.id ? { ...l, reservedFor: [...(l.reservedFor ?? []), id] } : l,
                ),
              },
        ),
        requests: st.requests.map((r) =>
          r.id === id ? { ...r, reservedShipmentId: sh.id, updatedAt: nowMs() } : r,
        ),
      }));
      return sh.id;
    }
    return null;
  },

  releaseReservation: (id) =>
    set((s) => {
      const req = s.requests.find((r) => r.id === id);
      if (!req?.reservedShipmentId) return {};
      return {
        expectedShipments: s.expectedShipments.map((sh) =>
          sh.id !== req.reservedShipmentId
            ? sh
            : {
                ...sh,
                lines: sh.lines.map((l) =>
                  l.reservedFor?.includes(id)
                    ? {
                        ...l,
                        reservedFor: l.reservedFor.filter((x) => x !== id),
                      }
                    : l,
                ),
              },
        ),
        requests: s.requests.map((r) =>
          r.id === id ? { ...r, reservedShipmentId: undefined } : r,
        ),
      };
    }),

  /**
   * Кроссдокинг (п.10.1): только что принятые `qty` штук не едут на полку, а
   * закрывают заявки прямо с рампы (`lib/crossDock.ts`). Тара приёмки
   * становится тарой этих заявок. Не хватает заявок на весь скан — не
   * закрывает ничего: товар едет на полку обычным путём.
   */
  applyCrossDock: (productId, qty, shipmentId, boxId) => {
    const box = get().boxes.find((b) => b.id === boxId);
    if (!box || !(qty > 0)) return 0;
    // Лишнее в карантине в заявки не уходит: ждёт решения старшего.
    if (freeInBox(get().disputes ?? [], box, productId) < toteQty(box, productId)) return 0;
    // Эти штуки уже за заявками — второй раз не раздаём.
    if (toteQty(box, productId) - orderedInTote(get().requests, box.id, productId) < qty) return 0;
    const before = { ...box, lines: takeOut(box.lines, productId, qty) };
    const queue = dockQueue(get().requests, before, productId, shipmentId);
    if (queue.reduce((n, q) => n + q.need, 0) < qty) return 0;
    const took = new Map<string, number>();
    let left = qty;
    for (const { id, need } of queue) {
      if (left > 0) took.set(id, Math.min(need, left));
      left -= Math.min(need, left);
    }
    const now = nowMs();
    const closed: string[] = [];
    set((st) => ({
      requests: st.requests.map((r) => {
        const take = took.get(r.id);
        if (!take) return r;
        const picked = (r.pickedQty ?? 0) + take;
        const full = picked >= r.qty;
        if (full) closed.push(r.id);
        return {
          ...r,
          toteId: box.id,
          pickedQty: picked,
          status: full ? "done" : "in_progress",
          startedAt: r.startedAt ?? now,
          ...(full ? { pickedAt: r.pickedAt ?? now } : {}),
          updatedAt: now,
        };
      }),
    }));
    for (const id of closed) get().releaseReservation(id);
    return qty;
  },

  putBackCancelled: (requestId, toBoxId) => {
    const r = get().requests.find((x) => x.id === requestId);
    const qty = r ? looseQty(r) : 0;
    const to = putBackTargets(get().boxes).find((b) => b.id === toBoxId);
    if (!r || !qty || !to) return false;
    const now = nowMs();
    set((st) => ({
      requests: st.requests.map((x) =>
        x.id === r.id ? { ...x, putBackQty: (x.putBackQty ?? 0) + qty, updatedAt: now } : x,
      ),
      boxes: st.boxes.map((b) =>
        b.id !== to.id
          ? b
          : {
              ...b,
              lines: b.lines.some((l) => l.productId === r.productId)
                ? b.lines.map((l) => (l.productId === r.productId ? { ...l, qty: l.qty + qty } : l))
                : [...b.lines, { productId: r.productId, qty }],
            },
      ),
    }));
    return true;
  },

  sortPlace: (parcelCode, sortCode, by) => {
    const code = normalizeCode(parcelCode);
    const point = normalizeCode(sortCode);
    const box = get().outboundBoxes.find(
      (b) => !b.shipmentId && !b.place && normalizeCode(b.code) === code,
    );
    if (!box || box.sortCode || isSortClosed(get().outboundBoxes, point)) return false;
    set((s) => ({
      outboundBoxes: s.outboundBoxes.map((b) =>
        b.id === box.id
          ? { ...b, sortCode: point, ...(by ? { sortedBy: by } : {}), updatedAt: nowMs() }
          : b,
      ),
    }));
    return true;
  },

  sortUndo: (parcelCode, by, senior) => {
    const res = planSortUndo(get().outboundBoxes, parcelCode, by, senior);
    if (!res.ok) return res.problem;
    set((s) => ({
      outboundBoxes: s.outboundBoxes.map((b) => {
        if (b.id !== res.box.id) return b;
        const { sortCode: _code, sortedBy: _by, ...rest } = b;
        return { ...rest, updatedAt: nowMs() };
      }),
    }));
    return null;
  },

  sortClose: (sortCode, pallets, boxes) => {
    const point = normalizeCode(sortCode);
    const list = get().outboundBoxes;
    if (isSortClosed(list, point) || pointParcels(list, point).length === 0) return null;
    if (!(pallets >= 0 && boxes >= 0 && pallets + boxes > 0 && pallets + boxes <= 200)) return null;
    const at = nowMs();
    const places: OutboundBox[] = placeCodes(point, pallets, boxes).map((p) => ({
      id: uid("place"),
      code: p.code,
      lines: [],
      requestIds: [],
      packedBy: [],
      createdAt: at,
      updatedAt: at,
      sortCode: point,
      place: p.place,
    }));
    set((s) => ({ outboundBoxes: [...s.outboundBoxes, ...places] }));
    return places;
  },

  shipRequests: (requestIds, info) => {
    const ids = new Set(requestIds);
    const done = get().requests.filter((r) => ids.has(r.id) && r.status === "done");
    // Отгружаем только собранное: «в работе» и «новые» физически ещё на полках.
    // Заявка, чей короб отгрузки остался у стола, ждёт следующей машины.
    const plan = planLoad(
      get().outboundBoxes ?? [],
      done.map((r) => r.id),
      info?.units ?? [],
      unpackedIds(done),
    );
    if (plan.split) return null;
    const leaving = new Set(plan.going);
    const ready = done.filter((r) => leaving.has(r.id));
    if (!ready.length) return null;

    const shipmentId = uid("ship");
    const at = nowMs();
    const destination = requestTarget(ready[0]);
    const shipment: Shipment = {
      id: shipmentId,
      destination,
      requestIds: ready.map((r) => r.id),
      vehicle: info?.vehicle?.trim() || undefined,
      staffId: info?.staffId,
      shippedAt: at,
      units: info?.units?.length ? [...info.units] : undefined,
    };

    set((s) => ({
      shipments: [shipment, ...s.shipments],
      // Погруженные короба уехали этим рейсом: их код свободен для нового.
      outboundBoxes: shipOutbound(s.outboundBoxes ?? [], shipment.units ?? [], shipmentId, at),
      requests: s.requests.map((r) =>
        leaving.has(r.id)
          ? {
              ...r,
              status: "shipped",
              shipmentId,
              shippedAt: at,
              updatedAt: at,
            }
          : r,
      ),
    }));
    get().notify("success", "toast.shipped", { vars: { n: orderCount(ready) } });
    return shipmentId;
  },
});

/** Положить штуки товара в тару. */
function addLine(box: Box, productId: string, qty: number): Box {
  const has = box.lines.some((l) => l.productId === productId);
  return {
    ...box,
    lines: has
      ? box.lines.map((l) => (l.productId === productId ? { ...l, qty: l.qty + qty } : l))
      : [...box.lines, { productId, qty }],
  };
}
