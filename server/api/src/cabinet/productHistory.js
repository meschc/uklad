/**
 * Товар с остатком или историей не удаляется и не меняет продавца.
 *
 * В кабинете это правило уже есть (`src/lib/productHistory.ts`, #406), но
 * изменённый браузер или браузер с ошибкой его обходит: карточка уходит в
 * корзину, штуки остаются в коробе без названия, а счёт продавцу за прошлый
 * месяц худеет до нуля. Здесь — то же правило по строкам базы, вместе с
 * архивом и со всеми складами компании.
 *
 * Смотрим кабинет ПОСЛЕ записи: снял с полки и удалил одной правкой — можно.
 * Склад, который владелец удалил, уносит свою историю с собой. Отказ
 * откатывает запись целиком (`ProductHistoryError`).
 */
/* global module, require */
/* eslint-disable @typescript-eslint/no-require-imports */
const { stockRows } = require("./stockBalance");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);

class ProductHistoryError extends Error {
  constructor(refs) {
    super("product_history");
    this.refs = refs;
  }
}

/** Товары, которые запись убрала или отдала другому продавцу. */
function riskyProducts(before, after) {
  const out = [];
  for (const [ref, was] of before) {
    const now = after.get(ref);
    // Продавца не было — назначить можно: прошлый счёт никому не выставлен.
    if (!now || (was.partner && was.partner !== now.partner)) out.push(ref);
  }
  return out;
}

/** У каких из `refs` есть остаток или история в строках `{ d, ref, data }`. */
function withHistory(rows, refs) {
  const want = new Set(refs);
  const hit = new Set();
  const events = rows.filter((r) => r.d === "receivingEvents").map((r) => r.data);
  // Отменённый скан, сама отмена и ввод остатка — не приёмка (`liveReceipts`).
  const undone = new Set(events.filter((e) => e.undoes).map((e) => e.undoes));
  for (const { d, ref, data } of rows) {
    if (d === "placements") hit.add(ref);
    else if (d === "boxes" || d === "outboundBoxes") {
      for (const l of list(data.lines)) if (Number(l.qty) > 0) hit.add(l.productId);
    } else if (d === "requests") hit.add(data.productId);
    else if (d === "receivingEvents" && !data.undoes && !data.opening && !undone.has(data.id))
      hit.add(data.productId);
  }
  return [...want].filter((ref) => hit.has(ref));
}

/** Списки, которые лежат в самом документе, а не строками. */
function inDocument(doc) {
  const placed = isObject(doc?.placements) ? Object.keys(doc.placements) : [];
  return [...stockRows(doc), ...placed.map((ref) => ({ d: "placements", ref, data: {} }))];
}

/** Строки базы, где назван хоть один из товаров, — архивные тоже. */
async function rowsAbout(c, refs) {
  const { rows } = await c.query(
    `SELECT r.domain AS d, r.ref, r.data
     FROM uklad.cabinet_records r
     WHERE r.org_id = uklad.current_org() AND r.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM uklad.warehouses w
                       WHERE w.org_id = r.org_id AND w.ref = r.warehouse_ref
                         AND w.deleted_at IS NOT NULL)
       AND CASE
         WHEN r.domain = 'placements' THEN r.ref = ANY ($1::text[])
         WHEN r.domain IN ('requests', 'receivingEvents')
           THEN r.data->>'productId' = ANY ($1::text[])
         WHEN r.domain IN ('boxes', 'outboundBoxes') AND jsonb_typeof(r.data->'lines') = 'array'
           THEN EXISTS (SELECT 1 FROM jsonb_array_elements(r.data->'lines') l
                        WHERE l->>'productId' = ANY ($1::text[]))
         ELSE false END`,
    [refs],
  );
  return rows;
}

/** Отказать, если у товаров есть остаток или история. Зовут после записи строк. */
async function guardProductHistory(c, log, refs, doc) {
  if (refs.length === 0) return;
  const locked = withHistory([...(await rowsAbout(c, refs)), ...inDocument(doc)], refs);
  if (locked.length === 0) return;
  log?.warn?.(
    "[uklad] товар с историей не удалить и не передать другому продавцу:",
    JSON.stringify(locked.slice(0, 10)),
  );
  throw new ProductHistoryError(locked);
}

module.exports = { riskyProducts, withHistory, guardProductHistory, ProductHistoryError };
