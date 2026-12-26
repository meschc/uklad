/**
 * Сборка операциями (миграция 017, `deskOps.js`).
 *
 * Стол присылает факты сборки, а не снимок: «штука снята с этого места в
 * эту тару под эту заявку» и «заявка собрана». Сервер сам повторяет правку
 * снимка по правилам браузера (`recordPick`, `completeRequest`,
 * `pickToteProblem`) и пропускает её через общие правила записи стола
 * (`mergeDeskWrite`: кто за столом, ход заявки, точная сверка остатков).
 * Поэтому со стола нельзя ни снять штуку, которой нет на месте, ни положить
 * её в чужую тару, ни собрать больше, чем просили.
 *
 * Каждая снятая штука — запись в журнале сотрудника (`pick_scan`): кто,
 * что, откуда и в какую тару, до секунды. По ней же отсеивается повтор, если
 * та же штука уже пришла снимком.
 */

/* global module, require */
"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */
const { INVENTORY_KINDS } = require("./deskInventory");
const { requestDestination } = require("./destination");
const { freeInBox } = require("./overageHold");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const isId = (v) => typeof v === "string" && ID_RE.test(v);

/** Как `addressKey` в `lib/address.ts`: этаж в ключ не входит. */
const cellKey = (a) =>
  isObject(a) && isId(a.moduleId) && Number.isInteger(a.shelfIndex) && Number.isInteger(a.cellIndex)
    ? `${a.moduleId}:${a.shelfIndex}:${a.cellIndex}`
    : null;

const OPEN = new Set(["new", "in_progress"]);
const target = (r) => requestDestination(r);

/** Почему в эту тару нельзя (`pickToteProblem`): null — можно. */
function toteProblem(data, tote, request) {
  if (tote.address || tote.sealed) return "tote";
  // Тара сборки — пустая или та, в которую уже собирают открытые заявки:
  // принятое и не разложенное в заказ не уходит (`pickToteProblem`).
  const collecting = list(data.requests).some(
    (r) =>
      r.toteId === tote.id &&
      !r.packedAt &&
      (r.id === request.id || (r.status !== "shipped" && r.status !== "cancelled")),
  );
  if (list(tote.lines).some((l) => Number(l.qty) > 0) && !collecting) return "tote";
  const partner = new Map(list(data.products).map((p) => [p.id, p.partnerId ?? ""]));
  const seller = (id) => (partner.has(id) ? partner.get(id) : `?${id}`);
  const own = seller(request.productId);
  for (const l of list(tote.lines)) {
    if (Number(l.qty) > 0 && seller(l.productId) !== own) return "mixed";
  }
  const other = list(data.requests).some(
    (r) =>
      r.toteId === tote.id &&
      !r.packedAt &&
      r.status !== "shipped" &&
      r.status !== "cancelled" &&
      target(r) !== target(request),
  );
  return other ? "mixed" : null;
}

const addLine = (lines, productId, n) => {
  const rows = list(lines);
  return rows.some((l) => l.productId === productId)
    ? rows.map((l) => (l.productId === productId ? { ...l, qty: Number(l.qty) + n } : l))
    : [...rows, { productId, qty: n }];
};

/**
 * Одна снятая штука: с места (короб в ячейке или прямое размещение) в тару
 * сборки, счётчик заявки +1. Возвращает правку снимка или причину пометки.
 */
