/**
 * Шифр секретов в базе: ключи селлеров к площадкам (`connectors.js`) и
 * полные коды «Честного знака» (`deskMarks.js`, миграция 077).
 *
 * AES-256-GCM, ключ — `CONNECTOR_SECRET_KEY` в окружении (32 байта base64),
 * не в базе: копия базы (ночная в Selectel) без ключа секретов не отдаёт.
 * Шифротекст привязан к записи через `aad` (компания, id): переставленный в
 * другую строку или компанию — не открывается.
 *
 * Для разных секретов — разные ключи, выведенные из одного (`subKey`, HKDF):
 * утечка шифротекста одного вида не помогает читать другой.
 */
/* global require, module, Buffer */
/* eslint-disable @typescript-eslint/no-require-imports */
const { createCipheriv, createDecipheriv, randomBytes, hkdfSync } = require("node:crypto");

/** Шифр с ключом `key` (32 байта). Нет ключа или не тот размер — `null`. */
function createSealer(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) return null;
  return {
    seal(plain, aad) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      c.setAAD(Buffer.from(aad));
      const body = Buffer.concat([c.update(JSON.stringify(plain), "utf8"), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    open(blob, aad) {
      const d = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(blob.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(blob.subarray(28)), d.final()]).toString("utf8"));
    },
  };
}

/** `CONNECTOR_SECRET_KEY`: 32 байта в base64. Нет или не тот размер — `null`. */
function readSecretKey(value) {
  if (typeof value !== "string" || !value) return null;
  const buf = Buffer.from(value, "base64");
  return buf.length === 32 ? buf : null;
}

/**
 * Свой ключ для вида секрета (`purpose`) из общего. Ключи площадок шифруются
 * самим общим ключом — так было до этого модуля, их не перешифровываем.
 */
function subKey(key, purpose) {
  if (!Buffer.isBuffer(key) || key.length !== 32) return null;
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), `uklad:${purpose}`, 32));
}

module.exports = { createSealer, readSecretKey, subKey };
