/* global module */
"use strict";

/**
 * Отказ операции о сделанном руками → «Спорное» (правило Кирилла 05.12:
 * товар не может пропасть в никуда).
 *
 * Стол шлёт операцию о том, что человек уже сделал: снял штуку в тару,
 * упаковал, принял, поставил тару в ячейку, положил посылку на место,
 * пересчитал. Сервер может её отклонить позже — стол был без связи, заказ
 * успели отменить, остатки не сошлись. Учёт тогда верный, но в руках одно, а
 * в учёте другое, и раньше это было видно только в журнале. Теперь отказ
 * такой операции заводит спорное «операция не прошла» (`op_rejected`): его
 * видит старший, сверяет руками и закрывает. Товар это решение не двигает.
 *
 * Повтор той же операции (тот же ключ) второго спорного не заводит.
 * Мусор и отказ по праву спорного не заводят. Одинаковые отказы копятся в
 * одной строке с количеством, строк — с потолком, а число не теряется.
 */
const PHYSICAL = new Set([
  "pick_unit",
  "pack_done",
  "recv_unit",
  "recv_place",
  "sort_place",
  "inv_count",
  "inv_cell",
]);

/**
 * Причины «факт есть, учёт не принял» — белым списком (замечание
 * «Безопасности»): мусор (`bad`), повтор, отказ по праву или процессу
 * спорного не заводят, иначе стол со своим пропуском завалил бы «Спорное».
 */
const FACT_REASONS = new Set([
  "stock",
  "late",
  "tote",
  "place",
  "busy",
  "mixed",
  "cancelled",
  "label",
  "open",
  // Тару или поставку убрали, пока стол был без связи.
  "gone",
  // Коды ЧЗ (`deskMarks.js`): стол сверил код, сервер — нет (код уже принят
  // с другого стола, другой GTIN). Штука в таре, а на учёт не легла.
  "mark",
  "mark_dup",
  // Серверу нечем шифровать коды (нет ключа): штука в таре, на учёт не легла.
  "mark_key",
]);

/**
 * Вход не подтверждён: бейдж истёк, пока стол был без связи, за столом уже
 * другой, прошли сутки или спешат часы стола. Кто работал, сервер не знает,
 * поэтому в учёт и на чьё-то имя работа не ложится, но и не пропадает.
 */
const UNVERIFIED_REASONS = new Set(["nobody", "not_present", "backdated", "time"]);
/** Что из такой работы несут старшему: всё, где товар двигали руками. */
const UNVERIFIED_KINDS = new Set([
  ...PHYSICAL,
  "pick_undo",
  "pick_missing",
  "recv_undo",
  "pack_merge",
  "pack_move",
  "cancel_putback",
  "ship_run",
]);
/** Кто завёл такое спорное: стол, а не сотрудник. */
const DESK = "desk";
/** Строк на стол: дальше работа копится одной строкой «прочее». */
const MAX_DESK_ROWS = 50;
const MAX_QTY = 100_000;
const MAX_BACK_MS = 30 * 24 * 60 * 60 * 1000;

/** Открытых строк на сотрудника и на склад: дальше — его строка «прочее». */
const MAX_STAFF_ROWS = 50;
const MAX_OPEN = 200;
/** Скан на штуку: одинаковые отказы складываются. Остальное — не сумма. */
const PER_UNIT = new Set(["pick_unit", "recv_unit"]);

/**
 * Рейс из очереди: машина уже уехала, а учёт рейс не принял. Свежий отказ стол
 * показывает сам, пока машина у ворот, — спорное заводит только опоздавший.
 */
const LATE_SHIP_MS = 5 * 60 * 1000;
const lateShip = (op, reason, now) =>
  op.kind === "ship_run" &&
  now - Number(op.body?.at) > LATE_SHIP_MS &&
  (reason === "unpacked" || FACT_REASONS.has(reason));

const str = (v) => (typeof v === "string" ? v.slice(0, 100) : undefined);
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Что сделали руками: сколько, какой товар и тара. Ссылки — только на то, что
 * есть на этом складе: чужой или выдуманный id не кладём.
 */
function factOf(op, state) {
  const b = op.body ?? {};
  // Пересчёт несёт найденное строками: сколько штук и какой товар — из них.
  const lines = list(b.lines).filter((l) => l && Number(l.qty) > 0);
  const fromLines = lines.reduce((n, l) => n + Math.floor(Number(l.qty)), 0);
  const qty =
    fromLines > 0
      ? fromLines
      : Number.isFinite(Number(b.qty)) && Number(b.qty) > 0
        ? Math.floor(Number(b.qty))
        : 1;
  // Рейс: сколько мест погрузили, а одно место — ещё и его кодом.
  const units = op.kind === "ship_run" ? list(b.units).filter((u) => typeof u === "string") : [];
  const out = { qty: units.length || qty };
  const products = new Set(list(state.products).map((p) => p && p.id));
  const boxes = new Set(list(state.boxes).map((x) => x && x.id));
  const codes = new Set(
    [
      ...list(state.boxes).map((x) => x && x.barcode),
      ...list(state.outboundBoxes).map((x) => x && x.code),
    ].filter((c) => typeof c === "string"),
  );
  const productId = str(b.productId) ?? (lines.length === 1 ? str(lines[0].productId) : undefined);
  const boxId = str(b.toteId) ?? str(b.boxId);
  const unit = units.length === 1 ? str(units[0]) : undefined;
  const code = str(b.code) ?? str(b.outboundCode) ?? str(b.sortCode) ?? unit;
  if (productId && products.has(productId)) out.productId = productId;
  if (boxId && boxes.has(boxId)) out.boxId = boxId;
  if (code && codes.has(code)) out.toteCode = code;
  return out;
}

