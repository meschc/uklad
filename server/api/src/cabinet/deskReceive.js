/**
 * Приёмка операциями (миграция 018, `deskOps.js`).
 *
 * Стол присылает факты приёмки, а не снимок: «место вскрыто», «столько-то
 * этого товара легло в эту тару», «тара поставлена в ячейку», «тара на
 * паллете», «поставка закрыта». Сервер сам повторяет правку снимка по
 * правилам браузера (`receiveProduct`, `applyCrossDock`, `placeBox`,
 * `attachBoxToPallet`, `openUnit`, `closeShipment`) и пропускает её через
 * общие правила записи стола (`mergeDeskWrite`: кто за столом, точная
 * сверка остатков).
 *
 * Номера ярлыков выдаёт только сервер. Места грузовой приёмки (`recv_cargo`)
 * и новую пустую тару (`recv_tote`: ярлык не напечатали заранее) заводит он
 * сам — стол печатает ярлык по его ответу.
 */

/* global module, require */
"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */
const { INVENTORY_KINDS } = require("./deskInventory");
const { requestDestination } = require("./destination");
const { overReceived } = require("./overageHold");
const { checkMarks } = require("./deskMarks");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const isId = (v) => typeof v === "string" && ID_RE.test(v);
const MAX_QTY = 100_000;
const DISCREPANCY = new Set(["shortage", "overage"]);
const OPEN = new Set(["new", "in_progress"]);

/** Тара, в которую сейчас собирают открытые заявки: принимать в неё нельзя. */
// Тара с нерешённым расхождением инвентаризации заморожена (`deskInventory.js`):
// приёмка в неё и перенос изменили бы состав, по которому решает старший.
const frozenBox = (data, boxId) =>
  list(data.disputes).some(
    (d) => !d.resolution && INVENTORY_KINDS.has(d.kind) && d.boxId === boxId,
  );
const inWork = (r, boxId) =>
  r.toteId === boxId && !r.packedAt && r.status !== "shipped" && r.status !== "cancelled";
const collecting = (data, boxId) => list(data.requests).some((r) => inWork(r, boxId));

/** Сколько штук товара в таре уже за заявками. */
const orderedInTote = (data, boxId, productId) =>
  list(data.requests)
    .filter((r) => r.toteId === boxId && !r.packedAt && r.status !== "shipped")
    .filter((r) => r.productId === productId)
    .reduce((n, r) => n + (Number(r.pickedQty) || 0), 0);

/** Тара, в которую уже принимали по этой поставке под заказы. */
function dockTote(data, box, shipment) {
  if (!shipment) return false;
  const lines = new Set(list(shipment.lines).map((l) => l.id));
  return list(data.receivingEvents).some(
    (e) => e.boxId === box.id && lines.has(e.expectedShipmentLineId),
  );
}

/**
 * Кроссдок (`dockQueue` в `src/lib/crossDock.ts`): какие заявки закроет товар
 * в этой таре приёмки. Сначала забронированные под поставку, потом по
 * старшинству; начатую в другой таре и другое назначение не берём. В таре
 * заказов лежит только товар заказов: лишняя штука на упаковке стала бы
 * «недостачей». Возвращает «заявка → сколько» или null, если `qty` целиком в
 * заявки не уходит. `only` — раздать одной названной заявке.
 */
