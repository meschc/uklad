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

/** Причины, при которых руками ничего не сделано или это повтор. */
const NOT_A_FACT = new Set(["duplicate"]);

const str = (v) => (typeof v === "string" ? v.slice(0, 100) : undefined);

/** Спорное по отказу или `null`, если эта операция не о факте. */
function rejectedDispute(op, reason, staffRef) {
  if (!PHYSICAL.has(op.kind) || NOT_A_FACT.has(reason) || !staffRef) return null;
  const b = op.body ?? {};
  // Пересчёт несёт найденное строками: сколько штук и какой товар — из них.
  const lines = Array.isArray(b.lines) ? b.lines.filter((l) => l && Number(l.qty) > 0) : [];
  const fromLines = lines.reduce((n, l) => n + Math.floor(Number(l.qty)), 0);
  const qty =
    fromLines > 0
      ? fromLines
      : Number.isFinite(Number(b.qty)) && Number(b.qty) > 0
        ? Number(b.qty)
        : 1;
  const one = lines.length === 1 ? str(lines[0].productId) : undefined;
  const out = {
    id: `rej-${String(op.key).slice(0, 90)}`,
    kind: "op_rejected",
    opKind: op.kind,
    opReason: String(reason).slice(0, 40),
    qty,
    raisedBy: staffRef,
    raisedAt: Number(b.at),
  };
  for (const [k, v] of [
    ["productId", str(b.productId) ?? one],
    ["boxId", str(b.toteId) ?? str(b.boxId)],
    ["toteCode", str(b.code) ?? str(b.outboundCode) ?? str(b.sortCode)],
  ]) {
    if (v) out[k] = v;
  }
  return out;
}

/** Дописать спорное в снимок, если его ещё нет. */
function withRejected(state, op, reason, staffRef) {
  const d = rejectedDispute(op, reason, staffRef);
  if (!d) return state;
  const list = Array.isArray(state.disputes) ? state.disputes : [];
  if (list.some((x) => x && x.id === d.id)) return state;
  return { ...state, disputes: [...list, d] };
}

module.exports = { rejectedDispute, withRejected, PHYSICAL };
