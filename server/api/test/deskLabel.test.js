/**
 * Ярлык Ozon новым способом (`ozonLabel` в `deskLabel.js`): задание →
 * статус → файл по ссылке Ozon. Ссылка — только https с доменов Ozon, файл —
 * только PDF, ключ Ozon на скачивание не уходит.
 */
/* global require, Buffer, Response, fetch */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ozonLabel, fileUrlOk } = require("../src/cabinet/deskLabel");
const { allowed } = require("../src/cabinet/connectors");

const log = { error() {} };
const noWait = async () => {};
const PDF = () => new Response(Buffer.from("%PDF-1.7 ярлык"));

/** Ozon по сценарию: ответ на каждый вызов по очереди, вызовы записываются. */
function fakeOzon(answers) {
  const calls = [];
  return {
    calls,
    ask: async (call) => {
      calls.push(call);
      return answers.shift() ?? { ok: false, error: "upstream" };
    },
  };
}

const created = {
  ok: true,
  data: {
    tasks: [
      { task_id: 11, task_type: "big_label" },
      { task_id: 12, task_type: "small_label" },
    ],
  },
};

test("ярлык Ozon: маленький ярлык, ждём файл, скачиваем без ключа", async () => {
  const oz = fakeOzon([
    created,
    { ok: true, data: { status: { code: "in_progress" } } },
    {
      ok: true,
      data: { status: { code: "completed" }, file_url: "https://cdn1.ozone.ru/s3/l.pdf" },
    },
  ]);
  const fetched = [];
  const r = await ozonLabel({
    ask: oz.ask,
    externalId: "123-1",
    log,
    wait: noWait,
    fetchImpl: async (url, init) => {
      fetched.push({ url, init });
      return PDF();
    },
  });
  assert.equal(r.ok, true);
  assert.match(Buffer.from(r.file, "base64").toString(), /^%PDF/);
  assert.deepEqual(oz.calls[0], {
    method: "POST",
    path: "/v3/posting/fbs/package-label/create",
    body: { posting_numbers: ["123-1"] },
  });
  // Задание маленького ярлыка (58×40), а не первое.
  assert.deepEqual(oz.calls[1].body, { task_id: 12 });
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].init.redirect, "error");
  assert.equal(JSON.stringify(fetched[0].init.headers).includes("Api-Key"), false);
});

test("ярлык Ozon: не готов за отведённое время — pending, стол повторит", async () => {
  const busy = { ok: true, data: { status: { code: "pending" } } };
  const oz = fakeOzon([created, busy, busy, busy, busy]);
  const r = await ozonLabel({
    ask: oz.ask,
    externalId: "1",
    log,
    wait: noWait,
    waitMs: 3000,
    fetchImpl: async () => assert.fail("файла ещё нет"),
  });
  assert.equal(r.ok, false);
  assert.equal(r.pending, true);
});

test("ярлык Ozon: ошибка задания — причина Ozon в detail", async () => {
  const oz = fakeOzon([
    created,
    {
      ok: true,
      data: {
        status: {
          code: "error",
          unprinted_postings: [{ posting_number: "1", message: "Отправление не собрано" }],
        },
      },
    },
  ]);
  const r = await ozonLabel({ ask: oz.ask, externalId: "1", log, wait: noWait, fetchImpl: fetch });
  assert.deepEqual(r, { ok: false, error: "upstream", detail: "Отправление не собрано" });
});

test("ярлык Ozon: чужая ссылка или не PDF — не скачиваем и не отдаём", async () => {
  for (const url of [
    "http://cdn1.ozone.ru/l.pdf",
    "https://evil.example/l.pdf",
    "https://ozone.ru.evil.example/l.pdf",
    "https://user:pw@cdn1.ozone.ru/l.pdf",
    "https://cdn1.ozone.ru:8443/l.pdf",
    "https://127.0.0.1/l.pdf",
    "https://functions.yandexcloud.net/x",
  ]) {
    assert.equal(fileUrlOk(url), null, url);
    const oz = fakeOzon([created, { ok: true, data: { file_url: url } }]);
    const r = await ozonLabel({
      ask: oz.ask,
      externalId: "1",
      log,
      wait: noWait,
      fetchImpl: async () => assert.fail(`скачал ${url}`),
    });
    assert.equal(r.ok, false, url);
  }
  const oz = fakeOzon([created, { ok: true, data: { file_url: "https://cdn1.ozone.ru/l.pdf" } }]);
  const html = await ozonLabel({
    ask: oz.ask,
    externalId: "1",
    log,
    wait: noWait,
    fetchImpl: async () => new Response("<html>"),
  });
  assert.equal(html.ok, false);
  // Большой файл без content-length обрывается на пределе, а не читается целиком.
  const big = fakeOzon([created, { ok: true, data: { file_url: "https://cdn1.ozone.ru/l.pdf" } }]);
  const huge = await ozonLabel({
    ask: big.ask,
    externalId: "1",
    log,
    wait: noWait,
    fetchImpl: async () =>
      new Response(Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(6 * 1024 * 1024)])),
  });
  assert.equal(huge.ok, false);
  assert.ok(fileUrlOk("https://storage.yandexcloud.net/ozon/l.pdf"));
});

test("ярлык Ozon: отказ create отдаётся как есть, задания нет — upstream", async () => {
  const denied = { ok: false, error: "rejected", status: 403 };
  assert.deepEqual(
    await ozonLabel({ ask: fakeOzon([denied]).ask, externalId: "1", log, wait: noWait }),
    denied,
  );
  const empty = await ozonLabel({
    ask: fakeOzon([{ ok: true, data: { tasks: [] } }]).ask,
    externalId: "1",
    log,
    wait: noWait,
  });
  assert.equal(empty.error, "upstream");
});

test("ярлык Ozon: новые методы только серверу, не прокси кабинета", () => {
  for (const path of [
    "/v3/posting/fbs/package-label/create",
    "/v2/posting/fbs/package-label/get",
  ]) {
    assert.equal(allowed("ozon", "POST", path, "server"), true, path);
    assert.equal(allowed("ozon", "POST", path, "proxy"), false, path);
  }
});
