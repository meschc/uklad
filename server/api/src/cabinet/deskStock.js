/**
 * Остатки со стола: сверка до и после записи.
 *
 * Пока кабинет живёт снимком (ADR 0010), стол присылает тару, короба
 * отгрузки и размещения целиком. Без сверки за столом можно было бы
 * «нарисовать» товар в таре или тихо убрать его. Таблиц остатков ещё нет,
 * поэтому сервер сверяет движение по каждому товару:
 *
 *   ушло из тары (D) = принято новыми событиями приёмки − прирост в таре.
 *
 * Прибавиться в таре без приёмки он может одним путём: старший оприходовал
 * излишек инвентаризации (`adopted`, вычитается из правой части).
 *
 * Товар уходит из тары только в работу: в собранное по заявкам (`pickedQty`),
 * в короб отгрузки, в списание недостачи (решение старшего) или снятием
 * размещения со склада. Поэтому, ровно:
 *
 *   D = Δ коробов отгрузки + Δ собранного + списано − снято размещений.
 *
 * Без допусков: «собрано», которое не ушло с полки, — та же штука в двух
 * местах, и после рейса она уехала бы, оставаясь на полке.
 *
 * Собранное в тару (у заявки есть `toteId`) в эти границы не входит: штука
 * осталась в коробах, только переехала с полки в тару. Зато прирост
 * собранного в тару должен найтись приростом в этой таре (или в коробе
 * отгрузки, если упаковали в той же записи).
 *
 * Равенство не даёт ни создать товар из ничего, ни убрать его без следа.
 * Перекладывание между тарами сумму не меняет. Кроссдок: принятое остаётся в
 * таре приёмки, она становится тарой заявок (`crossDock` в `deskReceive.js`).
 *
 * Отдельно, по записям:
 *   · события приёмки только дописываются, только за того, кто за столом, и
 *     только на товар из каталога; расхождение решает сервер (`markReceived`):
 *     принятое без строки поставки или сверх ожидаемого — `overage`;
 *   · рейсы только дописываются: уехавшее не перепишешь;
 *   · уехавший короб отгрузки не меняется, открытый не удаляется и не худеет;
 *   · размещение стол может только снять (сборка с ячейки), а не поставить.
 */

/* global module */
"use strict";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);
const byId = (v) => new Map(list(v).map((x) => [x.id, x]));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Сколько штук в строках — по товарам; `sign` = −1 вычитает. */
function linesBy(rows, out = new Map(), sign = 1) {
  for (const row of rows) {
    for (const l of list(row.lines)) {
      out.set(l.productId, (out.get(l.productId) ?? 0) + sign * num(l.qty));
    }
  }
  return out;
}

/** Дописать новые записи, прежние оставить как были. */
function appendOnly(current, incoming, allow) {
  const known = byId(current);
  const added = list(incoming).filter(
    (x) => typeof x.id === "string" && !known.has(x.id) && allow(x),
  );
  return [...list(current), ...added];
}

/** Короба отгрузки: уехавший не меняется, открытый не удаляется и не худеет. */
function mergeOutbound(current, incoming) {
  if (!Array.isArray(incoming)) return list(current);
  const next = byId(incoming);
  const kept = list(current).map((b) => {
    const n = next.get(b.id);
    if (!n || b.shipmentId) return b;
    const now = linesBy([n]);
    for (const [p, q] of linesBy([b])) if ((now.get(p) ?? 0) < q) return b;
    return n;
  });
  const known = byId(current);
  const fresh = list(incoming).filter((b) => typeof b.id === "string" && !known.has(b.id));
  return [...kept, ...fresh];
}

/** Размещения: стол только снимает (сборка с ячейки), не ставит и не двигает. */
function mergePlacements(current, incoming) {
  const cur = isObject(current) ? current : {};
  if (!isObject(incoming)) return cur;
  const out = {};
  for (const [p, addr] of Object.entries(cur)) if (p in incoming) out[p] = addr;
  return out;
}

const add = (m, k, n) => m.set(k, (m.get(k) ?? 0) + n);

/**
 * Расхождение у новых событий приёмки ставит сервер, а не стол: приёмка —
 * единственная дверь, через которую товар появляется. Принятое без строки
 * поставки или сверх ожидаемого по строке (с тем, что уже принято на
 * сервере) — `overage`, его видно в акте расхождений и в аналитике.
 * Недостачу стол может отметить сам, если строка действительно не добрана:
 * она товара не создаёт.
 */
