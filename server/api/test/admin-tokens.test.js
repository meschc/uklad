/**
 * Цвета админки — копия токенов кабинета (`src/index.css`): сервер Tailwind не
 * видит, поэтому `views/styles.js` держит их сам. Копия отставала молча (жёлтый
 * «внимания» в ДС, оранжевый в админке) — этот тест ловит расхождение сразу.
 * Поменяли токен в `src/index.css` — поправьте и `styles.js`.
 */
/* global require, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CSS } = require("../src/admin/views/styles");

const DS_FILE = path.join(__dirname, "../../../src/index.css");

/** Токен админки → токен кабинета. */
const MAP = {
  bg: "background",
  fg: "foreground",
  muted: "muted-foreground",
  rail: "shell",
  soft: "muted",
  border: "border",
  input: "input",
  primary: "primary",
  "primary-text": "primary-text",
  danger: "destructive",
  "danger-text": "destructive-text",
  ok: "success",
  warn: "warning",
  "warn-ink": "warning-ink",
};

/** `--имя: H S% L%;` из блока, который начинается с `opener`, до его `}`. */
function dsBlock(css, opener) {
  const start = css.indexOf(opener);
  const body = css.slice(start, css.indexOf("\n  }", start));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
}

/** `--имя:hsl(H S% L%)` из блока админки (светлая — до `@media`, тёмная — после). */
function adminBlock(css) {
  return Object.fromEntries(
    [...css.matchAll(/--([\w-]+):hsl\(([^)/]+)\)/g)].map((m) => [m[1], m[2].trim()]),
  );
}

test("цвета админки совпадают с токенами кабинета", { skip: !fs.existsSync(DS_FILE) }, () => {
  const ds = fs.readFileSync(DS_FILE, "utf8");
  const cut = CSS.indexOf("@media (prefers-color-scheme:dark)");
  const light = adminBlock(CSS.slice(CSS.indexOf(":root{"), cut));
  const dark = adminBlock(CSS.slice(cut, CSS.indexOf("}}", cut)));
  const dsLight = dsBlock(ds, "  :root {");
  const dsDark = { ...dsLight, ...dsBlock(ds, "  .dark {") };
  for (const [admin, token] of Object.entries(MAP)) {
    assert.ok(dsLight[token] && dsDark[token], `в src/index.css нет --${token}`);
    assert.equal(light[admin], dsLight[token], `светлая: --${admin} ≠ --${token}`);
    assert.equal(dark[admin], dsDark[token], `тёмная: --${admin} ≠ --${token}`);
  }
});
