/**
 * Счёт продавцу: разбор тела и отказы до базы. Суммы, НДС и реквизиты —
 * общий модуль, его проверяют `billing.test.ts` и `sellerInvoices.test.ts`.
 */
/* global require, URL, console */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { readIssue, readMark, createSellerInvoices } = require("../src/cabinet/sellerInvoices");

const body = (more) => ({
  warehouse: "wh-1",
  partner: "ptr-1",
  period: "2026-11",
  total: 1000,
  ...more,
});

test("тело: склад, продавец, месяц и итог; строки из браузера не читаются", () => {
  const ok = readIssue(body({ lines: [{ name: "x", qty: 1, price: 999 }] }));
  assert.deepEqual(ok, body());
  assert.equal(readIssue(body({ period: "2026-13" })), null);
  assert.equal(readIssue(body({ partner: "../x" })), null);
  for (const total of [undefined, null, -1, 1.5, "1000", Infinity]) {
    assert.equal(readIssue(body({ total })), null, String(total));
  }
});

test("отметка: id — uuid, отмена — только с причиной", () => {
  const id = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  assert.deepEqual(readMark({ id }, false), { id });
  assert.equal(readMark({ id }, true), null);
  assert.deepEqual(readMark({ id, reason: " опечатка " }, true), { id, reason: "опечатка" });
  assert.equal(readMark({ id: "1" }, false), null);
});

test("счёт за текущий месяц — отказ до базы", async () => {
  const sent = [];
  const api = createSellerInvoices({
    auth: {
      readJson: async () => body(),
      withSession: async () => {
        throw new Error("до базы дойти не должно");
      },
    },
    send: (_res, status, b) => sent.push([status, b]),
    log: console,
    now: () => Date.UTC(2026, 10, 15),
  });
  await api.handle({ method: "POST" }, {}, new URL("http://x/api/cabinet/seller-invoices"));
  assert.deepEqual(sent, [[409, { ok: false, error: "period_open" }]]);
});
