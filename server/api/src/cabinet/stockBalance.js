/**
 * Товар в записи кабинета не появляется и не исчезает (правило Кирилла 05.12).
 *
 * Стол сверяет остатки операциями (`deskStock.js`), а кабинет присылает тару,
 * короба и заявки готовыми записями: браузер с ошибкой или изменённый браузер
 * стирал короб с товаром или клал ту же штуку дважды, и сервер отвечал 200.
 * Здесь та же книга, что в сквозном тесте кабинета (`__tests__/ledger.ts`),
 * только по разнице «было — стало», отдельно по складу и товару:
 *
 *   Δ на складе + Δ ушло = Δ пришло.
 *
 *   · на складе — тара, открытые короба отгрузки, собранное без тары;
 *   · ушло — уехавшие короба и заявки, списанное старшим;
 *   · пришло — события приёмки (и ввод начальных остатков), оприходованный
 *     излишек инвентаризации.
 *
 * Сверх равенства: записанный факт прихода или ухода не переписывается и не
 * убирается (иначе короб стирался бы вместе со своей приёмкой), количество в
 * строке — не меньше нуля (иначе минус в одной таре прячет лишнее в другой).
 *
 * Размещение «товар → ячейка» — назначенное место, а не остаток: кабинет
 * ставит и снимает его свободно. Сборка прямо с такого места даёт заявке одну
 * штуку без тары — её и допускаем, ровно вместо снятого размещения.
 *
 * Рейс и отмену скана приёмки кабинет не заводит вовсе — их пишет стол
 * (`deskOnly`).
 *
 * Считается разница, поэтому старое расхождение в базе работать не мешает.
 */
/* global module */

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Списки, в которых лежит, приходит или уходит товар. */
const STOCK_LISTS = ["boxes", "outboundBoxes", "requests", "receivingEvents", "disputes"];
/** Больше в одной строке не бывает: это опечатка или порча. */
const MAX_QTY = 1_000_000;

const WRITE_OFF = new Set([
  "shortage",
  "not_packable",
  "no_mark",
  "receive_overage",
  "inventory_short",
]);

/** Что запись говорит о товаре: `[где, товар, штук]`, где — stock / gone / in. */
const FACTS = {
  boxes: (b) => list(b.lines).map((l) => ["stock", l.productId, num(l.qty)]),
  outboundBoxes: (b) =>
    list(b.lines).map((l) => [b.shipmentId ? "gone" : "stock", l.productId, num(l.qty)]),
  requests: (r) => {
    // Собранное в тару лежит в таре; возвращённое старшим — тоже.
    const held = num(r.pickedQty) - num(r.putBackQty);
    if (r.toteId || held <= 0) return [];
    return [[r.status === "shipped" ? "gone" : "stock", r.productId, held]];
  },
  receivingEvents: (e) =>
    e.productId ? [["in", e.productId, e.undoes ? -num(e.qty) : num(e.qty)]] : [],
  disputes: (d) => {
    if (!d.productId) return [];
    if (d.resolution === "written_off" && WRITE_OFF.has(d.kind))
      return [["gone", d.productId, num(d.qty)]];
    if (d.resolution === "accepted" && d.kind === "inventory_over")
      return [["in", d.productId, num(d.qty)]];
    return [];
  },
};

const badQty = (n) => !Number.isInteger(n) || n < 0 || n > MAX_QTY;

/** Количество, которого в записи быть не может. */
function impossible(d, data) {
  if (d === "boxes" || d === "outboundBoxes") return list(data.lines).some((l) => badQty(l.qty));
  if (d === "requests")
    return [data.pickedQty, data.putBackQty].some((n) => n != null && badQty(n));
  // Приёмка без товара и спорное без решения остатка не меняют.
  return FACTS[d](data).length > 0 && badQty(data.qty);
}

/** Кабинет → записи о товаре `{ w, d, ref, data }`; метки списков пропускаются. */
function stockRows(data, active = "") {
  const out = [];
  const take = (w, holder) => {
    for (const d of STOCK_LISTS)
      for (const item of list(holder[d])) out.push({ w, d, ref: item.id, data: item });
  };
  if (!isObject(data)) return out;
  const root = typeof data.warehouse?.id === "string" ? data.warehouse.id : active;
  take(root, data);
  if (isObject(data.warehouseData)) {
    for (const [w, work] of Object.entries(data.warehouseData))
      if (w !== root && isObject(work)) take(w, work);
  }
  return out;
}

/** Факты прихода и ухода записи одной строкой: их не переписывают. */
const settled = (d, data) =>
  JSON.stringify(
    FACTS[d](data)
      .filter(([kind, , n]) => kind !== "stock" && n !== 0)
      .map((f) => f.join("\u0000"))
      .sort(),
  );
const NOTHING = "[]";

/**
 * Где запись кабинета не сходится: `[{ w, product, delta, why }]`, пусто — всё
 * на месте. `before` и `after` — записи о товаре (`stockRows`) до и после;
 * достаточно только тронутых. `unplaced` — товары, снятые с назначенного места.
 */
