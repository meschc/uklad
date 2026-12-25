/**
 * Цена услуги в момент услуги (пункт 2.9 до запуска): прошлые цены не
 * переписываются.
 *
 * Отчёт и счёт продавцу считают каждую операцию по цене, действовавшей в её
 * момент (`src/lib/servicePrices.ts`): у услуги история «с этого момента
 * стоит столько» (`serviceSettings.priceLog`), а в каталоге (`prices`) —
 * сегодняшняя цена. Браузер присылает настройку целиком, поэтому сервер
 * сверяет, что прошлое не сдвинулось:
 *
 *  — цена любой услуги в любой момент раньше `FIX_MS` назад — та же, что в
 *    записанной настройке. Это ловит и правку старой ступени, и удалённую
 *    историю, и цену каталога, сменённую без истории (без истории цена
 *    каталога действует на всё время, значит сдвинула бы весь прошлый счёт);
 *  — ступень не в будущем: «с 1-го числа» пока не бывает (решение 28.11);
 *  — форма истории: ступени по возрастанию, цена — число не меньше нуля или
 *    `null` (цену убрали).
 *
 * Так же сторожится включение услуги (`enabled` и история `enabledLog`):
 * отчёт считает операцию, только если услуга была включена в её момент, и
 * сегодняшний флаг без истории лёг бы на всё прошлое — включили сегодня,
 * и в выставленный счёт за прошлый месяц доросли операции; выключили — счёт
 * похудел. Ступень `on: null` — «как по умолчанию у каталога»: умолчаний
 * сервер не знает, и отсутствие флага для него — отдельное значение.
 *
 * И единица — «за что» платят (история `unitLog`, до первой ступени — единица
 * своей услуги `custom[].unit` или каталога, `null`): смени её задним числом —
 * «10 штук» в выставленном счёте станут «10 паллетами».
 *
 * Последние `FIX_MS` открыты для правки — так в кабинете исправляют
 * опечатку (у браузера 10 минут, здесь запас на часы устройства). Каждая
 * смена цены и единицы — строкой журнала действий (`service.price`,
 * `service.unit`).
 *
 * Сравнение — с записью в базе, включая удалённую: удалить настройку и
 * прислать её заново с другим прошлым тоже нельзя. Первая настройка склада
 * сверяется с пустой: цены в ней — только с последних `FIX_MS`. Удалить
 * записанную настройку тоже нельзя (`settingsRemoved`): без неё прошлые
 * услуги стали бы «—», и счёт за прошлый месяц тихо обнулился бы.
 */
/* global module, require */
/* eslint-disable @typescript-eslint/no-require-imports */
const { logAction } = require("./audit");

/** Сколько последних минут цену ещё можно поправить на месте. */
const FIX_MS = 15 * 60 * 1000;
/** Сколько ступеней у одной услуги — с запасом на годы работы. */
const MAX_STEPS = 500;
/** Строк журнала за одну запись — больше услуг в каталоге не бывает. */
const MAX_LOGGED = 60;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPrice = (v) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0);

/** Ступени цены услуги; нет истории — цена каталога с нуля. `null` — битая форма. */
function steps(s, kind) {
  const log = isObject(s.priceLog) ? s.priceLog[kind] : undefined;
  if (log !== undefined && !Array.isArray(log)) return null;
  if (Array.isArray(log) && log.length > 0) {
    if (log.length > MAX_STEPS) return null;
    let prev = -1;
    for (const st of log) {
      if (!isObject(st) || typeof st.from !== "number" || !Number.isFinite(st.from)) return null;
      if (st.from < 0 || st.from <= prev || !isPrice(st.price)) return null;
      prev = st.from;
    }
    return log;
  }
  const price = isObject(s.prices) ? s.prices[kind] : undefined;
  return typeof price === "number" ? [{ from: 0, price }] : [];
}

function priceAt(list, at) {
  let price = null;
  for (const st of list) {
    if (st.from > at) break;
    price = st.price;
  }
  return price;
}

/** Все услуги, у которых в настройке есть цена или история. */
function kindsOf(s) {
  return new Set([
    ...Object.keys(isObject(s.prices) ? s.prices : {}),
    ...Object.keys(isObject(s.priceLog) ? s.priceLog : {}),
  ]);
}

const isOn = (v) => v === null || typeof v === "boolean";

