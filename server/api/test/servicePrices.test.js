/**
 * Цена услуги в момент услуги (пункт 2.9): сервер не даёт переписать прошлые
 * цены — ни правкой истории, ни ценой каталога без истории, ни копией.
 */
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  checkPrices,
  comparePrices,
  restoredPrices,
  restorePrices,
  FIX_MS,
} = require("../src/cabinet/servicePrices");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 28, 12);
const MONTH_AGO = NOW - 30 * DAY;

const was = {
  enabled: {},
  prices: { picking: 12 },
  priceLog: {
    picking: [
      { from: 0, price: 10 },
      { from: MONTH_AGO, price: 12 },
    ],
  },
};

test("новая цена с этой минуты — можно, и она в журнале", () => {
  const next = {
    ...was,
    prices: { picking: 15 },
    priceLog: { picking: [...was.priceLog.picking, { from: NOW, price: 15 }] },
  };
  const r = comparePrices(was, next, NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(r.changed, [{ kind: "picking", was: 12, is: 15 }]);
});

test("старую ступень поменять нельзя", () => {
  const next = {
    ...was,
    priceLog: {
      picking: [
        { from: 0, price: 10 },
        { from: MONTH_AGO, price: 20 },
      ],
    },
  };
  assert.equal(comparePrices(was, next, NOW).ok, false);
});

test("новую цену задним числом — нельзя", () => {
  const next = {
    ...was,
    prices: { picking: 15 },
    priceLog: { picking: [...was.priceLog.picking, { from: NOW - DAY, price: 15 }] },
  };
  assert.equal(comparePrices(was, next, NOW).ok, false);
});

test("стереть историю и оставить цену каталога — нельзя: она легла бы на всё прошлое", () => {
  assert.equal(comparePrices(was, { enabled: {}, prices: { picking: 12 } }, NOW).ok, false);
});

test("без истории сменить цену каталога — нельзя; с первой ступенью от старой — можно", () => {
  const legacy = { enabled: {}, prices: { picking: 10 } };
  assert.equal(comparePrices(legacy, { enabled: {}, prices: { picking: 15 } }, NOW).ok, false);
  const ok = {
    enabled: {},
    prices: { picking: 15 },
    priceLog: {
      picking: [
        { from: 0, price: 10 },
        { from: NOW, price: 15 },
      ],
    },
  };
  assert.equal(comparePrices(legacy, ok, NOW).ok, true);
});

test("опечатку в окне правки поправить можно", () => {
  const typo = {
    ...was,
    priceLog: { picking: [...was.priceLog.picking, { from: NOW - 5 * 60 * 1000, price: 150 }] },
  };
  const fixed = {
    ...was,
    priceLog: { picking: [...was.priceLog.picking, { from: NOW - 5 * 60 * 1000, price: 15 }] },
  };
  assert.equal(comparePrices(typo, fixed, NOW).ok, true);
  // А за окном — уже нет.
  assert.equal(comparePrices(typo, fixed, NOW + FIX_MS).ok, false);
});

test("цена в будущем и битая форма — отказ", () => {
  const future = {
    ...was,
    priceLog: { picking: [...was.priceLog.picking, { from: NOW + 7 * DAY, price: 15 }] },
  };
  assert.equal(comparePrices(was, future, NOW).ok, false);
  const unsorted = {
    ...was,
    priceLog: {
      picking: [
        { from: MONTH_AGO, price: 12 },
        { from: 0, price: 10 },
      ],
    },
  };
  assert.equal(comparePrices(was, unsorted, NOW).ok, false);
  const negative = {
    ...was,
    priceLog: { picking: [...was.priceLog.picking, { from: NOW, price: -1 }] },
  };
  assert.equal(comparePrices(was, negative, NOW).ok, false);
  assert.equal(comparePrices(was, { ...was, priceLog: [] }, NOW).ok, false);
});

test("убрать цену с этой минуты — можно: дальше услуга «—»", () => {
  const next = {
    ...was,
    prices: {},
    priceLog: { picking: [...was.priceLog.picking, { from: NOW, price: null }] },
  };
  const r = comparePrices(was, next, NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(r.changed, [{ kind: "picking", was: 12, is: null }]);
});

test("копия: прошлое — из базы, другая цена каталога — с момента загрузки", () => {
  const forged = {
    enabled: { photo: true },
    prices: { picking: 12, photo: 50 },
    // Файл подправили: прошлый месяц по 20.
    priceLog: {
      picking: [
        { from: 0, price: 20 },
        { from: MONTH_AGO, price: 12 },
      ],
    },
  };
  const out = restoredPrices(was, forged, NOW);
  assert.deepEqual(out.priceLog.picking, was.priceLog.picking);
  assert.deepEqual(out.priceLog.photo, [{ from: NOW, price: 50 }]);
  assert.deepEqual(out.enabled, { photo: true });
  assert.equal(comparePrices(was, out, NOW).ok, true);
});

/** База понарошку: записанная настройка услуг и журнал действий. */
function db(stored) {
  const audit = [];
  const c = {
    async query(sql, args) {
      if (sql.includes("FROM uklad.cabinet_records")) {
        return {
          rows: stored ? [{ w: "wh1", data: { id: "serviceSettings", value: stored } }] : [],
        };
      }
      if (sql.includes("INSERT INTO uklad.audit_events")) {
        audit.push(args);
        return { rows: [{ id: audit.length }] };
      }
      return { rows: [] };
    },
  };
  return { c, audit };
}
const log = { info() {}, warn() {}, error() {} };
const row = (value) => ({
  w: "wh1",
  d: "warehouseSettings",
  ref: "serviceSettings",
  data: { id: "serviceSettings", value },
});

test("запись кабинета: переписанное прошлое — отказ, новая цена — строка журнала", async () => {
  const forged = {
    ...was,
    priceLog: { picking: [{ from: 0, price: 20 }] },
    prices: { picking: 20 },
  };
  assert.equal(await checkPrices(db(was).c, log, [row(forged)], NOW), false);

  const { c, audit } = db(was);
  const next = {
    ...was,
    prices: { picking: 15 },
    priceLog: { picking: [...was.priceLog.picking, { from: NOW, price: 15 }] },
  };
  assert.equal(
    await checkPrices(c, log, [row(next), { w: "wh1", d: "tasks", ref: "t" }], NOW),
    true,
  );
  assert.equal(audit.length, 1);
  assert.ok(audit[0].includes("service.price"));
});

test("та же настройка ещё раз — без строки журнала", async () => {
  const { c, audit } = db(was);
  assert.equal(await checkPrices(c, log, [row(was)], NOW), true);
  assert.equal(audit.length, 0);
});

test("загрузка копии подставляет прошлое из базы", async () => {
  const forged = { ...was, priceLog: { picking: [{ from: 0, price: 20 }] } };
  const [out] = await restorePrices(db(was).c, [row(forged)], NOW);
  assert.deepEqual(out.data.value.priceLog.picking, was.priceLog.picking);
});

test("первая настройка склада: цены только с этой минуты, прошлому не назначить", async () => {
  // Склад работал без цен — первой записью нельзя выставить счёт прошлому.
  assert.equal(await checkPrices(db(null).c, log, [row(was)], NOW), false);
  const fresh = {
    enabled: {},
    prices: { picking: 12 },
    priceLog: { picking: [{ from: NOW, price: 12 }] },
  };
  assert.equal(await checkPrices(db(null).c, log, [row(fresh)], NOW), true);
  assert.equal(await checkPrices(db(null).c, log, [row({ enabled: {}, prices: {} })], NOW), true);
  const broken = { ...was, priceLog: { picking: [{ from: "вчера", price: 1 }] } };
  assert.equal(await checkPrices(db(null).c, log, [row(broken)], NOW), false);
});

test("удаление настройки услуг: строкой удаления и списком без неё", () => {
  const { removedIn, missingIn } = require("../src/cabinet/servicePrices");
  assert.deepEqual(
    removedIn([
      { w: "wh1", d: "warehouseSettings", ref: "serviceSettings" },
      { w: "wh1", d: "tasks", ref: "t" },
    ]),
    ["wh1"],
  );
  const slots = [
    { w: "wh1", d: "warehouseSettings" },
    { w: "wh2", d: "warehouseSettings" },
    { w: "wh1", d: "tasks" },
  ];
  assert.deepEqual(missingIn([row(was)], slots), ["wh2"]);
});

// Включение услуги — то же правило: прошлое не переписать («Безопасность» 28.11).
const offWas = { enabled: { photo: false }, prices: { photo: 50 } };

test("включить с этой минуты — можно; задним числом — нельзя", () => {
  const now = {
    ...offWas,
    enabled: { photo: true },
    enabledLog: {
      photo: [
        { from: 0, on: false },
        { from: NOW, on: true },
      ],
    },
  };
  assert.equal(comparePrices(offWas, now, NOW).ok, true);
  const back = {
    ...now,
    enabledLog: {
      photo: [
        { from: 0, on: false },
        { from: MONTH_AGO, on: true },
      ],
    },
  };
  assert.equal(comparePrices(offWas, back, NOW).ok, false);
});

test("сегодняшний флаг без истории — нельзя: он лёг бы на всё прошлое", () => {
  assert.equal(comparePrices(offWas, { ...offWas, enabled: { photo: true } }, NOW).ok, false);
  // Флаг впервые (умолчание каталога → явный) без истории — тоже.
  assert.equal(comparePrices({ enabled: {}, prices: {} }, offWas, NOW).ok, false);
  const fromDefault = {
    ...offWas,
    enabledLog: {
      photo: [
        { from: 0, on: null },
        { from: NOW, on: false },
      ],
    },
  };
  assert.equal(comparePrices({ enabled: {}, prices: { photo: 50 } }, fromDefault, NOW).ok, true);
});

test("стереть историю включения или переписать старую ступень — нельзя", () => {
  const was2 = {
    enabled: { photo: true },
    prices: {},
    enabledLog: {
      photo: [
        { from: 0, on: false },
        { from: MONTH_AGO, on: true },
      ],
    },
  };
  assert.equal(comparePrices(was2, { ...was2, enabledLog: undefined }, NOW).ok, false);
  const moved = {
    ...was2,
    enabledLog: {
      photo: [
        { from: 0, on: true },
        { from: MONTH_AGO, on: true },
      ],
    },
  };
  assert.equal(comparePrices(was2, moved, NOW).ok, false);
});

test("история включения: будущее, битая форма и флаг не по истории — отказ", () => {
  const withLog = (photo, enabled = { photo: true }) => ({
    ...offWas,
    enabled,
    enabledLog: { photo },
  });
  const future = withLog([
    { from: 0, on: false },
    { from: NOW + 7 * DAY, on: true },
  ]);
  assert.equal(comparePrices(offWas, future, NOW).ok, false);
  const notBool = withLog([
    { from: 0, on: false },
    { from: NOW, on: "yes" },
  ]);
  assert.equal(comparePrices(offWas, notBool, NOW).ok, false);
  const mismatch = withLog(
    [
      { from: 0, on: false },
      { from: NOW, on: true },
    ],
    { photo: false },
  );
  assert.equal(comparePrices(offWas, mismatch, NOW).ok, false);
  assert.equal(comparePrices(offWas, { ...offWas, enabledLog: [] }, NOW).ok, false);
});

test("копия: история включения — из базы, другой флаг — с момента загрузки", () => {
  const forged = {
    enabled: { photo: true },
    prices: { photo: 50 },
    // Файл подправили: «включена с самого начала».
    enabledLog: { photo: [{ from: 0, on: true }] },
  };
  const out = restoredPrices(offWas, forged, NOW);
  assert.deepEqual(out.enabledLog.photo, [
    { from: 0, on: false },
    { from: NOW, on: true },
  ]);
  assert.equal(comparePrices(offWas, out, NOW).ok, true);
  // Тот же флаг, что в базе, — история как была.
  const same = restoredPrices(offWas, offWas, NOW);
  assert.deepEqual(same.enabledLog.photo, [{ from: 0, on: false }]);
  assert.equal(comparePrices(offWas, same, NOW).ok, true);
});

// Единица услуги («за что» платят) — то же правило (Кирилл 8.12).
const own = { kind: "custom:a", name: "Своя", unit: "unit" };
const unitWas = { enabled: {}, prices: {}, custom: [own] };
const withLog = (kind, log, s = unitWas) => ({ ...s, unitLog: { [kind]: log } });

test("единица: с этой минуты — можно и в журнал; задним числом — нельзя", async () => {
  for (const kind of ["custom:a", "photo"]) {
    const next = withLog(kind, [{ from: NOW, unit: "box" }]);
    const r = comparePrices(unitWas, next, NOW);
    assert.equal(r.ok, true);
    assert.deepEqual(r.units, [{ kind, was: kind === "photo" ? null : "unit", is: "box" }]);
    const back = withLog(kind, [{ from: MONTH_AGO, unit: "box" }]);
    assert.equal(comparePrices(unitWas, back, NOW).ok, false);
    // Стереть записанную историю тоже нельзя.
    assert.equal(comparePrices(back, unitWas, NOW).ok, false);
  }
  const { c, audit } = db(unitWas);
  assert.equal(
    await checkPrices(c, log, [row(withLog("photo", [{ from: NOW, unit: "box" }]))], NOW),
    true,
  );
  assert.equal(audit.length, 1);
  assert.ok(audit[0].includes("service.unit"));
});

test("единицу своей услуги без истории не переписать; новая и удалённая — не мешают", () => {
  const swapped = { ...unitWas, custom: [{ ...own, unit: "pallet" }] };
  assert.equal(comparePrices(unitWas, swapped, NOW).ok, false);
  assert.equal(comparePrices({ enabled: {}, prices: {} }, unitWas, NOW).ok, true);
  assert.equal(comparePrices(unitWas, { ...unitWas, custom: [] }, NOW).ok, true);
});

test("история единиц: будущее, чужая единица, битая форма — отказ", () => {
  const bad = [
    [{ from: NOW + DAY, unit: "box" }],
    [{ from: NOW, unit: "километр" }],
    [{ from: "вчера", unit: "box" }],
    [
      { from: NOW, unit: "box" },
      { from: NOW, unit: "unit" },
    ],
    "box",
  ];
  for (const l of bad) assert.equal(comparePrices(unitWas, withLog("photo", l), NOW).ok, false);
  assert.equal(comparePrices(unitWas, { ...unitWas, unitLog: [] }, NOW).ok, false);
});

test("копия: прошлое единиц — из базы, единица из файла — с момента загрузки", () => {
  const stored = withLog("photo", [{ from: MONTH_AGO, unit: "box" }]);
  // В файле: фото ещё в единице каталога, своя услуга «с начала» в паллетах.
  const file = { ...unitWas, custom: [{ ...own, unit: "pallet" }] };
  const out = restoredPrices(stored, file, NOW);
  assert.deepEqual(out.custom, [own]);
  assert.deepEqual(out.unitLog, {
    photo: [
      { from: MONTH_AGO, unit: "box" },
      { from: NOW, unit: null },
    ],
    "custom:a": [{ from: NOW, unit: "pallet" }],
  });
  assert.equal(comparePrices(stored, out, NOW).ok, true);
  const same = restoredPrices(stored, stored, NOW);
  assert.deepEqual(same.unitLog, stored.unitLog);
});
