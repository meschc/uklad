import { liveReceipts } from "./recvUndo";
import type { Box, CellAddress, FulfillmentRequest, ReceivingEvent } from "./types";

/**
 * Был ли товар на складе: лежит сейчас, принимался или по нему есть заявка.
 *
 * Такой товар нельзя удалить и нельзя переписать на другого продавца
 * (Сломать Уклад 24.12). Удаление уносит остаток в никуда, а счёт продавцу
 * берёт продавца по карточке товара: удалили или сменили продавца — прошлый
 * месяц прежнего продавца молча худеет до нуля. Чистое правило, о хранилище
 * не знает: его зовут репозиторий каталога и тесты.
 */
export interface ProductFacts {
  placements: Record<string, CellAddress>;
  boxes: Box[];
  receivingEvents: ReceivingEvent[];
  requests: FulfillmentRequest[];
}

export function productsWithHistory(f: ProductFacts, ids: readonly string[]): string[] {
  const want = new Set(ids);
  const hit = new Set<string>();
  // Лежит где угодно: в ячейке или в таре — с адресом или без (тара сборки,
  // приёмки, упаковки тоже держит товар).
  for (const id of Object.keys(f.placements)) if (want.has(id)) hit.add(id);
  for (const b of f.boxes)
    for (const l of b.lines) if (want.has(l.productId) && l.qty > 0) hit.add(l.productId);
  for (const e of liveReceipts(f.receivingEvents)) if (want.has(e.productId)) hit.add(e.productId);
  for (const r of f.requests) if (want.has(r.productId)) hit.add(r.productId);
  return ids.filter((id) => hit.has(id));
}