/** Ступени включения; нет истории — сегодняшний флаг с нуля. `null` — битая форма. */
function onSteps(s, kind) {
  const log = isObject(s.enabledLog) ? s.enabledLog[kind] : undefined;
  if (log !== undefined && !Array.isArray(log)) return null;
  if (Array.isArray(log) && log.length > 0) {
    if (log.length > MAX_STEPS) return null;
    let prev = -1;
    for (const st of log) {
      if (!isObject(st) || typeof st.from !== "number" || !Number.isFinite(st.from)) return null;
      if (st.from < 0 || st.from <= prev || !isOn(st.on)) return null;
      prev = st.from;
    }
    return log.map((st) => ({ from: st.from, price: st.on }));
  }
  const flag = isObject(s.enabled) ? s.enabled[kind] : undefined;
  if (flag !== undefined && typeof flag !== "boolean") return null;
  return [{ from: 0, price: flag ?? null }];
}

/** Все услуги, у которых в настройке есть флаг или история включения. */
function onKindsOf(s) {
  return new Set([
    ...Object.keys(isObject(s.enabled) ? s.enabled : {}),
    ...Object.keys(isObject(s.enabledLog) ? s.enabledLog : {}),
  ]);
}

/** Единицы услуг — `ServiceUnit` в `src/lib/types/operations.ts`. */
const UNITS = new Set(["unit", "order", "box", "pallet", "cell", "trip", "vehicle"]);

/** Своя услуга склада в настройке. */
const customOf = (s, kind) =>
  Array.isArray(s.custom) ? s.custom.find((c) => isObject(c) && c.kind === kind) : undefined;

/** Записанные ступени единицы; `null` — битая форма. `unit: null` — как в каталоге. */
function unitLogOf(s, kind) {
  const log = isObject(s.unitLog) ? s.unitLog[kind] : undefined;
  if (log === undefined) return [];
  if (!Array.isArray(log) || log.length > MAX_STEPS) return null;
  let prev = 0;
  for (const st of log) {
    if (!isObject(st) || typeof st.from !== "number" || !Number.isFinite(st.from)) return null;
    if (st.from <= prev || !(st.unit === null || UNITS.has(st.unit))) return null;
    prev = st.from;
  }
  return log;
}

/** Ступени единицы от начала времён; `base` — единица до первой смены. */
function unitSteps(s, kind, base = customOf(s, kind)?.unit ?? null) {
  const log = unitLogOf(s, kind);
  return (
    log && [
      { from: 0, price: base },
      ...log.map((st) => ({ from: st.from, price: st.unit ?? base })),
    ]
  );
}

/** Услуги, у которых есть история единицы, и все свои. */
function unitKindsOf(s) {
  return new Set([
    ...(Array.isArray(s.custom) ? s.custom.filter(isObject).map((c) => c.kind) : []),
    ...Object.keys(isObject(s.unitLog) ? s.unitLog : {}),
  ]);
}

/** Две ступенчатые истории совпадают на [0, cutoff)? */
function samePast(before, after, cutoff) {
  // Ступенчатые функции равны на [0, cutoff), если равны в нуле и в каждой
  // точке излома до cutoff: между изломами обе постоянны.
  const points = [0, ...before.map((st) => st.from), ...after.map((st) => st.from)];
  return points.every((t) => t >= cutoff || priceAt(before, t) === priceAt(after, t));
}

/** Форма истории верна и ступеней в будущем нет. */
function shapeOk(n, now) {
  if (n.priceLog !== undefined && !isObject(n.priceLog)) return false;
  if (n.enabledLog !== undefined && !isObject(n.enabledLog)) return false;
  if (n.unitLog !== undefined && !isObject(n.unitLog)) return false;
  const inFuture = (list) => !list || list.some((st) => st.from > now + FIX_MS);
  for (const kind of kindsOf(n)) if (inFuture(steps(n, kind))) return false;
  for (const kind of unitKindsOf(n)) if (inFuture(unitSteps(n, kind))) return false;
  for (const kind of onKindsOf(n)) {
    const list = onSteps(n, kind);
    if (inFuture(list)) return false;
    // Сегодняшний флаг — последняя ступень истории: иначе экран показал бы
    // «включена», а счёт считал бы по истории другое.
    const flag = isObject(n.enabled) ? (n.enabled[kind] ?? null) : null;
    if (list.at(-1).price !== flag) return false;
  }
  return true;
}

