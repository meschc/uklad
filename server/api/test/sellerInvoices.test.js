/**
 * Счёт продавцу: разбор тела, суммы и реквизиты. Ошибка здесь — счёт на
 * ноль рублей, тихий ноль вместо услуги без цены, сумма из браузера вместо
 * своей или счёт без банка, по которому продавец не сможет заплатить.
 */
/* global require, URL, console */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  readIssue,
  readMark,
  priceLines,
  executorOf,
  customerOf,
  termsOf,
  mskMonth,
  createSellerInvoices,
} = require("../src/cabinet/sellerInvoices");

const body = (lines) => ({ warehouse: "wh-1", partner: "ptr-1", period: "2026-11", lines });

test("тело: склад, продавец, месяц и строки; битое — 400", () => {
  const ok = readIssue(body([{ name: " Сборка ", unit: "piece", qty: 5, price: 10.5, sum: 1 }]));
  assert.deepEqual(ok.lines, [{ name: "Сборка", unit: "piece", qty: 5, price: 10.5 }]);
  assert.equal(readIssue(body([{ name: "Сборка", qty: 0, price: 1 }])), null);
  assert.equal(readIssue(body([{ name: "", qty: 1, price: 1 }])), null);
  assert.equal(readIssue(body([{ name: "x", qty: 1, price: -1 }])), null);
  assert.equal(readIssue(body([{ name: "x", qty: 1, price: "10" }])), null);
  assert.equal(readIssue({ ...body([]), period: "2026-13" }), null);
  assert.equal(readIssue({ ...body([]), partner: "../x" }), null);
  // Цены нет — строка остаётся, чтобы отказать `unpriced`, а не потерять её.
  assert.equal(readIssue(body([{ name: "x", qty: 1, price: null }])).lines[0].price, null);
});

test("суммы считает сервер в копейках; без цены и на ноль — отказ", () => {
  const out = priceLines(
    [
      { name: "Сборка", unit: "piece", qty: 3, price: 10.1 },
      { name: "Короб", unit: "box", qty: 1, price: 50 },
    ],
    null,
  );
  assert.equal(out.totalKopecks, 3 * 1010 + 5000);
  assert.equal(out.vatKopecks, 0);
  assert.deepEqual(out.lines[0], {
    name: "Сборка",
    unit: "piece",
    qty: 3,
    priceKopecks: 1010,
    amountKopecks: 3030,
  });
  assert.equal(priceLines([{ name: "x", unit: "", qty: 1, price: null }], null), "unpriced");
  assert.equal(priceLines([{ name: "x", unit: "", qty: 1, price: 0 }], null), "empty");
  assert.equal(priceLines([], null), "empty");
});

test("НДС — в том числе, по ставке из кабинета; чужая ставка — без НДС", () => {
  const out = priceLines([{ name: "x", unit: "", qty: 1, price: 122 }], 22);
  assert.equal(out.vatKopecks, 2200);
  assert.deepEqual(
    termsOf({ vatRate: 22, signerName: " Иванов И. И. ", signerTitle: "Директор" }),
    {
      vatRate: 22,
      signer: { name: "Иванов И. И.", title: "Директор" },
    },
  );
  assert.deepEqual(termsOf({ vatRate: 18 }), { vatRate: null, signer: null });
  assert.deepEqual(termsOf(undefined), { vatRate: null, signer: null });
});

test("реквизиты: без ИНН, БИК, счёта или банка склада — нет счёта; продавцу нужны имя и ИНН", () => {
  const full = {
    org: "ООО Склад",
    inn: "7700000000",
    bik: "044525225",
    bankName: "Банк",
    bankAccount: "40702810000000000000",
  };
  assert.equal(executorOf(full).bank.account, "40702810000000000000");
  for (const k of ["inn", "bik", "bankName", "bankAccount"]) {
    assert.equal(executorOf({ ...full, [k]: "" }), null, k);
  }
  assert.equal(
    customerOf({ name: "Ромашка", legalName: "ООО Ромашка", inn: "1" }).name,
    "ООО Ромашка",
  );
  assert.equal(customerOf({ name: "Ромашка" }), null);
});

test("месяц закрыт по Москве: 31 декабря 22:00 UTC — уже январь", () => {
  assert.equal(mskMonth(Date.UTC(2026, 11, 31, 20, 59)), "2026-12");
  assert.equal(mskMonth(Date.UTC(2026, 11, 31, 21, 0)), "2027-01");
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
      readJson: async () => body([{ name: "x", unit: "", qty: 1, price: 1 }]),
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