function applyPickUnit(data, body, staffRef) {
  const events = list(data.staffEvents);
  // Та же штука уже пришла снимком (после обрыва он мог уйти раньше
  // операции): второй раз с полки её не снять.
  if (events.some((e) => e.id === body.eventId)) return { data };
  const key = cellKey(body.cell);
  if (!isId(body.requestId) || !isId(body.productId) || !isId(body.toteId) || !key) {
    return { flag: "bad" };
  }
  const requests = list(data.requests);
  const req = requests.find((r) => r.id === body.requestId);
  if (!req || req.productId !== body.productId) return { flag: "bad" };
  // Отменили, пока стол был без связи (прогон FBS 04.12): штуку уже сняли с
  // полки и положили в тару — это факт, его не выбросить. Сервер проводит
  // скан, заявка остаётся отменённой, товар числится в таре, и очередь склада
  // зовёт вернуть его на полку (`cancelledInTote`, `taskQueue.ts`). Иначе
  // тара по учёту пуста, а кружка в ней лежит.
  const lateCancel = req.status === "cancelled" && !req.packedAt && !req.shipmentId;
  // Собранную, упакованную или уехавшую не добрать: штука в руках лишняя, и
  // это к старшему, а не «мусор».
  if (!OPEN.has(req.status) && !lateCancel) return { flag: "late" };
  // Отменённую, собранную без тары (кроссдок), в тару не собирают: её штуки
  // уже у старшего или в таре через `cancel_putback`, и тара заявке задвоила
  // бы их в учёте и в «Вернуть на полку» (замечание «Безопасности», #369).
  if (lateCancel && !req.toteId && (Number(req.pickedQty) || 0) > 0) return { flag: "late" };
  const picked = Number(req.pickedQty) || 0;
  if (picked >= (Number(req.qty) || 0)) return { flag: "stock" };
  // Начатая заявка собирается в свою тару.
  if (picked > 0 && req.toteId !== body.toteId) return { flag: "tote" };
  const boxes = list(data.boxes);
  const tote = boxes.find((b) => b.id === body.toteId);
  if (!tote) return { flag: "gone" };
  const problem = toteProblem(data, tote, req);
  if (problem) return { flag: problem };

  // Откуда: первый короб в этой ячейке с этим товаром, иначе прямое
  // размещение — тот же порядок, что у `recordPick`.
  // Тара с нерешённым расхождением инвентаризации заморожена (`deskInventory.js`).
  const frozen = new Set(
    list(data.disputes)
      .filter((d) => !d.resolution && INVENTORY_KINDS.has(d.kind))
      .map((d) => d.boxId),
  );
  // Излишек с приёмки в карантине (`heldQty`): пока старший не решил, его
  // штуки лежат в таре, но в сборку не идут.
  const from = boxes.find(
    (b) =>
      b !== tote &&
      !frozen.has(b.id) &&
      b.address &&
      cellKey(b.address) === key &&
      freeInBox(data.disputes, b, body.productId) > 0,
  );
  const placements = isObject(data.placements) ? data.placements : {};
  const placed = cellKey(placements[body.productId]) === key;
  if (!from && !placed) return { flag: "stock" };

  const at = body.at;
  const nextBoxes = boxes.map((b) => {
    if (b === from) {
      return {
        ...b,
        lines: list(b.lines)
          .map((l) => (l.productId === body.productId ? { ...l, qty: Number(l.qty) - 1 } : l))
          .filter((l) => Number(l.qty) > 0),
      };
    }
    if (b === tote) return { ...b, lines: addLine(b.lines, body.productId, 1) };
    return b;
  });
  const out = {
    ...data,
    boxes: nextBoxes,
    requests: requests.map((r) =>
      r === req
        ? {
            ...r,
            pickedQty: picked + 1,
            toteId: tote.id,
            status: lateCancel ? "cancelled" : "in_progress",
            startedAt: r.startedAt ?? at,
            updatedAt: at,
          }
        : r,
    ),
    staffEvents: [
      ...events,
      {
        id: body.eventId,
        staffId: staffRef,
        type: "pick_scan",
        at,
        station: "picking",
        productId: body.productId,
        code: String(tote.barcode ?? "").slice(0, 100),
        // Откуда и под какую заявку: по этому отмена (`applyPickUndo`)
        // возвращает штуку туда, откуда её сняли, а не «куда-нибудь».
        requestId: body.requestId,
        cell: {
          ...(isId(body.cell.floorId) ? { floorId: body.cell.floorId } : {}),
          moduleId: body.cell.moduleId,
          shelfIndex: body.cell.shelfIndex,
          cellIndex: body.cell.cellIndex,
        },
        ...(from ? { boxId: from.id } : {}),
      },
    ],
  };
  if (!from) {
    const rest = { ...placements };
    delete rest[body.productId];
    out.placements = rest;
  }
  return { data: out };
}

