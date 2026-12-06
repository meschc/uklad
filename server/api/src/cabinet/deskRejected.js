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
 * Мусор и отказ по праву спорного не заводят, у открытых есть потолок.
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
  // Коды ЧЗ (`deskMarks.js`): стол сверил код, сервер — нет (код уже принят
  // с другого стола, другой GTIN). Штука в таре, а на учёт не легла.
  "mark",
  "mark_dup",
  // Серверу нечем шифровать коды (нет ключа): штука в таре, на учёт не легла.
  "mark_key",
]);

/** Сверх стольких открытых на склад и стольких за пачку — не заводим. */
const MAX_OPEN = 200;
const MAX_PER_BATCH = 5;

const str = (v) => (typeof v === "string" ? v.slice(0, 100) : undefined);
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Спорное по отказу или `null`, если эта операция не о факте. Ссылки —
 * только на то, что есть на этом складе: чужой или выдуманный id не кладём.
 */
function rejectedDispute(op, reason, staffRef, state = {}, now = Date.now()) {
  if (!PHYSICAL.has(op.kind) || !FACT_REASONS.has(reason) || !staffRef) return null;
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
  const at = Number(b.at);
  const out = {
    id: `rej-${String(op.key).slice(0, 90)}`,
    kind: "op_rejected",
    opKind: op.kind,
    opReason: reason,
    qty,
    raisedBy: staffRef,
    raisedAt: Number.isFinite(at) ? at : now,
  };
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
  const code = str(b.code) ?? str(b.outboundCode) ?? str(b.sortCode);
  if (productId && products.has(productId)) out.productId = productId;
  if (boxId && boxes.has(boxId)) out.boxId = boxId;
  if (code && codes.has(code)) out.toteCode = code;
  return out;
}

/**
 * Дописать спорное в снимок, если его ещё нет и не упёрлись в потолок.
 * `batch` — сколько уже завели этой пачкой (считает вызывающий).
 */
function withRejected(state, op, reason, staffRef, now, batch = 0) {
  if (batch >= MAX_PER_BATCH) return state;
  const d = rejectedDispute(op, reason, staffRef, state, now);
  if (!d) return state;
  const all = list(state.disputes);
  if (all.some((x) => x && x.id === d.id)) return state;
  const open = all.filter((x) => x && x.kind === "op_rejected" && !x.resolution).length;
  // Сверх потолка отказ остаётся строкой журнала операций стола (`desk_ops`).
  if (open >= MAX_OPEN) return state;
  return { ...state, disputes: [...all, d] };
}

module.exports = { rejectedDispute, withRejected, PHYSICAL, FACT_REASONS, MAX_OPEN, MAX_PER_BATCH };
