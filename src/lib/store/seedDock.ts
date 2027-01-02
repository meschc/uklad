import type { ExpectedShipment, FulfillmentRequest, Product } from "../types";
import { uid } from "../utils";
import { isLarge } from "../receivingGuide";

/**
 * Заказы Ozon на товар, который ещё едет: в поставке дня они ждут приёмки. На
 * них видно, как приёмщику подсказывают тару: мелкий товар, крупный,
 * мультизаказ; остальное в поставке — на хранение.
 *
 * Случайных чисел не берём: остальная история посева не сдвигается. Товар с
 * маркировкой пропускаем: его код с экрана демо не отсканировать.
 */
export function seedDockOrders(
  shipments: readonly ExpectedShipment[],
  products: readonly Product[],
  now: number,
): FulfillmentRequest[] {
  const due = shipments.find((s) => s.status === "pending");
  const goods = (due?.lines ?? [])
    .map((l) => products.find((p) => p.id === l.productId))
    .filter((p): p is Product => !!p && !p.marked);
  const small = goods.filter((p) => !isLarge(p));
  const large = goods.filter(isLarge);
  // Срок позже, чем у заявок на полке: сборщику первыми идут те, чей товар уже есть.
  const truckDate = now + 5 * 86_400_000;
  const order = (n: number, ...items: (Product | undefined)[]): FulfillmentRequest[] =>
    items
      .filter((p): p is Product => !!p)
      .map((p) => ({
        id: uid("req"),
        productId: p.id,
        qty: 1,
        source: "ozon",
        externalId: `45120${n}-0001-1`,
        truckDate,
        status: "new",
        createdAt: now - 3_600_000 + n,
        updatedAt: now - 3_600_000 + n,
      }));
  return [
    ...order(118, small[0]),
    ...order(119, small[0]),
    ...order(120, large[0]),
    ...order(121, small[1], large[0]),
  ];
}