function stockMismatch(before, after, unplaced = new Set()) {
  const out = [];
  const net = new Map();
  const count = (r, sign) => {
    for (const [kind, product, n] of FACTS[r.d](r.data)) {
      const key = JSON.stringify([r.w, String(product)]);
      net.set(key, (net.get(key) ?? 0) + sign * (kind === "in" ? -n : n));
    }
  };
  const keyOf = (r) => JSON.stringify([r.w, r.d, r.ref]);
  const now = new Map(after.map((r) => [keyOf(r), r]));
  const was = new Map(before.map((r) => [keyOf(r), r]));
  for (const r of before) {
    count(r, -1);
    const fact = settled(r.d, r.data);
    if (fact === NOTHING) continue;
    const next = now.get(keyOf(r));
    if (!next || settled(r.d, next.data) !== fact)
      out.push({ w: r.w, product: null, delta: 0, why: `${r.d}:${r.ref}` });
  }
  for (const r of after) {
    count(r, 1);
    if (!impossible(r.d, r.data)) continue;
    // Так уже лежало в базе — не повод не принять чужую правку рядом.
    const old = was.get(keyOf(r));
    if (!old || !impossible(r.d, old.data))
      out.push({ w: r.w, product: null, delta: 0, why: `${r.d}:${r.ref}` });
  }
  const spare = new Set(unplaced);
  for (const [key, delta] of net) {
    if (delta === 0) continue;
    const [w, product] = JSON.parse(key);
    if (delta === 1 && spare.delete(product)) continue;
    out.push({ w, product, delta, why: "balance" });
  }
  return out;
}

/**
 * Факты, которых кабинет не заводит: рейс и отмену скана приёмки пишет только
 * стол операцией (`ship_run`, `recv_undo`), и сервер проводит их сам. Новые в
 * записи кабинета — выдумка: книга с ними сходится, а товара больше нет
 * («Безопасность», #407). Привязка к настоящему рейсу дела не меняет.
 */
function deskOnly(before, after) {
  const keyOf = (r) => JSON.stringify([r.w, r.d, r.ref]);
  const facts = (r) =>
    FACTS[r.d](r.data).some(
      ([kind, , n]) => n !== 0 && ((kind === "gone" && r.d !== "disputes") || r.data.undoes),
    );
  const known = new Set(before.filter(facts).map(keyOf));
  return after
    .filter((r) => facts(r) && !known.has(keyOf(r)))
    .map((r) => ({ w: r.w, product: null, delta: 0, why: `desk_only ${r.d}:${r.ref}` }));
}

/** Товары, у которых запись сняла назначенное место. */
function unplacedIn(before, after) {
  const was = isObject(before) ? Object.keys(before) : [];
  const now = isObject(after) ? after : {};
  return new Set(was.filter((p) => !(p in now)));
}

/**
 * Записи о товаре, которые запись кабинета трогает, как они лежат в базе.
 * Архивные — тоже: копия, открытая до архивации, присылает их прежними, и
 * без «было» они выглядели бы новым товаром. `touched` — `{ w, d, ref }`.
 */
async function storedRows(c, touched, { archived = false } = {}) {
  const refs = touched
    .filter((r) => STOCK_LISTS.includes(r.d))
    .map(({ w, d, ref }) => ({ w, d, ref }));
  if (refs.length === 0) return [];
  const { rows } = await c.query(
    `SELECT r.warehouse_ref AS w, r.domain AS d, r.ref, r.data
     FROM uklad.cabinet_records r
     JOIN (SELECT DISTINCT w, d, ref
           FROM jsonb_to_recordset($1::jsonb) AS t(w text, d text, ref text)) t
       ON r.warehouse_ref = t.w AND r.domain = t.d AND r.ref = t.ref
     WHERE r.org_id = uklad.current_org() AND r.deleted_at IS NULL
       AND (NOT $2 OR r.archived_at IS NOT NULL)`,
    [JSON.stringify(refs), archived],
  );
  return rows;
}

/** Склады кабинета, `null` — карточек нет (склады не трогали). */
function warehouseIds(data) {
  if (!isObject(data?.warehouse)) return null;
  return new Set([data.warehouse, ...list(data.otherWarehouses)].map((w) => w.id));
}

/** Склад удалил владелец (`guardWarehouseDelete`) — его работа уходит с ним. */
const alive = (rows, data) => {
  const ids = warehouseIds(data);
  return ids ? rows.filter((r) => r.w === "" || ids.has(r.w)) : rows;
};

/** Отказ — нам в журнал: у честного браузера его быть не должно. */
function report(log, orgId, found) {
  if (found.length === 0) return false;
  log.warn?.(
    `[uklad] кабинет ${orgId}: товар не сошёлся, запись не принята:`,
    JSON.stringify(found.slice(0, 10)),
  );
  return true;
}

/** Запись кабинета целиком. `before` — кабинет из базы, `data` — присланный. */
async function fullMismatch(c, log, orgId, before, data, items) {
  const active = typeof before.warehouse?.id === "string" ? before.warehouse.id : "";
  const old = [...stockRows(before, active), ...(await storedRows(c, items, { archived: true }))];
  const was = alive(old, data);
  const now = stockRows(data, active);
  const unplaced = unplacedIn(before.placements, data.placements);
  return report(log, orgId, [...stockMismatch(was, now, unplaced), ...deskOnly(was, now)]);
}

/**
 * Только изменённое: сверяются тронутые записи. Списки, которые лежат в самом
 * документе, а не строками, считаются с обеих сторон.
 */
async function changesMismatch(c, log, orgId, doc, b) {
  const active = typeof doc.warehouse?.id === "string" ? doc.warehouse.id : "";
  const old = await storedRows(c, [...b.upsert, ...b.remove]);
  const isStock = (r) => STOCK_LISTS.includes(r.d);
  const unplaced = new Set(b.remove.filter((r) => r.d === "placements").map((r) => r.ref));
  const was = alive([...stockRows(doc, active), ...old], b.doc);
  const now = [...stockRows(b.doc, active), ...b.upsert.filter(isStock)];
  return report(log, orgId, [...stockMismatch(was, now, unplaced), ...deskOnly(was, now)]);
}

module.exports = { stockRows, stockMismatch, deskOnly, unplacedIn, fullMismatch, changesMismatch };
