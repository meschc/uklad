import { requestTarget } from "./destination";
import type { Box, ExpectedShipment, FulfillmentRequest, ReceivingEvent } from "./types";

/**
 * Кроссдок: товар с рампы закрывает ждущие заявки, минуя полку.
 *
 * Тара приёмки сама становится тарой заказа (`toteId`), и дальше всё идёт как
 * у обычной сборки: добор в ту же тару, упаковка, отмена. Раньше штуки
 * уходили из тары «в заявку» без места: заказ нельзя было ни добрать, ни
 * упаковать («Сломать Уклад», 24.12). То же считает сервер
 * (`crossDock` в `cabinet/deskReceive.js`).
 */
const inWork = (r: FulfillmentRequest, boxId: string) =>
  r.toteId === boxId && !r.packedAt && r.status !== "shipped" && r.status !== "cancelled";

/** В таре собирают заказы, ещё не упакованные. */
export const holdsOrders = (requests: readonly FulfillmentRequest[], boxId: string): boolean =>
  requests.some((r) => inWork(r, boxId));

/** Сколько штук товара в таре уже за заявками. */
export const orderedInTote = (
  requests: readonly FulfillmentRequest[],
  boxId: string,
  productId: string,
): number =>
  requests
    .filter((r) => r.toteId === boxId && !r.packedAt && r.status !== "shipped")
    .filter((r) => r.productId === productId)
    .reduce((n, r) => n + (r.pickedQty ?? 0), 0);

/**
 * Какие заявки закроет товар в этой таре приёмки, по порядку: сначала
 * забронированные под поставку, потом по старшинству. Заявку, начатую в другой
 * таре, не берём (заказ лежал бы в двух местах), другое назначение — тоже: на
 * столе упаковки такую тару не разложить. Их товар поедет на полку.
 *
 * В таре заказов лежит только товар заказов: лишняя штука на упаковке стала бы
 * «недостачей». Поэтому в тару с посторонним товаром заказы не собираем.
 *
 * `only` — раздать одной названной заявке (приёмка с подсказкой).
 */
export function dockQueue(
  requests: readonly FulfillmentRequest[],
  box: Box,
  productId: string,
  shipmentId?: string,
  only?: string,
): { id: string; need: number }[] {
  const loose = box.lines.some((l) => l.qty > orderedInTote(requests, box.id, l.productId));
  if (box.address || box.sealed || loose) return [];
  const started = requests.find((r) => inWork(r, box.id));
  let target = started && requestTarget(started);
  const mine = (r: FulfillmentRequest) =>
    shipmentId && r.reservedShipmentId === shipmentId ? 0 : 1;
  const out: { id: string; need: number }[] = [];
  const open = requests
    .filter((r) => r.productId === productId && (r.status === "new" || r.status === "in_progress"))
    .filter((r) => only === undefined || r.id === only)
    .sort((a, b) => mine(a) - mine(b) || a.createdAt - b.createdAt);
  for (const r of open) {
    const need = r.qty - (r.pickedQty ?? 0);
    if (need <= 0 || (r.toteId ? r.toteId !== box.id : (r.pickedQty ?? 0) > 0)) continue;
    if (target !== undefined && requestTarget(r) !== target) continue;
    target = requestTarget(r);
    out.push({ id: r.id, need });
  }
  return out;
}

/** Тара, в которую уже принимали по этой кроссдок-поставке: в неё принимают дальше. */
export function isDockTote(
  box: Box,
  shipment: ExpectedShipment | null | undefined,
  events: readonly ReceivingEvent[],
): boolean {
  if (!shipment?.crossDock) return false;
  const lines = new Set(shipment.lines.map((l) => l.id));
  return events.some(
    (e) =>
      e.boxId === box.id &&
      e.expectedShipmentLineId !== undefined &&
      lines.has(e.expectedShipmentLineId),
  );
}

/**
 * Скан не ляжет в тару заказов целиком: `n` — сколько в неё можно, остальное
 * (и брак, и лишнее) принимают в другую тару. `null` — можно принимать.
 */
export function dockSplit(
  requests: readonly FulfillmentRequest[],
  box: Box,
  scan: { productId: string; qty: number; held: boolean },
  shipmentId: string,
): { n: number } | null {
  const orders = holdsOrders(requests, box.id);
  if (scan.held) return orders ? { n: 0 } : null;
  const n = dockQueue(requests, box, scan.productId, shipmentId).reduce((m, q) => m + q.need, 0);
  if (scan.qty <= n || (!orders && n === 0)) return null;
  return { n };
}