/**
 * Заявка собрана: целиком или частично (меньше запрошенного, отмечено
 * явно). Бронь под поставку стол не трогает — её, как и сейчас при записи
 * снимка, снимает кабинет (`releaseReservation`): бронь не ход работы.
 */
function applyPickDone(data, body) {
  if (!isId(body.requestId)) return { flag: "bad" };
  const requests = list(data.requests);
  const req = requests.find((r) => r.id === body.requestId);
  if (!req) return { flag: "bad" };
  // Уже собрана (пришло снимком) — это она.
  if (req.status === "done" && Boolean(req.partial) === Boolean(body.partial)) return { data };
  // Отменили, пока стол был без связи: собранное лежит в таре (`applyPickUnit`),
  // заявка остаётся отменённой — «собрана» ей ставить не нужно, но и
  // пометкой стол не пугаем: сборщик всё сделал верно.
  if (req.status === "cancelled" && !req.shipmentId) return { data };
  if (!OPEN.has(req.status)) return { flag: "bad" };
  const picked = Number(req.pickedQty) || 0;
  const qty = Number(req.qty) || 0;
  // Целиком — только собрав всё; частично — собрав хоть что-то.
  if (body.partial ? picked < 1 : picked < qty) return { flag: "stock" };
  return {
    data: {
      ...data,
      requests: requests.map((r) =>
        r === req
          ? {
              ...r,
              status: "done",
              partial: Boolean(body.partial),
              pickedAt: r.pickedAt ?? body.at,
              updatedAt: body.at,
            }
          : r,
      ),
    },
  };
}

/**
 * Отмена снятой штуки (`pick_undo`): сборщик ошибся — положил не в ту тару,
 * снял лишнюю, тара переполнена. Штука возвращается из тары сборки в тот же
 * короб, из которого её сняли, собранное по заявке −1. Отменить можно только
 * свой скан, пока заявка не упакована и штука ещё в таре. Сам скан из
 * журнала не исчезает: рядом ложится `pick_undo` со ссылкой на него — разбор
 * «кто что снимал» видит и ошибку, и исправление.
 *
 * Правило «собранное со стола только растёт» (`mergeRequests`) общая сверка
 * не отменяет: она проверяет только товар (короб +1, тара −1). Ход заявки
 * назад сервер правит сам после сверки (`post`), по своей проверке выше.
 */