function receivedOver(shipments, events, known) {
  const lines = new Map();
  for (const s of list(shipments)) {
    for (const l of list(s.lines)) lines.set(l.id, l);
  }
  const got = new Map();
  const over = new Map();
  for (const e of events) {
    // Отмена скана — не приёмка: ни лишнего, ни расхождения у неё нет.
    if (known.has(e.id) || e.undoes) continue;
    const line =
      typeof e.expectedShipmentLineId === "string" && lines.get(e.expectedShipmentLineId);
    if (!line || line.productId !== e.productId) {
      over.set(e.id, e.qty);
      continue;
    }
    const id = e.expectedShipmentLineId;
    const was = got.has(id) ? got.get(id) : num(line.receivedQty);
    got.set(id, was + e.qty);
    // Сверх строки — только то, что вышло за ожидаемое.
    const extra = Math.min(e.qty, was + e.qty - num(line.expectedQty));
    if (extra > 0) over.set(e.id, extra);
  }
  return over;
}

function markReceived(shipments, events, known) {
  const over = receivedOver(shipments, events, known);
  return events.map((e) => {
    if (known.has(e.id) || e.undoes) return e;
    const rest = { ...e };
    delete rest.discrepancy;
    if (over.has(e.id)) return { ...rest, discrepancy: "overage" };
    return e.discrepancy === "shortage" ? { ...rest, discrepancy: "shortage" } : rest;
  });
}

/**
 * Лишнее с приёмки — спорным старшему (`receive_overage`): сколько вышло за
 * строку поставки (без строки — всё принятое). Заводит его только сервер,
 * id из события приёмки — повтор не задвоит. Старший оставляет товар на
 * складе (`accepted`) или списывает — вернули поставщику.
 */
function overageDisputes(shipments, events, known, boxes, existing) {
  const over = receivedOver(shipments, events, known);
  const have = new Set(list(existing).map((d) => d.id));
  const code = new Map(list(boxes).map((b) => [b.id, b.barcode]));
  const lineOf = new Map(
    list(shipments).flatMap((s) => list(s.lines).map((l) => [l.id, l.productId])),
  );
  const out = [];
  for (const e of events) {
    const qty = over.get(e.id);
    const id = `ovr-${e.id}`.slice(0, 100);
    if (!qty || have.has(id)) continue;
    out.push({
      id,
      kind: "receive_overage",
      boxId: e.boxId,
      ...(typeof code.get(e.boxId) === "string" ? { toteCode: code.get(e.boxId) } : {}),
      productId: e.productId,
      qty,
      // Сверх заявленной строки — в карантин до решения (`overageHold.js`).
      ...(lineOf.get(e.expectedShipmentLineId) === e.productId
        ? { lineId: e.expectedShipmentLineId }
        : {}),
      raisedBy: e.staffId,
      raisedAt: e.timestamp,
    });
  }
  return out;
}
const WRITE_OFF = new Set([
  "shortage",
  "not_packable",
  "no_mark",
  "receive_overage",
  "inventory_short",
]);

/**
 * Свести остатки стола. `merged` — запись после остальных правил (заявки и
 * спорное уже сверены), `current` — что на сервере. Возвращает поля, которые
 * стол пишет по своим правилам, и товары, по которым движение не сошлось.
 */
