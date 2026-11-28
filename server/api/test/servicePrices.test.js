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
