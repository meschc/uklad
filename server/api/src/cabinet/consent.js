/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Согласие на обработку персональных данных — запись факта (152-ФЗ, ст. 9).
 *
 * Галочка под формой ведёт на «Согласие» и «Политику» правового раздела
 * сайта. Хранить надо, на какую их редакцию человек согласился: дату
 * редакции сайт печатает словами (`updated` в `src/site/data/legal/consent.ts`),
 * здесь та же дата — кодом для таблицы и словами для теста, который роняет
 * сборку, если редакцию на сайте сменили, а сервер — нет.
 *
 * Правишь «Согласие» — меняешь обе строки здесь вместе с его `updated`.
 */
const CONSENT_EDITION = Object.freeze({ id: "2026-11-28", label: "28 ноября 2026 года" });

const { clientIp } = require("../rateLimit");

/**
 * Дописать строку согласия в той же транзакции `c`, что создаёт аккаунт:
 * сбой записи откатывает и аккаунт.
 */
async function noteConsent(c, { accountId, purpose, req, trustProxy }) {
  const agent = req.headers["user-agent"];
  await c.query(`SELECT auth.note_consent($1, $2, $3, $4, $5)`, [
    accountId,
    purpose,
    CONSENT_EDITION.id,
    clientIp(req, trustProxy),
    typeof agent === "string" ? agent : "",
  ]);
}

module.exports = { CONSENT_EDITION, noteConsent };