function applyPickUndo(data, body, staffRef) {
  const events = list(data.staffEvents);
  if (!isId(body.pickId)) return { flag: "bad" };
  if (body.defect !== undefined && body.defect !== true) return { flag: "bad" };
  if (events.some((e) => e.id === body.eventId)) return { data };
  // Уже отменён (повтор, другим ключом) — снимать второй раз нечего.
  if (events.some((e) => e.type === "pick_undo" && e.undoes === body.pickId)) return { data };
  const pick = events.find((e) => e.id === body.pickId && e.type === "pick_scan");
  if (!pick) return { flag: "bad" };
  if (pick.staffId !== staffRef) return { flag: "not_yours" };
  // Скан до этой правки не помнит, откуда сняли; с прямого размещения
  // вернуть нельзя — его ставит только руководитель (`mergePlacements`).
  const key = cellKey(pick.cell);
  if (!isId(pick.requestId) || !key) return { flag: "old" };
  if (!isId(pick.boxId)) return { flag: "place" };
  const requests = list(data.requests);
  const req = requests.find((r) => r.id === pick.requestId);
  const picked = Number(req?.pickedQty) || 0;
  if (!req || req.packedAt || !UNDO_OPEN.has(req.status) || picked < 1) return { flag: "late" };
  const boxes = list(data.boxes);
  const tote = boxes.find((b) => b.id === req.toteId);
  const inTote = list(tote?.lines).find((l) => l.productId === pick.productId);
  if (!tote || !(Number(inTote?.qty) > 0)) return { flag: "late" };
  // Короб уехал с места, ушёл в работу или заморожен пересчётом — вернуть
  // «на место» уже нельзя: штуку разбирает старший.
  const frozen = list(data.disputes).some(
    (d) => !d.resolution && INVENTORY_KINDS.has(d.kind) && d.boxId === pick.boxId,
  );
  const from = boxes.find((b) => b.id === pick.boxId);
  if (!from || from === tote || frozen || cellKey(from.address) !== key) return { flag: "moved" };

  const at = body.at;
  const nextBoxes = boxes.map((b) => {
    if (b === from) return { ...b, lines: addLine(b.lines, pick.productId, 1) };
    if (b === tote) {
      return {
        ...b,
        lines: list(b.lines)
          .map((l) => (l.productId === pick.productId ? { ...l, qty: Number(l.qty) - 1 } : l))
          .filter((l) => Number(l.qty) > 0),
      };
    }
    return b;
  });
  const out = {
    ...data,
    boxes: nextBoxes,
    staffEvents: [
      ...events,
      {
        id: body.eventId,
        staffId: staffRef,
        type: "pick_undo",
        at,
        station: "picking",
        productId: pick.productId,
        code: String(tote.barcode ?? "").slice(0, 100),
        requestId: req.id,
        undoes: pick.id,
      },
    ],
  };
  // Брак на сборке (Кирилл 27.11): штука возвращается в свой короб на учёт,
  // спорным «брак» старшему и в карантин (`heldQty`) — ни в сборку, ни
  // площадке свободным, пока старший не решит. Сборщик берёт следующую.
  if (body.defect) {
    const id = `def-${body.eventId}`.slice(0, 100);
    out.disputes = [
      ...list(data.disputes),
      {
        id,
        kind: "not_packable",
        boxId: from.id,
        toteCode: String(from.barcode ?? "").slice(0, 100),
        productId: pick.productId,
        qty: 1,
        raisedBy: staffRef,
        raisedAt: at,
      },
    ];
  }
  const post = (merged) => ({
    ...merged,
    requests: list(merged.requests).map((r) => (r.id === req.id ? stepBack(r, picked, at) : r)),
  });
  return { data: out, post };
}

/**
 * «Нет на месте» (Кирилл 27.11): по учёту товар в коробе этой ячейки, а
 * сборщик его не нашёл. Сервер заводит на этот короб недостачу по
 * инвентаризации (`inventory_short`, id `mis-…`) на всё свободное этого товара
 * в коробе. Короб замораживается, как при пересчёте (`INVENTORY_KINDS`): из
 * него больше не собирают, пока старший не пересчитает и не решит — «нашлось»
 * или списать (два человека, `desks.js`). Сборщик идёт в другую ячейку.
 * Остатки отметка не двигает. С прямого размещения (без короба) — `place`:
 * количества там нет, недостачу не на что завести.
 */
function applyPickMissing(data, body, staffRef) {
  const key = cellKey(body.cell);
  if (!isId(body.eventId) || !isId(body.requestId) || !isId(body.productId) || !key) {
    return { flag: "bad" };
  }
  const id = `mis-${body.eventId}`.slice(0, 100);
  const disputes = list(data.disputes);
  if (disputes.some((d) => d.id === id)) return { data };
  const req = list(data.requests).find((r) => r.id === body.requestId);
  if (!req || req.productId !== body.productId || !OPEN.has(req.status)) return { flag: "bad" };
  const frozen = new Set(
    disputes.filter((d) => !d.resolution && INVENTORY_KINDS.has(d.kind)).map((d) => d.boxId),
  );
  const from = list(data.boxes).find(
    (b) =>
      !frozen.has(b.id) &&
      b.address &&
      cellKey(b.address) === key &&
      freeInBox(data.disputes, b, body.productId) > 0,
  );
  if (!from) {
    const placements = isObject(data.placements) ? data.placements : {};
    return { flag: cellKey(placements[body.productId]) === key ? "place" : "stock" };
  }
  return {
    data: {
      ...data,
      disputes: [
        ...disputes,
        {
          id,
          kind: "inventory_short",
          boxId: from.id,
          toteCode: String(from.barcode ?? "").slice(0, 100),
          productId: body.productId,
          qty: freeInBox(data.disputes, from, body.productId),
          raisedBy: staffRef,
          raisedAt: body.at,
        },
      ],
    },
  };
}