function dockPlan(data, box, productId, qty, shipmentId, only) {
  const loose = list(box.lines).some(
    (l) => Number(l.qty) > orderedInTote(data, box.id, l.productId),
  );
  if (loose || qty < 1) return null;
  const started = list(data.requests).find((r) => inWork(r, box.id));
  let target = started ? requestDestination(started) : null;
  const mine = (r) => (r.reservedShipmentId === shipmentId ? 0 : 1);
  const order = list(data.requests)
    .filter((r) => r.productId === productId && OPEN.has(r.status))
    .filter((r) => only === undefined || r.id === only)
    .sort((a, b) => mine(a) - mine(b) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
  const took = new Map();
  let left = qty;
  for (const r of order) {
    if (!left) break;
    const need = (Number(r.qty) || 0) - (Number(r.pickedQty) || 0);
    if (need <= 0 || (r.toteId ? r.toteId !== box.id : Number(r.pickedQty) > 0)) continue;
    if (target !== null && requestDestination(r) !== target) continue;
    target = requestDestination(r);
    took.set(r.id, Math.min(need, left));
    left -= Math.min(need, left);
  }
  return left ? null : took;
}

/**
 * Приёмка с подсказкой (Кирилл 01.01.2027): стол называет заявку, ради которой
 * штука легла в тару на упаковку (`requestId`). Сервер верит не на слово: та же
 * поставка, тот же товар, заявка открыта, не начата в другой таре, назначение
 * как у остальных в таре, посторонних штук в ней нет. Заявку успели закрыть или
 * отменить — берём другую подходящую по общему правилу (`dockPlan`).
 */
const guidedPlan = (data, box, body, shipment) =>
  dockPlan(data, box, body.productId, body.qty, shipment.id, body.requestId) ??
  dockPlan(data, box, body.productId, body.qty, shipment.id);

/**
 * Принятое закрывает заявки по плану. Тара приёмки становится их тарой
 * (`toteId`), штуки остаются в ней: добор, упаковка и отмена идут как у
 * обычной сборки. Бронь, как и при сборке, снимает кабинет.
 */
function crossDock(data, took, boxId, at) {
  return {
    ...data,
    requests: list(data.requests).map((r) => {
      const take = took.get(r.id);
      if (!take) return r;
      const picked = (Number(r.pickedQty) || 0) + take;
      const full = picked >= (Number(r.qty) || 0);
      return {
        ...r,
        toteId: boxId,
        pickedQty: picked,
        status: full ? "done" : "in_progress",
        startedAt: r.startedAt ?? at,
        ...(full ? { pickedAt: r.pickedAt ?? at } : {}),
        updatedAt: at,
      };
    }),
  };
}

/**
 * Принятое в тару: строка в коробе, прирост строки поставки и событие
 * приёмки за того, кто за столом. Повтор (то же событие уже пришло снимком)
 * ничего не меняет.
 */
function applyRecvUnit(data, body, staffRef, who = {}) {
  const events = list(data.receivingEvents);
  if (events.some((e) => e.id === body.eventId)) return { data };
  const qty = body.qty;
  if (!isId(body.productId) || !isId(body.boxId) || !Number.isInteger(qty)) return { flag: "bad" };
  if (qty < 1 || qty > MAX_QTY) return { flag: "bad" };
  if (body.discrepancy !== undefined && !DISCREPANCY.has(body.discrepancy)) return { flag: "bad" };
  if (body.defect !== undefined && body.defect !== true) return { flag: "bad" };
  // Заявка — только вместе со строкой поставки: без неё сверять не с чем.
  if (body.requestId !== undefined && (!isId(body.requestId) || body.lineId === undefined)) {
    return { flag: "bad" };
  }
  // Само расхождение ставит сервер при записи (`markReceived` в
  // `deskStock.js`): со стола принимается только отметка недостачи.
  const product = list(data.products).find((p) => p.id === body.productId);
  if (!product) return { flag: "bad" };
  // Коды «Честного знака» (`deskMarks.js`): товар с отметкой — код на каждую
  // штуку или «нет кода»; уже принятые компанией коды — в `who.marksTaken`,
  // `who.marksLocked` — серверу нечем шифровать коды.
  const marks = checkMarks(product, body, who.marksTaken ?? new Map(), who.marksLocked === true);
  if (marks.flag) return marks;
  const boxes = list(data.boxes);
  const box = boxes.find((b) => b.id === body.boxId);
  // Тары или поставки уже нет, а штуки в руках есть: старшему, а не в мусор.
  if (!box) return { flag: "gone" };
  // Невскрытое место, тара на полке или тара сборки — не тара приёмки.
  if (box.sealed || box.address) return { flag: "tote" };
  if (frozenBox(data, box.id)) return { flag: "stock" };

  const shipments = list(data.expectedShipments);
  let shipment = null;
  if (body.shipmentId !== undefined) {
    shipment = shipments.find((s) => s.id === body.shipmentId);
    if (!shipment) return { flag: "gone" };
    if (shipment.status === "closed") return { flag: "late" };
  }
  if (body.lineId !== undefined) {
    const line = shipment && list(shipment.lines).find((l) => l.id === body.lineId);
    if (!line || line.productId !== body.productId) return { flag: "bad" };
  }
  // Один продавец: в поставке — товар её продавца, в таре приёмки — как в
  // таре сборки (`pickToteProblem`). Иначе товар одного продавца уехал бы
  // на полку под ярлыком другого.
  const partner = new Map(list(data.products).map((p) => [p.id, p.partnerId ?? ""]));
  const seller = (id) => (partner.has(id) ? partner.get(id) : `?${id}`);
  const own = seller(body.productId);
  const sellers = new Set(list(shipment?.lines).map((l) => seller(l.productId)));
  if (sellers.size > 0 && !sellers.has(own)) return { flag: "mixed" };
  if (list(box.lines).some((l) => Number(l.qty) > 0 && seller(l.productId) !== own)) {
    return { flag: "mixed" };
  }

  // Кроссдок решает поставка на сервере, а не стол; на приёмке с подсказкой
  // стол называет заявку, а сервер её проверяет (`guidedPlan`). Лишнее сверх заявленной
  // строки, брак и штуки без кода ЧЗ в заявки не уходят: они в карантине до
  // решения старшего (`overageHold.js`).
  const line = list(shipment?.lines).find((l) => l.id === body.lineId);
  const over = line ? overReceived(line, qty) : 0;
  const clean = body.defect !== true && marks.unmarked === 0 && over === 0;
  const took = !clean
    ? null
    : shipment && body.requestId !== undefined
      ? guidedPlan(data, box, body, shipment)
      : shipment?.crossDock
        ? dockPlan(data, box, body.productId, qty, shipment.id)
        : null;
  // В тару с заказами принимают только дальше, по той же поставке и
  // только то, что целиком уйдёт в заказы.
  if (collecting(data, box.id) && !(took && dockTote(data, box, shipment))) {
    return { flag: "tote" };
  }

  const at = body.at;
  const lines = list(box.lines);
  const nextLines = lines.some((l) => l.productId === body.productId)
    ? lines.map((l) => (l.productId === body.productId ? { ...l, qty: Number(l.qty) + qty } : l))
    : [...lines, { productId: body.productId, qty }];
  let out = {
    ...data,
    boxes: boxes.map((b) => (b === box ? { ...b, lines: nextLines } : b)),
    expectedShipments: shipment
      ? shipments.map((s) =>
          s === shipment
            ? {
                ...s,
                status: s.status === "pending" ? "receiving" : s.status,
                lines: list(s.lines).map((l) =>
                  l.id === body.lineId
                    ? { ...l, receivedQty: (Number(l.receivedQty) || 0) + qty }
                    : l,
                ),
              }
            : s,
        )
      : data.expectedShipments,
    receivingEvents: [
      ...events,
      {
        id: body.eventId,
        productId: body.productId,
        qty,
        boxId: box.id,
        staffId: staffRef,
        timestamp: at,
        ...(body.lineId !== undefined ? { expectedShipmentLineId: body.lineId } : {}),
        ...(body.discrepancy !== undefined ? { discrepancy: body.discrepancy } : {}),
      },
    ],
  };
  // Брак: на учёт в таре, спорным «брак» старшему, в карантин (`heldQty`) —
  // ни в сборку, ни в кроссдок, пока старший не решит.
  if (body.defect === true) {
    const id = `def-${body.eventId}`.slice(0, 100);
    if (!list(out.disputes).some((d) => d.id === id)) {
      out = {
        ...out,
        disputes: [
          ...list(out.disputes),
          {
            id,
            kind: "not_packable",
            boxId: box.id,
            ...(typeof box.barcode === "string" ? { toteCode: box.barcode } : {}),
            productId: body.productId,
            qty,
            raisedBy: staffRef,
            raisedAt: at,
          },
        ],
      };
    }
    return { data: out };
  }
  // Штуки без кода ЧЗ — спорным «Нет кода ЧЗ» старшему (Кирилл 05.12: «это
  // спорное старшему, как спорное, а не как брак»). До решения — в карантине,
  // как брак: продать такую штуку нельзя.
  if (marks.unmarked > 0) out = withNoMark(out, body, box, marks.unmarked, staffRef);
  if (took) out = crossDock(out, took, box.id, at);
  return { data: out, ...(marks.cis.length > 0 ? { marks } : {}) };
}

/** Id спорного «Нет кода ЧЗ» — от события приёмки: повтор не задвоит. */
const noMarkId = (eventId) => `nom-${eventId}`.slice(0, 100);

function withNoMark(data, body, box, qty, staffRef) {
  const id = noMarkId(body.eventId);
  if (list(data.disputes).some((d) => d.id === id)) return data;
  return {
    ...data,
    disputes: [
      ...list(data.disputes),
      {
        id,
        kind: "no_mark",
        boxId: box.id,
        ...(typeof box.barcode === "string" ? { toteCode: box.barcode } : {}),
        productId: body.productId,
        qty,
        raisedBy: staffRef,
        raisedAt: body.at,
      },
    ],
  };
}

/**
 * Снять `qty` штук товара из строк тары ровно один раз: по строкам с
 * остатком по порядку. Строк одного товара может быть две (проверки формы
 * этого не запрещают) — вычитать из каждой значило бы снять вдвое больше.
 */
function takeOut(lines, productId, qty) {
  let left = qty;
  return lines
    .map((l) => {
      if (left <= 0 || l.productId !== productId) return l;
      const n = Math.min(left, Number(l.qty) || 0);
      left -= n;
      return { ...l, qty: Number(l.qty) - n };
    })
    .filter((l) => Number(l.qty) > 0);
}

/**
 * Отмена своего скана приёмки (`recv_undo`, Кирилл 27.11): «принял 10, а было
 * 8» — последний скан снимается целиком, человек принимает верное число
 * заново. Отменить можно только свой скан и только пока тара на рампе: не
 * в ячейке, штуки ещё в ней (кроссдок не увёл), поставка не закрыта. Скан с
 * лишним или браком, по которому старший ещё не решил, — к старшему: спорное
 * без товара решать нечего. Сам скан из журнала не исчезает: рядом ложится
 * событие отмены (`undoes`), сверка остатков (`deskStock.js`) считает его
 * минусом принятого.
 */
function applyRecvUndo(data, body, staffRef) {
  if (!isId(body.eventId) || !isId(body.undoes)) return { flag: "bad" };
  const events = list(data.receivingEvents);
  if (events.some((e) => e.id === body.eventId)) return { data };
  if (events.some((e) => e.undoes === body.undoes)) return { data };
  const scan = events.find((e) => e.id === body.undoes && !e.undoes);
  if (!scan) return { flag: "bad" };
  if (scan.staffId !== staffRef) return { flag: "not_yours" };
  const qty = Number(scan.qty) || 0;
  const boxes = list(data.boxes);
  const box = boxes.find((b) => b.id === scan.boxId);
  const have = list(box?.lines)
    .filter((l) => l.productId === scan.productId)
    .reduce((n, l) => n + (Number(l.qty) || 0), 0);
  // Штуки, что уже за заявками (кроссдок), скан назад не забирает.
  const free = have - orderedInTote(data, scan.boxId, scan.productId);
  if (!box || box.address || box.sealed || free < qty || qty < 1) return { flag: "late" };
  const shipments = list(data.expectedShipments);
  const lineId = scan.expectedShipmentLineId;
  const shipment =
    typeof lineId === "string"
      ? shipments.find((s) => list(s.lines).some((l) => l.id === lineId))
      : null;
  if (shipment && shipment.status === "closed") return { flag: "late" };
  const held = list(data.disputes).some(
    (d) =>
      !d.resolution &&
      (d.id === `ovr-${scan.id}`.slice(0, 100) ||
        d.id === `def-${scan.id}`.slice(0, 100) ||
        d.id === noMarkId(scan.id)),
  );
  if (held) return { flag: "disputed" };
  if (frozenBox(data, box.id)) return { flag: "late" };

  return {
    data: {
      ...data,
      boxes: boxes.map((b) =>
        b === box
          ? {
              ...b,
              lines: takeOut(list(b.lines), scan.productId, qty),
            }
          : b,
      ),
      expectedShipments: shipment
        ? shipments.map((s) =>
            s === shipment
              ? {
                  ...s,
                  lines: list(s.lines).map((l) =>
                    l.id === lineId
                      ? { ...l, receivedQty: Math.max(0, (Number(l.receivedQty) || 0) - qty) }
                      : l,
                  ),
                }
              : s,
          )
        : data.expectedShipments,
      receivingEvents: [
        ...events,
        {
          id: body.eventId,
          undoes: scan.id,
          productId: scan.productId,
          qty,
          boxId: box.id,
          staffId: staffRef,
          timestamp: body.at,
        },
      ],
    },
  };
}

/** Вскрыть невскрытое место (паллету или короб). Уже вскрытое — то же самое. */
function applyRecvOpen(data, body) {
  if (!isId(body.unitId)) return { flag: "bad" };
  const pallet = list(data.pallets).find((p) => p.id === body.unitId);
  const box = list(data.boxes).find((b) => b.id === body.unitId);
  if (!pallet && !box) return { flag: "bad" };
  if (!(pallet ?? box).sealed) return { data };
  const open = (x) => {
    if (x.id !== body.unitId || !x.sealed) return x;
    const rest = { ...x };
    delete rest.sealed;
    return rest;
  };
  return pallet
    ? { data: { ...data, pallets: list(data.pallets).map(open) } }
    : { data: { ...data, boxes: list(data.boxes).map(open) } };
}

/**
 * Есть ли такая ячейка на плане: модуль на указанном этаже, а у этажа-алиаса
 * — на этаже-источнике (`Floor.aliasOf`).
 */
function cellExists(data, cell) {
  if (!isObject(cell) || !isId(cell.floorId) || !isId(cell.moduleId)) return false;
  if (!Number.isInteger(cell.shelfIndex) || !Number.isInteger(cell.cellIndex)) return false;
  if (cell.shelfIndex < 0 || cell.cellIndex < 0 || cell.shelfIndex > 999 || cell.cellIndex > 999) {
    return false;
  }
  const floors = isObject(data.warehouse) ? list(data.warehouse.floors) : [];
  const floor = floors.find((f) => f.id === cell.floorId);
  if (!floor) return false;
  // Этаж-алиас зеркалит раскладку источника: модули ищем у источника.
  const own = floor.aliasOf ? (floors.find((f) => f.id === floor.aliasOf) ?? floor) : floor;
  return list(own.modules).some((m) => m.id === cell.moduleId);
}

const sameCell = (a, b) =>
  isObject(a) &&
  isObject(b) &&
  a.moduleId === b.moduleId &&
  a.shelfIndex === b.shelfIndex &&
  a.cellIndex === b.cellIndex;

/**
 * Занята ли ячейка другим товаром (`buildOccupancy` + `onScanPlace`): в ней
 * лежит товар, которого нет в этой таре, — напрямую или в другой таре. Тот же
 * товар рядом — не конфликт, это докладка.
 */
function cellBusy(data, box, cell) {
  const mine = new Set(list(box.lines).map((l) => l.productId));
  const placements = isObject(data.placements) ? data.placements : {};
  for (const [productId, addr] of Object.entries(placements)) {
    if (sameCell(addr, cell) && !mine.has(productId)) return true;
  }
  return list(data.boxes).some(
    (b) =>
      b.id !== box.id &&
      sameCell(b.address, cell) &&
      list(b.lines).some((l) => Number(l.qty) > 0 && !mine.has(l.productId)),
  );
}

/**
 * Закрытая тара встаёт в ячейку. Переставить уже стоящую тару стол не
 * может: это перемещение, и решает его не приёмка.
 */
function applyRecvPlace(data, body) {
  if (!isId(body.boxId) || !cellExists(data, body.cell)) return { flag: "bad" };
  const boxes = list(data.boxes);
  const box = boxes.find((b) => b.id === body.boxId);
  if (!box) return { flag: "bad" };
  if (box.address) return sameCell(box.address, body.cell) ? { data } : { flag: "tote" };
  if (frozenBox(data, box.id)) return { flag: "stock" };
  if (box.sealed || collecting(data, box.id)) return { flag: "tote" };
  if (cellBusy(data, box, body.cell)) return { flag: "busy" };
  const c = body.cell;
  const address = {
    floorId: c.floorId,
    moduleId: c.moduleId,
    shelfIndex: c.shelfIndex,
    cellIndex: c.cellIndex,
  };
  return { data: { ...data, boxes: boxes.map((b) => (b === box ? { ...b, address } : b)) } };
}

/** Тара на паллете. Уже на этой — то же самое, на другой — нельзя. */
function applyRecvAttach(data, body) {
  if (!isId(body.boxId) || !isId(body.palletId)) return { flag: "bad" };
  const boxes = list(data.boxes);
  const pallets = list(data.pallets);
  const box = boxes.find((b) => b.id === body.boxId);
  const pallet = pallets.find((p) => p.id === body.palletId);
  if (!box || !pallet || pallet.sealed) return { flag: "bad" };
  if (frozenBox(data, box.id)) return { flag: "stock" };
  const ids = Array.isArray(pallet.boxIds) ? pallet.boxIds : [];
  if (box.palletId === pallet.id && ids.includes(box.id)) return { data };
  if (box.palletId && box.palletId !== pallet.id) return { flag: "bad" };
  return {
    data: {
      ...data,
      boxes: boxes.map((b) => (b === box ? { ...b, palletId: pallet.id } : b)),
      pallets: pallets.map((p) =>
        p === pallet && !ids.includes(box.id) ? { ...p, boxIds: [...ids, box.id] } : p,
      ),
    },
  };
}

/** Поставка принята. Уже закрытая — то же самое. */
function applyRecvClose(data, body) {
  if (!isId(body.shipmentId)) return { flag: "bad" };
  const shipments = list(data.expectedShipments);
  const shipment = shipments.find((s) => s.id === body.shipmentId);
  if (!shipment) return { flag: "bad" };
  if (shipment.status === "closed") return { data };
  return {
    data: {
      ...data,
      expectedShipments: shipments.map((s) =>
        s === shipment ? { ...s, status: "closed", closedAt: body.at } : s,
      ),
    },
  };
}

const MAX_UNITS = 200;
/** Мест на поставку без накладной; по накладной — до двух её объёмов. */
const MAX_PER_SHIPMENT = 300;
const count = (v) => (Number.isInteger(v) && v >= 0 && v <= MAX_UNITS ? v : null);
const declared = (v) =>
  v === undefined ? undefined : Number.isInteger(v) && v >= 0 && v <= 100_000 ? v : null;

/** Номера мест: `<событие>-p0…`, `<событие>-b0…` — повтор находит те же. */
const cargoIds = (eventId, n, tag) => Array.from({ length: n }, (_, i) => `${eventId}-${tag}${i}`);

/** Следующий номер ярлыка: больше и счётчика, и любого уже выданного кода. */
function nextSeq(seq, units, prefix) {
  const re = new RegExp(`^${prefix}(\\d+)$`);
  let top = Number.isInteger(seq) && seq > 0 ? seq : 0;
  for (const u of units) {
    const m = re.exec(String(u.barcode ?? "").toUpperCase());
    if (m) top = Math.max(top, Number(m[1]));
  }
  return top;
}

/**
 * Грузовая приёмка (`acceptCargo`): места поставки при водителе. Номера
 * ярлыков выдаёт сервер — из счётчика склада, под блокировкой снимка, — и
 * стол печатает ярлыки только после ответа. Два стола, принявшие машины
 * одновременно, получат разные номера.
 */
function applyRecvCargo(data, body, staffRef) {
  const nP = count(body.pallets);
  const nB = count(body.boxes);
  const dP = declared(body.declaredPallets);
  const dB = declared(body.declaredBoxes);
  if (nP === null || nB === null || nP + nB === 0 || dP === null || dB === null) {
    return { flag: "bad" };
  }
  if (!isId(body.shipmentId) || body.eventId.length > 80) return { flag: "bad" };
  const shipments = list(data.expectedShipments);
  const shipment = shipments.find((s) => s.id === body.shipmentId);
  if (!shipment || shipment.status === "closed") return { flag: "bad" };
  const pIds = cargoIds(body.eventId, nP, "p");
  const bIds = cargoIds(body.eventId, nB, "b");
  const pallets = list(data.pallets);
  const boxes = list(data.boxes);
  // Места этого события уже есть — значит, их завела другая операция: повтор
  // своей сервер узнаёт по ключу и сюда не пускает. Ответить местами чужого
  // события — второй комплект ярлыков на те же коды.
  if (pallets.some((p) => pIds.includes(p.id)) || boxes.some((b) => bIds.includes(b.id))) {
    return { flag: "bad" };
  }
  const at = body.at;
  let pSeq = nextSeq(data.palletSeq, pallets, "UK-PLT-");
  let bSeq = nextSeq(data.boxSeq, boxes, "UK-BOX-");
  const unit = (id, barcode, extra) => ({
    id,
    barcode,
    createdAt: at,
    ...extra,
    sealed: true,
    shipmentId: shipment.id,
  });
  const newPallets = pIds.map((id) => unit(id, `UK-PLT-${++pSeq}`, { boxIds: [] }));
  const newBoxes = bIds.map((id) => unit(id, `UK-BOX-${++bSeq}`, { lines: [] }));
  const prev = isObject(shipment.cargo) ? shipment.cargo : null;
  // Мест у поставки не больше разумного: пустые места товара не создают, но
  // раздувают снимок, и кабинет компании перестал бы сохраняться.
  const total = (Number(prev?.pallets) || 0) + (Number(prev?.boxes) || 0) + nP + nB;
  const said = (dP ?? prev?.declaredPallets ?? 0) + (dB ?? prev?.declaredBoxes ?? 0);
  if (total > Math.max(2 * said, MAX_PER_SHIPMENT)) return { flag: "bad" };
  const cargo = {
    declaredPallets: dP ?? prev?.declaredPallets,
    declaredBoxes: dB ?? prev?.declaredBoxes,
    pallets: (Number(prev?.pallets) || 0) + nP,
    boxes: (Number(prev?.boxes) || 0) + nB,
    at,
    staffId: staffRef,
  };
  for (const k of Object.keys(cargo)) if (cargo[k] === undefined) delete cargo[k];
  return {
    data: {
      ...data,
      pallets: [...pallets, ...newPallets],
      boxes: [...boxes, ...newBoxes],
      palletSeq: pSeq,
      boxSeq: bSeq,
      expectedShipments: shipments.map((s) =>
        s === shipment
          ? { ...s, status: s.status === "pending" ? "receiving" : s.status, cargo }
          : s,
      ),
    },
  };
}

/**
 * Пустой тары без места и без товара на складе не больше этого: тара
 * заводится одним нажатием, и без потолка стол раздул бы данные склада
 * пустыми ярлыками. Столько пустой тары у рампы не нужно никогда.
 */
const MAX_EMPTY_TOTES = 30;
const toteId = (eventId) => `${eventId}-t`;
// Пустая тара со стола (`-t`) считается и на месте: иначе цикл «завести →
// поставить пустой → завести» обходил бы потолок. Чужая пустая тара на
// полке (товар разобрали) — обычное дело склада, её не считаем.
const emptyTote = (data, b) =>
  (!b.address || String(b.id).endsWith("-t")) &&
  !b.sealed &&
  list(b.lines).every((l) => !(Number(l.qty) > 0)) &&
  !collecting(data, b.id);

/**
 * Новая тара на приёмке (`recv_tote`): ярлык не напечатали заранее. Номер —
 * из того же счётчика склада, что и у «Ярлыков» и грузовой приёмки, под
 * блокировкой снимка: два стола не получат один номер.
 */
function applyRecvTote(data, body) {
  if (body.eventId.length > 80) return { flag: "bad" };
  const boxes = list(data.boxes);
  const id = toteId(body.eventId);
  // Тара этого события уже есть — её завела другая операция с тем же
  // eventId: ответить ею значило бы выдать второй ярлык на тот же код.
  if (boxes.some((b) => b.id === id)) return { flag: "bad" };
  if (boxes.filter((b) => emptyTote(data, b)).length >= MAX_EMPTY_TOTES) {
    return { flag: "busy" };
  }
  const seq = nextSeq(data.boxSeq, boxes, "UK-BOX-") + 1;
  // Стол печатает ярлык сразу по ответу: «Ярлыки» не должны звать его
  // ненапечатанным.
  const tote = {
    id,
    barcode: `UK-BOX-${seq}`,
    createdAt: body.at,
    printedAt: body.at,
    printCount: 1,
    lines: [],
  };
  return { data: { ...data, boxes: [...boxes, tote], boxSeq: seq } };
}

/** Какую тару завело событие `recv_tote`. */
function toteMade(data, body) {
  const b = list(data.boxes).find((x) => x.id === toteId(body.eventId));
  return b ? { id: b.id, barcode: b.barcode } : undefined;
}

/** Какие места завело событие: стол печатает ярлыки по ответу сервера. */
function cargoMade(data, body) {
  const pick = (units, ids) =>
    ids.flatMap((id) => {
      const u = units.find((x) => x.id === id);
      return u ? [{ id: u.id, barcode: u.barcode }] : [];
    });
  const nP = count(body.pallets) ?? 0;
  const nB = count(body.boxes) ?? 0;
  return {
    pallets: pick(list(data.pallets), cargoIds(body.eventId, nP, "p")),
    boxes: pick(list(data.boxes), cargoIds(body.eventId, nB, "b")),
  };
}

module.exports = {
  applyRecvUnit,
  applyRecvUndo,
  applyRecvOpen,
  applyRecvPlace,
  applyRecvAttach,
  applyRecvClose,
  applyRecvCargo,
  applyRecvTote,
  cargoMade,
  toteMade,
  cellExists,
};
