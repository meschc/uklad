/**
 * Письма начальникам склада: компанию удаляет владелец (миграция 079). Кому и
 * когда — решает база (`server/db/test/eraseOrg.test.js`); здесь — что письмо
 * с датой и архивом, а неотправленное не считается отправленным.
 */
/* global require */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { createNotifier } = require("../src/cabinet/notify");

const row = (id, step) => ({
  account_id: id,
  email: `${id}@sklad.ru`,
  leaves_at: new Date("2027-01-15T10:00:00Z"),
  leaves_exact: "2027-01-15 10:00:00.123456+00",
  step,
});

test("письмо с датой и архивом; не ушло — отметки нет, остальные получают", async () => {
  const letters = [];
  const noticed = [];
  const notifier = createNotifier({
    pool: {
      query: async (sql, args) => {
        if (sql.includes("leaving_due")) return { rows: [row("a", 1), row("b", 3)] };
        noticed.push(args);
        return { rows: [] };
      },
    },
    telegram: { enabled: false },
    mail: {
      sendTo: async (m) => {
        if (m.to === "a@sklad.ru") throw new Error("почта лежит");
        letters.push(m);
      },
    },
    appUrl: "https://u-klad.ru/app/",
    log: { error() {} },
  });
  assert.equal(await notifier.tickLeaving(), 1);
  assert.deepEqual(noticed, [["b", "2027-01-15 10:00:00.123456+00", 3]]);
  assert.match(letters[0].subject, /Последний день.*15 января 2027/);
  assert.match(letters[0].text, /https:\/\/u-klad\.ru\/app\//);
  assert.match(letters[0].text, /Скачать архив/);
});
