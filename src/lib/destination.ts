import type { FulfillmentRequest } from "./types";

/**
 * Направление заявки — «что едет вместе»: по нему собирают в одну тару,
 * пакуют в один короб, сортируют в одно место и грузят в одну машину.
 */

const PLATFORM: Partial<Record<string, string>> = {
  ozon: "Ozon",
  wildberries: "Wildberries",
  "yandex-market": "Яндекс Маркет",
};

/** День отгрузки по Москве, «30.11»: склад и сервер считают одинаково. */
function shipDay(ms: number): string {
  const d = new Date(ms + 3 * 3600_000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}`;
}

/**
 * Куда едет заявка. У заказа площадки — площадка и день отгрузки: «Ozon ·
 * 30.11» (`fbs.md`, шаг 9: первый склад сортирует по площадке и дате);
 * `note` у него — комментарий продавца («позвонить перед отгрузкой»), а не
 * адрес. У остальных направление — `note`, иначе его нет. Сервер повторяет
 * правило в `deskSort.js`.
 */
export function requestDestination(r: FulfillmentRequest): string | null {
  const platform = r.source ? PLATFORM[r.source] : undefined;
  if (platform) return r.truckDate != null ? `${platform} · ${shipDay(r.truckDate)}` : platform;
  return r.note?.trim() || null;
}

/** Направление для группировки: пустая строка — направления нет. */
export const requestTarget = (r: FulfillmentRequest): string => requestDestination(r) ?? "";