const disputeId = (op) => `rej-${String(op.key).slice(0, 90)}`;

/** Спорное по отказу или `null`, если эта операция не о факте. */
function rejectedDispute(op, reason, staffRef, state = {}, now = Date.now()) {
  const fact = PHYSICAL.has(op.kind) && FACT_REASONS.has(reason);
  if ((!fact && !lateShip(op, reason, now)) || !staffRef) return null;
  const at = Number(op.body?.at);
  const { qty, ...refs } = factOf(op, state);
  return {
    id: disputeId(op),
    kind: "op_rejected",
    opKind: op.kind,
    opReason: reason,
    qty,
    raisedBy: staffRef,
    raisedAt: Number.isFinite(at) ? at : now,
    ...refs,
  };
}

/** Строка подросла: штук больше, время — самое раннее. */
const grow = (row, qty, at) => ({
  ...row,
  qty: Math.min(row.qty + qty, MAX_QTY),
  raisedAt: Math.min(row.raisedAt, at),
});
const swap = (state, was, now) => ({
  ...state,
  disputes: state.disputes.map((x) => (x === was ? now : x)),
});

/**
 * Дописать спорное в снимок. Одинаковые сканы одного сотрудника (товар, тара,
 * причина) копятся в одной открытой строке: пятнадцать лишних кружек — одна
 * строка на пятнадцать штук. Сверх потолка строк копится «прочее».
 */
function withRejected(state, op, reason, staffRef, now) {
  const d = rejectedDispute(op, reason, staffRef, state, now);
  if (!d) return state;
  const all = list(state.disputes);
  if (all.some((x) => x && x.id === d.id)) return state;
  const qty = Math.min(d.qty, MAX_QTY);
  // Строки непризнанных столов сюда не считаются: у них свой потолок, и
  // чужой стол не займёт место обычных отказов.
  const open = all.filter(
    (x) => x && x.kind === "op_rejected" && !x.resolution && x.raisedBy !== DESK,
  );
  const mine = open.filter((x) => x.raisedBy === staffRef);
  if (PER_UNIT.has(d.opKind)) {
    const same = ["opKind", "opReason", "productId", "boxId", "toteCode"];
    const into = mine.find((x) => same.every((k) => x[k] === d[k]));
    if (into) return swap(state, into, grow(into, qty, d.raisedAt));
  }
  if (mine.length < MAX_STAFF_ROWS && open.length < MAX_OPEN) {
    return { ...state, disputes: [...all, { ...d, qty }] };
  }
  const other = mine.find((x) => x.opKind === "other");
  if (other) return swap(state, other, grow(other, qty, d.raisedAt));
  const { id, kind, opReason, raisedBy, raisedAt } = d;
  return {
    ...state,
    disputes: [...all, { id, kind, opKind: "other", opReason, qty, raisedBy, raisedAt }],
  };
}

/**
 * Работа без подтверждённого входа — в «Спорное» с временем и устройством.
 * Имя, которое назвал стол, пишется отдельно (`claimedBy`): это слова стола,
 * а не вход по бейджу.
 *
 * За часы без связи сканов бывает сотни, поэтому одинаковая работа одного
 * стола копится в одной открытой строке (`qty` растёт). Сверх потолка строк
 * она копится одной строкой «прочее»: число не теряется никогда. Решённая
 * строка не растёт — после решения старшего заводится новая.
 */
function withUnverified(state, op, reason, device, now) {
  if (!UNVERIFIED_KINDS.has(op.kind) || !UNVERIFIED_REASONS.has(reason)) return state;
  const b = op.body ?? {};
  const fact = factOf(op, state);
  const qty = Math.min(fact.qty, MAX_QTY);
  const at = Number(b.at);
  const row = {
    kind: "op_rejected",
    opKind: op.kind,
    opReason: reason,
    raisedBy: DESK,
    // Часы стола могут врать: будущее и давнее заменяем временем приёма.
    raisedAt: at <= now && at > now - MAX_BACK_MS ? at : now,
    ...(typeof device === "string" && device ? { deskRef: device } : {}),
    ...(list(state.warehouse?.staff).some((m) => m && m.id === b.staffId)
      ? { claimedBy: b.staffId }
      : {}),
    ...(fact.productId ? { productId: fact.productId } : {}),
    ...(fact.boxId ? { boxId: fact.boxId } : {}),
    ...(fact.toteCode ? { toteCode: fact.toteCode } : {}),
  };
  const all = list(state.disputes);
  const mine = all.filter(
    (x) => x && x.raisedBy === DESK && !x.resolution && x.deskRef === row.deskRef,
  );
  const same = ["opKind", "opReason", "claimedBy", "productId", "boxId", "toteCode"];
  let into = mine.find((x) => same.every((k) => x[k] === row[k]));
  let fresh = row;
  if (!into && mine.length >= MAX_DESK_ROWS) {
    into = mine.find((x) => x.opKind === "other");
    fresh = { kind: row.kind, opKind: "other", opReason: reason, raisedBy: DESK };
    fresh.raisedAt = row.raisedAt;
    if (row.deskRef) fresh.deskRef = row.deskRef;
  }
  if (into) return swap(state, into, grow(into, qty, row.raisedAt));
  return { ...state, disputes: [...all, { id: disputeId(op), ...fresh, qty }] };
}

module.exports = {
  rejectedDispute,
  withRejected,
  withUnverified,
  PHYSICAL,
  FACT_REASONS,
  UNVERIFIED_KINDS,
  MAX_OPEN,
  MAX_STAFF_ROWS,
  MAX_DESK_ROWS,
};
