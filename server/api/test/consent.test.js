/* global require, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
// Редакция согласия на сервере совпадает с той, что печатает сайт: правят
// документы — сервер обязан узнать, на какой текст теперь соглашаются.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { CONSENT_EDITION } = require("../src/cabinet/consent");

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

test("редакция согласия — та же, что печатает сайт под «Согласием»", () => {
  const doc = readFileSync(join(__dirname, "../../../src/site/data/legal/consent.ts"), "utf8");
  const m = /updated: c\("([^"]+)"/.exec(doc);
  assert.ok(m, "не нашёл updated в src/site/data/legal/consent.ts");
  assert.equal(
    m[1],
    CONSENT_EDITION.label,
    "сменили редакцию документов — смените и CONSENT_EDITION",
  );
});

test("код редакции — та же дата, что словами", () => {
  const [d, month, y] = CONSENT_EDITION.label.split(" ");
  const id = `${y}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${d.padStart(2, "0")}`;
  assert.equal(CONSENT_EDITION.id, id);
});
