/**
 * Сортировка операциями (миграции 027 и 031, `deskOps.js`).
 *
 * `sort_place` — посылка (этикетка заказа или короб поставки) легла в место
 * сортировки `UK-SORT-…`: одна отгрузка в одно направление. `sort_close` —
 * отгрузку закрыли: заведены грузовые места `UK-OUT-…` (паллеты, коробки).
 * Сервер сам повторяет правила стола (`src/lib/sorting.ts`): посылка открыта и
 * ещё ни в каком месте, у неё одно направление, место этого направления и
 * его отгрузка не закрыта. `sort_undo` — свою посылку вынули обратно. Товар не двигается — меняется только место
 * посылки, а у грузовых мест товара нет вовсе.
 */

/* global module, require */
/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const { GOODS_DECIDE, may } = require("./deskPerms");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);
const code = (v) =>
  String(v ?? "")
    .trim()
    .toUpperCase();
// Подчёркивание — в коде заказа из заявки продавца (`UK-ORD-C8D7_0`, id `…_0`).
const PARCEL_RE = /^UK-(OUT|LBL|ORD)-[A-Z0-9_-]{1,60}$/;
const SORT_RE = /^UK-SORT-([A-Z0-9]{6})-(\d{1,5})$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_PLACES = 200;

/** Хеш направления — как `targetCode` в `src/lib/packing.ts`. */
function destKey(destination) {
  let h = 5381;
  for (const ch of destination.trim().toLowerCase())
    h = (Math.imul(h, 33) + ch.charCodeAt(0)) >>> 0;
  return h.toString(36).toUpperCase().padStart(6, "0").slice(-6);
}

const PLATFORM = { ozon: "Ozon", wildberries: "Wildberries", "yandex-market": "Яндекс Маркет" };

