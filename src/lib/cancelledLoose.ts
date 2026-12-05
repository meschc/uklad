import type { Box, FulfillmentRequest } from "./types";

/**
 * Отменённое без места (Кирилл 05.12). Товар заявки, собранной без тары, —
 * кроссдок: с рампы сразу в заявку, полки у него не было, — после отмены не
 * лежит ни в таре, ни в посылке. Раньше он пропадал из виду: «Вернуть на
 * полку» видит только тару сборки. Теперь это «Спорное» с причиной «отмена,
 * места нет»: старший решает, куда его положить (`putBackCancelled`).
 *
 * Упакованное уже лежит в посылке: её вскрывают в тару в «Что это?»
 * (`ParcelOpen`), сюда она не попадает.
 */
export interface LooseGoods {
  request: FulfillmentRequest;
  qty: number;
}

/** Сколько штук отменённой заявки ещё без места. */
export function looseQty(r: FulfillmentRequest): number {
  if (r.status !== "cancelled" || r.toteId || r.packedAt || r.shipmentId) return 0;
  return Math.max(0, (r.pickedQty ?? 0) - (r.putBackQty ?? 0));
}

export function cancelledLoose(requests: readonly FulfillmentRequest[]): LooseGoods[] {
  return requests.flatMap((request) => {
    const qty = looseQty(request);
    return qty > 0 ? [{ request, qty }] : [];
  });
}

/**
 * Куда можно положить: открытая тара без адреса — та, что в работе. Тару на
 * полке не берём: товар лёг бы на место, которое никто не сканировал.
 */
export const putBackTargets = (boxes: readonly Box[]): Box[] =>
  boxes.filter((b) => !b.sealed && !b.address);