/**
 * Прошлое цен в `next` то же, что в `prev`? `changed` — услуги, у которых
 * цена сейчас другая, `units` — сменилась единица (для журнала). `ok: false` — прошлое сдвинули.
 */
function comparePrices(prev, next, now) {
  const cutoff = now - FIX_MS;
  const changed = [];
  const units = [];
  const p = isObject(prev) ? prev : {};
  const n = isObject(next) ? next : {};
  if (!shapeOk(n, now)) return { ok: false, changed };
  for (const kind of new Set([...kindsOf(p), ...kindsOf(n)])) {
    const before = steps(p, kind) ?? [];
    const after = steps(n, kind) ?? [];
    if (!samePast(before, after, cutoff)) return { ok: false, changed };
    const was = priceAt(before, now + FIX_MS);
    const is = priceAt(after, now + FIX_MS);
    if (was !== is) changed.push({ kind, was, is });
  }
  for (const kind of new Set([...onKindsOf(p), ...onKindsOf(n)])) {
    const before = onSteps(p, kind) ?? [];
    const after = onSteps(n, kind) ?? [];
    if (!samePast(before, after, cutoff)) return { ok: false, changed };
  }
  for (const kind of new Set([...unitKindsOf(p), ...unitKindsOf(n)])) {
    // Своя услуга появилась или удалена: сверять единицу не с чем.
    if (String(kind).startsWith("custom:") && !(customOf(p, kind) && customOf(n, kind))) continue;
    const before = unitSteps(p, kind) ?? [];
    const after = unitSteps(n, kind) ?? [];
    if (!samePast(before, after, cutoff)) return { ok: false, changed };
    const was = priceAt(before, now + FIX_MS);
    const is = priceAt(after, now + FIX_MS);
    if (was !== is) units.push({ kind, was, is });
  }
  return { ok: true, changed, units };
}

const settingsOf = (data) => (isObject(data) && isObject(data.value) ? data.value : {});
const isSettings = (i) => i.d === "warehouseSettings" && i.ref === "serviceSettings";

/** Записанные настройки услуг этих складов: склад → настройка (и удалённая). */
async function storedSettings(c, warehouses) {
  const { rows } = await c.query(
    `SELECT warehouse_ref AS w, data FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND domain = 'warehouseSettings'
       AND ref = 'serviceSettings' AND warehouse_ref = ANY($1::text[])`,
    [warehouses],
  );
  return new Map(rows.map((r) => [r.w, settingsOf(r.data)]));
}

/**
 * Строки записи (`{ w, d, ref, data }`) → `false`, если присланная настройка
 * услуг переписывает прошлые цены; иначе пишет смены цен в журнал и
 * отвечает `true`. Вызывать до записи строк: «было» берётся из базы.
 */
async function checkPrices(c, log, items, now = Date.now()) {
  const sent = items.filter(isSettings);
  if (sent.length === 0) return true;
  const was = await storedSettings(
    c,
    sent.map((i) => i.w),
  );
  const logged = [];
  for (const i of sent) {
    // Первая настройка склада сверяется с пустой («Безопасность» 28.11): иначе
    // склад, работавший без цен, первой записью назначил бы их прошлому.
    const { ok, changed, units } = comparePrices(was.get(i.w) ?? {}, settingsOf(i.data), now);
    if (!ok) return false;
    for (const ch of units) logged.push({ action: "service.unit", w: i.w, ...ch });
    for (const ch of changed) logged.push({ action: "service.price", w: i.w, ...ch });
  }
  for (const ch of logged.slice(0, MAX_LOGGED)) {
    await logAction(c, log, {
      action: ch.action,
      warehouse: ch.w,
      target: ch.kind,
      details: { was: ch.was, is: ch.is },
    });
  }
  return true;
}

/**
 * Единицы услуг из копии: прежние — из базы, другая — с момента загрузки.
 * Правило то же, что у цен; цена из копии — за единицу из копии, поэтому
 * единица берётся из файла, а не остаётся сегодняшней.
 */