/** День отгрузки по Москве, «30.11» — как `shipDay` в `src/lib/sorting.ts`. */
function shipDay(ms) {
  const d = new Date(ms + 3 * 3600_000);
  const two = (n) => String(n).padStart(2, "0");
  return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}`;
}

/**
 * Куда едет заявка — как `requestDestination` в `src/lib/sorting.ts`: у заказа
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

/** Направление посылки: одно на все её заявки, иначе `null`. */
function destinationOf(box, requests) {
  const ids = new Set(Array.isArray(box.requestIds) ? box.requestIds : []);
  const dests = new Set(
    requests
      .filter((r) => ids.has(r.id))
      .map(requestDestination)
      .filter(Boolean),
  );
  return dests.size === 1 ? [...dests][0] : null;
}

/** В посылке отменённая заявка. */
function hasCancelled(box, requests) {
  const ids = new Set(Array.isArray(box.requestIds) ? box.requestIds : []);
  return requests.some((r) => ids.has(r.id) && r.status === "cancelled");
}

const isClosed = (outbound, sortCode) =>
  outbound.some((b) => b.place && code(b.sortCode) === sortCode);

function applySortPlace(data, body, staffRef) {
  const parcelCode = code(body.outboundCode);
  const sortCode = code(body.sortCode);
  const m = SORT_RE.exec(sortCode);
  if (!PARCEL_RE.test(parcelCode) || !m) return { flag: "bad" };
  const outbound = list(data.outboundBoxes);
  const box = outbound.find((b) => !b.shipmentId && !b.place && code(b.code) === parcelCode);
  if (!box) return { flag: "bad" };
  // Повтор той же операции (ключ другой, суть та же) — ничего не меняем.
  if (box.sortCode && code(box.sortCode) === sortCode) return { data };
  if (box.sortCode) return { flag: "mixed" };
  // Заказ отменили после упаковки: площадка посылку не примет (`orderCancel.js`).
  if (hasCancelled(box, list(data.requests))) return { flag: "cancelled" };
  const dest = destinationOf(box, list(data.requests));
  if (!dest) return { flag: "bad" };
  if (destKey(dest) !== m[1] || isClosed(outbound, sortCode)) return { flag: "mixed" };
  const at = Number.isFinite(body.at) ? body.at : Date.now();
  return {
    data: {
      ...data,
      outboundBoxes: outbound.map((b) =>
        b === box
          ? { ...b, sortCode, ...(staffRef ? { sortedBy: staffRef } : {}), updatedAt: at }
          : b,
      ),
    },
  };
}

/**
 * Отмена своей раскладки (`sort_undo`, Кирилл 27.11): положил посылку не в то
 * место или не ту — вынимает её обратно, пока отгрузка места не закрыта.
 * Свою — кто положил, пишет `sort_place` (`sortedBy`); любую — старший
 * (`goods.decide`, Кирилл 27.11: «старший может делать с товаром всё, главное
 * чтобы действия его в журнале были»). В журнале операция ложится под тем, кто
 * за столом. Товар не двигается — посылка просто снова «не разложена».
 */
function applySortUndo(data, body, staffRef, who) {
  const parcelCode = code(body.outboundCode);
  if (!PARCEL_RE.test(parcelCode)) return { flag: "bad" };
  const outbound = list(data.outboundBoxes);
  const box = outbound.find((b) => !b.place && code(b.code) === parcelCode);
  if (!box) return { flag: "bad" };
  // Уже вынута (повтор той же отмены другим ключом) — ничего не меняем.
  if (!box.sortCode) return { data };
  const mine = !!staffRef && box.sortedBy === staffRef;
  if (!mine && !may(who, staffRef, GOODS_DECIDE)) return { flag: "not_yours" };
  if (box.shipmentId || isClosed(outbound, code(box.sortCode))) return { flag: "late" };
  const at = Number.isFinite(body.at) ? body.at : Date.now();
  return {
    data: {
      ...data,
      outboundBoxes: outbound.map((b) => {
        if (b !== box) return b;
        const rest = { ...b, updatedAt: at };
        delete rest.sortCode;
        delete rest.sortedBy;
        return rest;
      }),
    },
  };
}

function applySortClose(data, body) {
  const sortCode = code(body.sortCode);
  const pallets = body.pallets;
  const boxes = body.boxes;
  const ids = Array.isArray(body.placeIds) ? body.placeIds : null;
  if (!SORT_RE.test(sortCode) || !Number.isInteger(pallets) || !Number.isInteger(boxes)) {
    return { flag: "bad" };
  }
  const n = pallets + boxes;
  if (pallets < 0 || boxes < 0 || n < 1 || n > MAX_PLACES || !ids || ids.length !== n) {
    return { flag: "bad" };
  }
  if (!ids.every((id) => typeof id === "string" && ID_RE.test(id))) return { flag: "bad" };
  const outbound = list(data.outboundBoxes);
  // Повтор той же операции — места уже заведены под этими id.
  if (ids.every((id) => outbound.some((b) => b.id === id))) return { data };
  if (ids.some((id) => outbound.some((b) => b.id === id))) return { flag: "bad" };
  if (isClosed(outbound, sortCode)) return { flag: "mixed" };
  const parcels = outbound.filter(
    (b) => !b.shipmentId && !b.place && code(b.sortCode) === sortCode,
  );
  if (parcels.length === 0) return { flag: "bad" };
  const at = Number.isFinite(body.at) ? body.at : Date.now();
  const base = sortCode.replace("UK-SORT-", "UK-OUT-");
  const places = ids.map((id, i) => ({
    id,
    code: `${base}-${i + 1}`,
    lines: [],
    requestIds: [],
    packedBy: [],
    createdAt: at,
    updatedAt: at,
    sortCode,
    place: i < pallets ? "pallet" : "box",
  }));
  return { data: { ...data, outboundBoxes: [...outbound, ...places] } };
}

module.exports = {
  hasCancelled,
  applySortClose,
  applySortPlace,
  applySortUndo,
};
