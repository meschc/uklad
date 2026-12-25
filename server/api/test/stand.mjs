// Стенд кабинета на настоящем Postgres: весь кабинет, как в `server.js`,
// почта — в память. Им пользуются матрица прав (`roleMatrix.pg.test.mjs`) и
// браузерный прогон с сервером (`e2e/server/stand.mjs`): одна сборка
// маршрутов на оба, чтобы новый маршрут не попал в один и выпал из другого.
/* global fetch, setTimeout, Buffer, Response */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import http from "node:http";

const require = createRequire(import.meta.url);

export const PW = "очень-длинный-пароль";

/**
 * Поднимает базу и сервер. `origin` — откуда ходит клиент (по http кука без
 * `Secure`, как локально), `extra` — свой обработчик перед кабинетом.
 */
export async function startStand({ origin, port = 0, host = "127.0.0.1", extra } = {}) {
  const helpers = await import("../../db/test/helpers.js");
  const { createApp, send, readBody } = require("../src/server.js");
  const mod = (name) => require(`../src/cabinet/${name}.js`);
  const db = await helpers.setupDb();
  const sent = [];
  const cfg = { publicUrl: origin, allowedOrigins: [origin], trustProxy: true };
  const log = { error() {}, warn() {}, log() {} };
  const mail = { sendTo: async (m) => void sent.push(m) };
  const auth = mod("auth").createAuth({ pool: db.pool, cfg, send, readBody, log, mail });
  const secretKey = Buffer.alloc(32, 7);
  const fetchImpl = async () =>
    new Response(JSON.stringify({ orders: [] }), {
      headers: { "content-type": "application/json" },
    });
  const pull = mod("orderPull").createOrderPull({ auth, log, secretKey, fetchImpl });
  const realtime = { notify: async () => {} };
  const admin = require("../src/db.js").openDb(":memory:").raw;
  const limits = mod("planLimits").createPlanLimits({ db: admin, auth, send });
  const parts = [
    limits,
    mod("desks").createDesks({ auth, cfg, send, log, secretKey }),
    auth,
    mod("team").createTeam({
      auth,
      cfg,
      send,
      log,
      limits,
      inviteRate: { capacity: 500, refillPerMinute: 500 },
    }),
    mod("account").createAccount({ pool: db.pool, auth, send, cfg, log }),
    mod("snapshot").createSnapshot({ auth, send, log, limits }),
    mod("journal").createJournal({ auth, send, log }),
    mod("goodsPath").createGoodsPath({ auth, send, log }),
    mod("receivingAnswers").createReceivingAnswers({ auth, send, log }),
    mod("sellerRequests").createSellerRequests({ auth, send, log }),
    mod("sellerJournal").createSellerJournal({ auth, send, log }),
    mod("sellerInvoices").createSellerInvoices({ auth, send, log }),
    mod("deskBadges").createDeskBadges({ auth, send, log, limits }),
    mod("company").createCompanyLookup({ auth, send, log, token: undefined }),
    mod("orgName").createOrgName({ auth, send }),
    mod("plan").createPlan({ auth, db: admin, send, log }),
    mod("connectors").createConnectors({ auth, send, log, secretKey, pull, fetchImpl }),
    mod("chat").createChat({ auth, realtime, send, log }),
  ];
  const cookieName = auth.cookieName;
  const cabinet = {
    handle: async (req, res, url) => {
      if (extra && (await extra(req, res, url))) return true;
      for (const p of parts) if (await p.handle(req, res, url)) return true;
      return false;
    },
  };
  const server = http.createServer(
    createApp({
      cfg: { ...cfg, rateCapacity: 5000, ratePerMinute: 5000 },
      db: {},
      mail: {},
      cabinet,
      log,
    }),
  );
  await new Promise((r) => server.listen(port, host, r));
  const base = `http://${host}:${server.address().port}`;

  async function call(method, path, { body, cookie, org, ip = "10.9.0.1" } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        Origin: origin,
        "X-Forwarded-For": ip,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: `${cookieName}=${cookie}` } : {}),
        ...(org ? { "X-Uklad-Org": org } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // не JSON — оставим текст
    }
    return { status: res.status, json, text, res };
  }
  const post = (path, o) => call("POST", path, o);
  const cookieOf = (res) =>
    new RegExp(`${cookieName}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];

  async function lastMail(to) {
    for (let i = 0; i < 100; i++) {
      const m = sent.findLast((x) => x.to === to);
      if (m) return m;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`письма для ${to} нет`);
  }
  const tokenIn = (m) => /#invite=([A-Za-z0-9_-]{43})/.exec(m.text)[1];

  /** Регистрация владельца склада с подтверждением почты. */
  async function owner(email, ip) {
    const body = { email, password: PW, kind: "warehouse", consent: true };
    assert.equal((await post("/api/auth/register", { body, ip })).status, 202);
    const code = /^(\d{6})/.exec((await lastMail(email)).subject)[1];
    const r = await post("/api/auth/verify", { body: { email, code }, ip });
    return { cookie: cookieOf(r.res), org: r.json.orgId, ip, email };
  }

  /** Приглашение без входа по нему: токен из письма. */
  async function invite(boss, email, body) {
    const inv = await post("/api/team/invite", { ...boss, body: { email, ...body } });
    assert.equal(inv.status, 200, `${email}: ${inv.text}`);
    return tokenIn(await lastMail(email));
  }

  /** Приглашение и вход по нему: роль и склад — в `body`. */
  async function join(boss, email, body) {
    const token = await invite(boss, email, body);
    const acc = await post("/api/auth/invite/accept", {
      body: { token, password: PW, consent: true },
      ip: boss.ip,
    });
    assert.equal(acc.status, 200, `${email}: ${acc.text}`);
    return { cookie: cookieOf(acc.res), org: acc.json.orgId, ip: boss.ip, email };
  }

  const snap = async (who) => (await call("GET", "/api/cabinet/snapshot", who)).json?.snapshot;

  async function writeCabinet(who, data) {
    const cur = await snap(who);
    const r = await post("/api/cabinet/snapshot", {
      ...who,
      body: { version: cur?.version ?? 0, format: 8, data },
    });
    assert.equal(r.status, 200, r.text);
  }

  async function stop() {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await db.teardown();
  }

  return { base, cookieName, call, post, owner, invite, join, snap, writeCabinet, stop };
}