function mergeDeskStock(current, merged, people) {
  const catalog = new Set(list(current.products).map((p) => p.id));
  let receivingEvents = appendOnly(
    current.receivingEvents,
    merged.receivingEvents,
    (e) =>
      people.present.has(e.staffId) &&
      Number.isInteger(e.qty) &&
      e.qty > 0 &&
      e.qty <= 100_000 &&
      catalog.has(e.productId),
  );
  const knownEvents = byId(current.receivingEvents);
  const overage = overageDisputes(
    current.expectedShipments,
    receivingEvents,
    knownEvents,
    merged.boxes,
    [...list(current.disputes), ...list(merged.disputes)],
  );
  receivingEvents = markReceived(current.expectedShipments, receivingEvents, knownEvents);
  const shipments = appendOnly(current.shipments, merged.shipments, (s) =>
    people.present.has(s.staffId),
  );
  const outboundBoxes = mergeOutbound(current.outboundBoxes, merged.outboundBoxes);
  const placements = mergePlacements(current.placements, merged.placements);
  const out = { receivingEvents, shipments, outboundBoxes, placements };
  if (overage.length > 0) out.disputes = [...list(merged.disputes), ...overage];

  // По каждому товару: сколько ушло из тары и куда это могло уйти.
  const boxNet = linesBy(list(current.boxes), linesBy(list(merged.boxes)), -1);
  const outNet = linesBy(list(current.outboundBoxes), linesBy(outboundBoxes), -1);
  const received = new Map();
  // Отмена скана приёмки (`recv_undo`) — минус принятого: товар ушёл из тары
  // туда же, откуда пришёл.
  for (const e of receivingEvents) {
    if (!knownEvents.has(e.id)) add(received, e.productId, e.undoes ? -e.qty : e.qty);
  }
  // Собранное без тары уходит из коробов («снято в заявку»), собранное в
  // тару остаётся в коробах: полка −1, тара +1. Поэтому второе не даёт
  // права убрать товар, а должно найтись в таре (или уже в коробе отгрузки).
  const picked = new Map();
  const pickedToTote = new Map();
  const totes = new Set();
  const before = byId(current.requests);
  // Положенное старшим обратно в тару (`putBackQty`) — уже не «у заявки»:
  // собранное без тары считаем за вычетом него.
  const held = (r) => num(r?.pickedQty) - (r?.toteId ? 0 : num(r?.putBackQty));
  for (const r of list(merged.requests)) {
    const d = held(r) - held(before.get(r.id));
    if (!d) continue;
    if (r.toteId) {
      add(pickedToTote, r.productId, d);
      totes.add(r.toteId);
    } else add(picked, r.productId, d);
  }
  const toteGain = new Map();
  const wasBox = byId(current.boxes);
  for (const b of list(merged.boxes)) {
    if (!totes.has(b.id)) continue;
    const was = linesBy(wasBox.has(b.id) ? [wasBox.get(b.id)] : []);
    for (const [p, q] of linesBy([b])) {
      if (q > (was.get(p) ?? 0)) add(toteGain, p, q - (was.get(p) ?? 0));
    }
  }
  const writtenOff = new Map();
  const wasOpen = byId(current.disputes);
  for (const d of list(merged.disputes)) {
    const prev = wasOpen.get(d.id);
    // Списать можно недостачу и брак: и то и другое лежит в таре на учёте.
    if (prev && !prev.resolution && d.resolution === "written_off" && WRITE_OFF.has(d.kind)) {
      add(writtenOff, d.productId, num(d.qty));
    }
  }
  // Излишек по инвентаризации, оприходованный старшим: товар в таре
  // прибавился, и это единственный путь, на котором он появляется вне приёмки.
  const adopted = new Map();
  for (const d of list(merged.disputes)) {
    const prev = wasOpen.get(d.id);
    if (prev && !prev.resolution && d.resolution === "accepted" && d.kind === "inventory_over") {
      add(adopted, d.productId, num(d.qty));
    }
  }
  const unplaced = new Map();
  for (const p of Object.keys(isObject(current.placements) ? current.placements : {})) {
    if (!(p in placements)) unplaced.set(p, 1);
  }

  const ids = new Set([
    ...boxNet.keys(),
    ...outNet.keys(),
    ...received.keys(),
    ...picked.keys(),
    ...pickedToTote.keys(),
    ...adopted.keys(),
  ]);
  const mismatch = [];
  for (const p of ids) {
    const left = (received.get(p) ?? 0) - (boxNet.get(p) ?? 0);
    const o = outNet.get(p) ?? 0;
    const pk = picked.get(p) ?? 0;
    // Ушедшее из коробов пришло ровно туда, куда могло: в короб отгрузки, в
    // собранное без тары, в списание старшим. Снятое с ячейки размещения в
    // коробах не лежало — его сборка в коробы не возвращает.
    const want = o + pk + (writtenOff.get(p) ?? 0) - (unplaced.get(p) ?? 0) - (adopted.get(p) ?? 0);
    const intoTote = (pickedToTote.get(p) ?? 0) > (toteGain.get(p) ?? 0) + Math.max(0, o);
    if (o < 0 || left !== want || intoTote) mismatch.push(p);
  }
  return { out, mismatch };
}

/**
 * Что откатывается целиком, если движение не сошлось: вся работа с товаром.
 * Отметки смены и задания остаются — от остатков они не зависят.
 */
const STOCK_KEYS = [
  "expectedShipments",
  "receivingEvents",
  "boxes",
  "pallets",
  "boxSeq",
  "palletSeq",
  "receiving",
  "requests",
  "shipments",
  "placements",
  "outboundBoxes",
  "disputes",
];

module.exports = { mergeDeskStock, markReceived, overageDisputes, STOCK_KEYS };
