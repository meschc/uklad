/**
 * Направление заявки — «что едет вместе»: одна тара сборки, один короб, одно
 * место сортировки, одна машина. Повторяет `src/lib/destination.ts`.
 */

/* global module */
"use strict";

const PLATFORM = { ozon: "Ozon", wildberries: "Wildberries", "yandex-market": "Яндекс Маркет" };

/** День отгрузки по Москве, «30.11» — как `shipDay` в `src/lib/destination.ts`. */
function shipDay(ms) {
  const d = new Date(ms + 3 * 3600_000);
  const two = (n) => String(n).padStart(2, "0");
  return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}`;
}

/**
 * Куда едет заявка — как `requestDestination` в `src/lib/destination.ts`: у заказа
 * площадки — площадка и день отгрузки (`note` у него — комментарий продавца),
 * у остальных — `note`.
 */
function requestDestination(r) {
  const platform = Object.hasOwn(PLATFORM, r.source) ? PLATFORM[r.source] : "";
  if (platform) {
    return Number.isFinite(r.truckDate) ? `${platform} · ${shipDay(r.truckDate)}` : platform;
  }
  return String(r.note ?? "").trim();
}

module.exports = { requestDestination };