/** Где можно отменить скан: собирается или собрана, но ещё не упакована. */
const UNDO_OPEN = new Set(["new", "in_progress", "done"]);

/**
 * Заявка на шаг назад: собранное −1. Собранная снова собирается; вернули
 * последнюю штуку — заявка снова новая и свободна от тары.
 */
function stepBack(r, picked, at) {
  const left = picked - 1;
  const out = { ...r, pickedQty: left, updatedAt: at };
  if (r.status === "done") {
    delete out.partial;
    delete out.pickedAt;
  }
  if (left === 0) {
    out.status = "new";
    delete out.toteId;
  } else out.status = "in_progress";
  return out;
}

/**
 * Отменённое без места → в тару (`cancel_putback`, Кирилл 05.12): заявку,
 * собранную без тары (кроссдок), отменили — товар ни в таре, ни в посылке.
 * Старший (право `goods.decide`, проверяет `deskOps.js`) кладёт его в
 * открытую тару без адреса; дальше её размещают, возвращают продавцу или
 * списывают как обычно. Собранное (`pickedQty`) не уменьшается — сборка была
 * и остаётся в счёте; растёт `putBackQty`, и общая сверка видит переезд
 * «заявка → тара» без прироста из ничего.
 */
function applyCancelPutBack(data, body) {
  if (!isId(body.requestId) || !isId(body.toBoxId)) return { flag: "bad" };
  const requests = list(data.requests);
  const req = requests.find((r) => r.id === body.requestId);
  if (!req || req.status !== "cancelled" || req.toteId || req.packedAt || req.shipmentId) {
    return { flag: "late" };
  }
  const qty = (Number(req.pickedQty) || 0) - (Number(req.putBackQty) || 0);
  // Уже положено (повтор другим ключом) — это то же решение.
  if (qty <= 0) return Number(req.putBackQty) > 0 ? { data } : { flag: "late" };
  const boxes = list(data.boxes);
  const to = boxes.find((b) => b.id === body.toBoxId);
  const frozen = list(data.disputes).some(
    (d) => !d.resolution && INVENTORY_KINDS.has(d.kind) && d.boxId === body.toBoxId,
  );
  if (!to || to.sealed || to.address || frozen) return { flag: "place" };
  // Одна тара — один продавец, как у тары сборки (`toteProblem`).
  const partner = new Map(list(data.products).map((p) => [p.id, p.partnerId ?? ""]));
  const seller = (id) => (partner.has(id) ? partner.get(id) : `?${id}`);
  const own = seller(req.productId);
  if (list(to.lines).some((l) => Number(l.qty) > 0 && seller(l.productId) !== own)) {
    return { flag: "place" };
  }
  return {
    data: {
      ...data,
      requests: requests.map((r) =>
        r === req ? { ...r, putBackQty: (Number(r.putBackQty) || 0) + qty, updatedAt: body.at } : r,
      ),
      boxes: boxes.map((b) =>
        b === to ? { ...b, lines: addLine(b.lines, req.productId, qty) } : b,
      ),
    },
  };
}

module.exports = {
  applyPickUnit,
  applyPickDone,
  applyPickUndo,
  applyPickMissing,
  applyCancelPutBack,
  cellKey,
};
