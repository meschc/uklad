// Стенд операций стола для тестов с базой: сервер с кабинетом и столами,
// компания со снимком и бейджами, стол на устройстве. Хуки `before`/`after`
// ставятся при импорте; `db` — живая привязка, заполняется в `before`.
/* global process, fetch, setTimeout */
import { before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import http from "node:http";
import { randomBytes } from "node:crypto";

const require = createRequire(import.meta.url);
export const SKIP = !process.env.PG_ADMIN_URL && "нет PG_ADMIN_URL";

const ORIGIN = "https://u-klad.ru";
const PW = "очень-длинный-пароль";
export let db;
// Ключ шифрования стенда: без него сервер не принимает коды ЧЗ (`mark_key`).
export const SECRET_KEY = randomBytes(32);
let server, base, cookieName, deskCookieName;
const sent = [];

before(async () => {
  if (SKIP) return;
  const helpers = await import("../../db/test/helpers.js");
  const { createApp, send, readBody } = require("../src/server.js");
  const { createAuth } = require("../src/cabinet/auth.js");
  const { createDeskBadges } = require("../src/cabinet/deskBadges.js");
  const { createSnapshot } = require("../src/cabinet/snapshot.js");
  const { createDesks } = require("../src/cabinet/desks.js");
  const { createTeam } = require("../src/cabinet/team.js");
  db = await helpers.setupDb();
  const cfg = { publicUrl: ORIGIN, allowedOrigins: [ORIGIN], trustProxy: true };
  const quiet = { error() {} };
  const mail = { sendTo: async (m) => void sent.push(m) };
  const auth = createAuth({ pool: db.pool, cfg, send, readBody, log: quiet, mail });
  const badges = createDeskBadges({ auth, send, log: quiet });
  const snapshot = createSnapshot({ auth, send, log: quiet });
  const desks = createDesks({ auth, cfg, send, log: quiet, secretKey: SECRET_KEY });
  const team = createTeam({ auth, cfg, send, log: quiet });
  cookieName = auth.cookieName;
  deskCookieName = desks.cookieName;
  const cabinet = {
    handle: async (req, res, url) =>
      (await desks.handle(req, res, url)) ||
      (await auth.handle(req, res, url)) ||
      (await team.handle(req, res, url)) ||
      (await badges.handle(req, res, url)) ||
      (await snapshot.handle(req, res, url)),
  };
  server = http.createServer(
    createApp({
      cfg: { ...cfg, rateCapacity: 50, ratePerMinute: 50 },
      db: {},
      mail: {},
      cabinet,
      log: quiet,
    }),
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (SKIP) return;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await db.teardown();
});

export async function call(path, { body, raw, cookie, desk, org, ip = "10.0.1.1" } = {}) {
  const res = await fetch(base + path, {
    method: body || raw ? "POST" : "GET",
    headers: {
      Origin: ORIGIN,
      "X-Forwarded-For": ip,
      ...(body || raw ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: `${cookieName}=${cookie}` } : {}),
      ...(desk ? { Cookie: `${deskCookieName}=${desk}` } : {}),
      ...(org ? { "X-Uklad-Org": org } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  return {
    status: res.status,
    json: await res.json().catch(() => null),
    cookies: res.headers.getSetCookie(),
  };
}

/** Регистрация целиком → кука и компания. */
export async function owner(email, ip) {
  const body = { email, password: PW, kind: "warehouse", consent: true };
  assert.equal((await call("/api/auth/register", { body, ip })).status, 202);
  let code;
  for (let i = 0; i < 50 && !code; i++) {
    const m = sent.findLast((x) => x.to === email);
    if (m) code = /^(\d{6})/.exec(m.subject)[1];
    else await new Promise((r) => setTimeout(r, 10));
  }
  const res = await fetch(base + "/api/auth/verify", {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "X-Forwarded-For": ip },
    body: JSON.stringify({ email, code }),
  });
  const token = new RegExp(`${cookieName}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
  return { cookie: token, org: (await res.json()).orgId };
}

const PLAN = { plan: "start" };
export const staff = () => [
  { id: "stf-boss", name: "Игорь", role: "Управляющий склада", hourlyRate: 900, phone: "+7 900" },
  { id: "stf-ivan", name: "Иван", role: "Упаковщик", hourlyRate: 300, email: "i@x.ru" },
  { id: "stf-olga", name: "Ольга", role: "Старший смены", hourlyRate: 500 },
];
export const cabinetData = () => ({
  warehouse: {
    id: "wh_1",
    name: "Мезонин",
    staff: staff(),
    partners: [{ id: "p1", name: "ООО Ромашка", contact: "+7 999 000-00-00" }],
  },
  products: [{ id: "pr1", sku: "A-1", name: "Кружка", partnerId: "p1" }],
  docRecords: [{ id: "d1", kind: "shipment", confirmed: true }],
  staffEvents: [{ id: "e1", staffId: "stf-ivan", type: "shift_start", at: 1 }],
  disputes: [
    { id: "q1", kind: "shortage", resolution: "returned" },
    { id: "q2", kind: "extra" },
  ],
  otherWarehouses: [{ id: "wh_2", name: "Второй", staff: staff() }],
  boxes: [{ id: "b1" }],
  requests: [
    { id: "r1", productId: "pr1", qty: 5, status: "in_progress", note: "Тула" },
    { id: "r2", productId: "pr1", qty: 1, status: "shipped", note: "Тула" },
  ],
  chats: { c1: { text: "секрет" } },
  subscription: PLAN,
  // Стол — устройство склада (`deskPlace.js`): без него стол не открыть.
  devices: [
    { id: "dev-1", name: "Стол 1", station: "pack", createdAt: 1 },
    { id: "dev-2", name: "Стол 2", station: "pack", createdAt: 1 },
    // Процесс держит сервер (`stationAt`): работу каждого процесса — с
    // устройства этого процесса.
    { id: "dev-pick", name: "ТСД сборки", station: "picking", createdAt: 1 },
    { id: "dev-recv", name: "Приёмка", station: "receiving", createdAt: 1 },
    { id: "dev-ship", name: "Отгрузка", station: "shipping", createdAt: 1 },
    { id: "dev-inv", name: "ТСД инвентаризации", station: "inventory", createdAt: 1 },
  ],
});

export const tokenOf = (cookies, name) =>
  new RegExp(`^${name}=([^;]*)`).exec(cookies.find((c) => c.startsWith(`${name}=`)) ?? "")?.[1];

export async function login(email) {
  const r = await call("/api/auth/login", { body: { email, password: PW }, ip: "10.0.3.9" });
  assert.equal(r.status, 200);
  return tokenOf(r.cookies, cookieName);
}

/** Компания со снимком и бейджами → руководитель и коды бейджей. */
export async function company(email, ip) {
  const a = await owner(email, ip);
  const first = await call("/api/cabinet/snapshot", {
    ...a,
    body: { version: 0, format: 8, data: cabinetData() },
  });
  assert.equal(first.status, 200);
  const code = async (staffRef) =>
    (await call("/api/cabinet/badges/issue", { ...a, body: { staffRef } })).json.code;
  // Права у стола — по роли (миграция 024): Игорь и Ольга — начальники склада,
  // у Ивана роли нет. Должность в снимке на права не влияет.
  const team = (await call("/api/team", a)).json;
  const chief = team.roles.find(
    (r) => r.name === "Начальник склада" && r.warehouseRef === "wh_1",
  ).id;
  for (const staffRef of ["stf-boss", "stf-olga"]) {
    const set = await call("/api/team/desk-role", { ...a, body: { staffRef, roleId: chief } });
    assert.equal(set.status, 200);
  }
  return { a, boss: await code("stf-boss"), ivan: await code("stf-ivan") };
}

export async function makeDesk(who, deviceRef = "dev-1") {
  const r = await call("/api/cabinet/desks", { ...who, body: { deviceRef, name: "Стол 1" } });
  assert.equal(r.status, 200);
  const desk = tokenOf(r.cookies, deskCookieName);
  assert.ok(desk);
  // Кука входа руководителя в этом браузере стёрта.
  assert.ok(r.cookies.some((c) => c.startsWith(`${cookieName}=;`)));
  return desk;
}

export const ops = (desk, list) => call("/api/desk/ops", { desk, body: { ops: list } });
export const mark = (key, eventId, type, at = Date.now() - 500) => ({
  key,
  kind: "shift_mark",
  body: { eventId, type, at, station: "pack" },
});
export const undo = (key, eventId, at = Date.now()) => ({
  key,
  kind: "shift_undo",
  body: { eventId, at },
});
export async function serverEvents(email, org) {
  const cookie = await login(email);
  const snap = (await call("/api/cabinet/snapshot", { cookie, org })).json.snapshot;
  return { snap, ids: snap.data.staffEvents.map((e) => [e.id, e.staffId]) };
}

/**
 * Кабинет, в котором весь товар откуда-то пришёл: на каждую строку тары и
 * короба — ввод начального остатка. Без него сервер такую запись поверх
 * живого кабинета не примет (`stockBalance.js`).
 */
export function stocked(data) {
  const rows = [...(data.boxes ?? []), ...(data.outboundBoxes ?? [])];
  const events = rows.flatMap((b) =>
    (b.lines ?? []).map((l, i) => ({
      id: `open-${b.id}-${i}`,
      productId: l.productId,
      qty: l.qty,
      boxId: b.id,
      timestamp: 1,
      opening: true,
    })),
  );
  return { ...data, receivingEvents: [...(data.receivingEvents ?? []), ...events] };
}