function restoredUnits(p, f, now) {
  const custom = (Array.isArray(f.custom) ? f.custom : []).map((c) => {
    const unit = isObject(c) ? customOf(p, c.kind)?.unit : undefined;
    return unit ? { ...c, unit } : c;
  });
  const unitLog = {};
  for (const kind of new Set([...unitKindsOf(p), ...unitKindsOf(f)])) {
    const base = customOf({ custom }, kind)?.unit ?? null;
    const list = [...(unitLogOf(p, kind) ?? [])];
    const want = unitSteps(f, kind)?.at(-1).price ?? base;
    if ((list.at(-1)?.unit ?? base) !== want) {
      while (list.length > 0 && list.at(-1).from >= now) list.pop();
      list.push({ from: now, unit: want });
    }
    if (list.length > 0) unitLog[kind] = list;
  }
  return { ...(Array.isArray(f.custom) ? { custom } : {}), unitLog };
}

/**
 * Настройка услуг из резервной копии поверх записанной: прошлое цен — из
 * базы, а не из файла (файл можно поправить руками). Цена каталога из
 * копии, если она другая, действует с момента загрузки — как если бы её
 * поменяли руками.
 */
function restoredPrices(prev, fromFile, now = Date.now()) {
  const p = isObject(prev) ? prev : {};
  const f = isObject(fromFile) ? fromFile : {};
  const prices = {};
  for (const [kind, v] of Object.entries(isObject(f.prices) ? f.prices : {})) {
    if (typeof v === "number" && isPrice(v)) prices[kind] = v;
  }
  const priceLog = {};
  for (const kind of new Set([...kindsOf(p), ...Object.keys(prices)])) {
    const list = [...(steps(p, kind) ?? [])];
    const want = prices[kind] ?? null;
    if (priceAt(list, now) !== want) {
      while (list.length > 0 && list.at(-1).from >= now) list.pop();
      list.push({ from: now, price: want });
    }
    if (list.length > 0) priceLog[kind] = list;
  }
  // Включение — так же: история из базы, флаг из копии — с момента загрузки.
  const enabled = {};
  for (const [kind, v] of Object.entries(isObject(f.enabled) ? f.enabled : {})) {
    if (typeof v === "boolean") enabled[kind] = v;
  }
  const enabledLog = {};
  for (const kind of new Set([...onKindsOf(p), ...Object.keys(enabled)])) {
    const list = [...(onSteps(p, kind) ?? [{ from: 0, price: null }])];
    const want = enabled[kind] ?? null;
    if (priceAt(list, now) !== want) {
      while (list.length > 1 && list.at(-1).from >= now) list.pop();
      list.push({ from: now, price: want });
    }
    enabledLog[kind] = list.map((st) => ({ from: st.from, on: st.price }));
  }
  return { ...f, ...restoredUnits(p, f, now), prices, priceLog, enabled, enabledLog };
}

/**
 * Запись уносит в корзину живую настройку услуг склада? `removed` — строки
 * удаления (`{ w, d, ref }`) или склады, чей список настроек прислан без неё.
 */
async function settingsRemoved(c, warehouses) {
  if (warehouses.length === 0) return false;
  const { rows } = await c.query(
    `SELECT 1 FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND domain = 'warehouseSettings'
       AND ref = 'serviceSettings' AND deleted_at IS NULL
       AND warehouse_ref = ANY($1::text[]) LIMIT 1`,
    [warehouses],
  );
  return rows.length > 0;
}

/** Склады, у которых запись уносит настройку услуг: правка — строкой удаления. */
const removedIn = (remove) => remove.filter(isSettings).map((r) => r.w);

/** Запись целиком: список настроек склада прислан, а настройки услуг в нём нет. */
function missingIn(items, slots) {
  const has = new Set(items.filter(isSettings).map((i) => i.w));
  return slots.filter((s) => s.d === "warehouseSettings" && !has.has(s.w)).map((s) => s.w);
}

/** Строки копии → те же строки, где у настроек услуг прошлое цен из базы. */
async function restorePrices(c, items, now = Date.now()) {
  const sent = items.filter(isSettings);
  if (sent.length === 0) return items;
  const was = await storedSettings(
    c,
    sent.map((i) => i.w),
  );
  return items.map((i) => {
    if (!isSettings(i) || !isObject(i.data)) return i;
    const value = restoredPrices(was.get(i.w) ?? {}, settingsOf(i.data), now);
    return { ...i, data: { ...i.data, value } };
  });
}

module.exports = {
  checkPrices,
  comparePrices,
  restoredPrices,
  restorePrices,
  settingsRemoved,
  removedIn,
  missingIn,
  FIX_MS,
};
