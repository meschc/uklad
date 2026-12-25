/**
 * Сервер Уклада на своей машине в РФ — замена облачной функции `server/leads`.
 *
 * Кирилл не хочет облака (решение 15.10): приёмник заявок живёт на своём
 * сервере, за Caddy, который отдаёт статику витрины и держит HTTPS. Поэтому
 * разбор заявки и письмо не переписаны, а взяты из `server/leads` как есть —
 * контракт с витриной один, и чинить его в двух местах нельзя.
 *
 * Что сверх облачной функции:
 *  - заявка сохраняется в SQLite до отправки письма: упала почта — заявка
 *    не пропала, её видно в базе (`mailed = 0`);
 *  - лимит частоты по IP и ловушка для ботов (аудит 21.10, п.4);
 *  - заявка вида `demo` с почтой получает в ответ персональную ссылку;
 *  - ежесуточная чистка: заявки старше `LEADS_RETENTION_DAYS` стираются;
 *  - у обращений в поддержку общий суточный потолок по числу и объёму:
 *    входа в кабинете на сервере пока нет, и лимит по IP не спасает от
 *    тысячи адресов. Упёрлись — `/api/health` говорит об этом сторожу.
 *
 * Маршруты:
 *   GET  /api/health      — жив ли сервер и база (для мониторинга)
 *   POST /api/leads       — заявка с формы (тело — `Lead` из `src/site/lib/leads.ts`)
 *   POST /api/support/reports — «Сообщить о проблеме» из кабинета (`src/lib/support/report.ts`)
 *   GET  /d/<токен>       — персональная демо-ссылка → кука-пропуск и кабинет
 *   GET  /api/demo/pass   — открыт ли этому браузеру демо-кабинет
 *   /api/auth/account*    — удаление аккаунта, выход на других устройствах
 *                           (`cabinet/account.js`)
 *   /api/auth/*, /api/staff/* — вход в кабинет (`cabinet/auth.js`), если
 *                           задан DATABASE_URL (Postgres, `server/db`)
 *   POST /api/company/lookup — реквизиты по ИНН (`cabinet/company.js`)
 *   POST /api/company/bank   — банк по БИК (`cabinet/company.js`)
 *   /api/chat/*           — чат кабинета (`cabinet/chat.js`, `cabinet/telegram.js`)
 *   POST /api/telegram/webhook — обновления Телеграм-бота уведомлений
 *
 * Все настройки — переменными окружения, образец в `deploy/.env.example`.
 */
/* global require, module, process, console, Buffer, URL, setInterval */
/* eslint-disable @typescript-eslint/no-require-imports */
const http = require("node:http");
const path = require("node:path");
const { parseLead, letterSubject, letterText } = require("../../leads/lead");
const { openDb } = require("./db");
const { createRateLimit, clientIp } = require("./rateLimit");
const { trimSlashes } = require("./trimSlashes");
const { newToken, isToken, demoLetter, deviceOf } = require("./demo");
const { parseReport, scrubDeep } = require("./support");
const { parseClientError, errorStore, createClientErrors, adminLink } = require("./clientErrors");

const MAX_BODY_BYTES = 32 * 1024;
// Обращение несёт журнал и обезличенную копию склада — оно крупнее заявки.
// Предел тот же, что держит кабинет (`MAX_REPORT_BYTES`).
const MAX_REPORT_BYTES = 512 * 1024;
const DAY_MS = 86_400_000;
/** Запись об ошибке — строка и верх стека, не больше нескольких килобайт. */
const MAX_ERROR_BYTES = 8 * 1024;

function readEnv(env) {
  const num = (name, fallback) => {
    const v = Number(env[name] ?? fallback);
    if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} должно быть числом > 0`);
    return v;
  };
  return {
    port: num("PORT", 8080),
    dbFile: env.DB_FILE ?? "/data/uklad.db",
    publicUrl: trimSlashes(env.PUBLIC_URL ?? "https://u-klad.ru"),
    allowedOrigins: (env.ALLOWED_ORIGIN ?? env.PUBLIC_URL ?? "https://u-klad.ru")
      .split(",")
      .map((o) => trimSlashes(o.trim()))
      .filter(Boolean),
    trustProxy: env.TRUST_PROXY === "1",
    retentionDays: num("LEADS_RETENTION_DAYS", 180),
    reportRetentionDays: num("REPORTS_RETENTION_DAYS", 90),
    reportsPerDay: num("REPORTS_PER_DAY", 500),
    reportsMbPerDay: num("REPORTS_MB_PER_DAY", 200),
    demoDays: num("DEMO_LINK_DAYS", 14),
    demoPerEmailPerDay: num("DEMO_PER_EMAIL_PER_DAY", 3),
    rateCapacity: num("RATE_LIMIT_BURST", 5),
    ratePerMinute: num("RATE_LIMIT_PER_MINUTE", 2),
    // Админка — свой порт и свой адрес. Без ADMIN_ORIGIN не запускается.
    adminPort: num("ADMIN_PORT", 8081),
    adminOrigin: trimSlashes(env.ADMIN_ORIGIN),
  };
}

function cookieValue(req, name) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

function send(res, status, payload, headers = {}) {
  const body = payload === undefined ? "" : JSON.stringify(payload);
  res.writeHead(status, {
    ...(body ? { "Content-Type": "application/json; charset=utf-8" } : {}),
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(body);
}

/** Origin запроса без хвостовых «/». */
function originOf(req) {
  return trimSlashes(req.headers.origin);
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

/** Тело с пределом в байтах: длинное обрываем, не дочитывая. */
function readBody(req, max = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      resolve(result);
    };
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) {
        // Дочитываем вхолостую, не копя: оборванный приём клиент принял бы за
        // сбой сети, а не за отказ.
        chunks.length = 0;
        finish({ ok: false, error: "too_large" });
        return;
      }
      if (!done) chunks.push(chunk);
    });
    req.on("end", () => finish({ ok: true, text: Buffer.concat(chunks).toString("utf8") }));
    req.on("error", () => finish({ ok: false, error: "aborted" }));
  });
}

/** Письмо-копия обращения: что случилось, где, сколько ошибок, ссылка в админку. */
function reportLetter(id, report, adminOrigin) {
  const lines = [
    report.message,
    "",
    `Экран: ${report.view || "—"}`,
    `Ошибок в журнале: ${report.errors}`,
    `Копия данных склада: ${report.hasSnapshot ? "есть, в админке" : "нет"}`,
  ];
  if (adminOrigin) lines.push("", ...adminLink(adminOrigin, `/support/${id}`));
  return {
    subject: `Обращение № ${id}${report.view ? ` · ${report.view}` : ""}`,
    text: lines.join("\n"),
  };
}

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const filled = (v) => typeof v === "string" && v.trim() !== "";
/** Человек не напишет, что случилось, быстрее чем за 2 секунды. */
const MIN_REPORT_MS = 2000;
const tooFast = (ms) => typeof ms === "number" && ms < MIN_REPORT_MS;

/**
 * Приложение без сети и почты внутри: их подают снаружи, чтобы тест мог
 * подменить письмо и базу в памяти, не трогая настоящий ящик.
 */
function createApp({
  cfg,
  db,
  mail,
  cabinet = null,
  now = () => new Date(),
  log = console,
  // Без файла SQLite (тесты кабинета подают пустую базу) приём ошибок выключен.
  clientErrors = db.raw
    ? createClientErrors({ store: errorStore(db.raw), mail, adminOrigin: cfg.adminOrigin, log })
    : null,
}) {
  const limiter = createRateLimit({
    capacity: cfg.rateCapacity,
    refillPerMinute: cfg.ratePerMinute,
  });
  // Ошибки — свой лимит: падение экрана не должно съесть человеку попытку
  // отправить заявку или обращение. Кабинет сам шлёт не больше 10 за загрузку.
  const errorLimiter = createRateLimit({ capacity: 10, refillPerMinute: 5 });

  async function handleLead(req, res) {
    const origin = originOf(req);
    const allowed = cfg.allowedOrigins.includes(origin) ? origin : "";
    const cors = allowed ? corsHeaders(allowed) : {};

    if (req.method === "OPTIONS") return send(res, allowed ? 204 : 403, undefined, cors);
    if (req.method !== "POST") return send(res, 405, { ok: false }, cors);
    if (!allowed) {
      log.error("[uklad] заявка с чужого источника:", origin || "(пусто)");
      return send(res, 403, { ok: false });
    }
    if (!limiter.take(clientIp(req, cfg.trustProxy))) {
      return send(res, 429, { ok: false }, { ...cors, "Retry-After": "60" });
    }

    const body = await readBody(req);
    if (!body.ok) return send(res, 413, { ok: false }, { ...cors, Connection: "close" });

    let raw;
    try {
      raw = JSON.parse(body.text);
    } catch {
      return send(res, 400, { ok: false }, cors);
    }

    // Ловушка для ботов: скрытое поле, которое человек не видит и не заполняет.
    // Боту отвечаем «принято», чтобы он не учился обходить.
    if (raw && typeof raw.website === "string" && raw.website.trim() !== "") {
      log.error("[uklad] заявка-ловушка отброшена");
      return send(res, 200, { ok: true }, cors);
    }

    const parsed = parseLead(raw);
    if (!parsed.ok) {
      log.error("[uklad] заявка не принята:", parsed.error);
      return send(res, 400, { ok: false }, cors);
    }
    // Слишком быстрая отправка (parseLead считает по `elapsed` из браузера):
    // отвечаем «принято», в базу и на почту не пускаем.
    if (parsed.bot) {
      log.error("[uklad] заявка отброшена: отправлена слишком быстро");
      return send(res, 200, { ok: true }, cors);
    }
    const { lead } = parsed;
    const t = now();
    const leadId = db.addLead(lead, t);

    try {
      await mail.sendLetter({
        subject: letterSubject(lead),
        text: letterText(lead),
        fields: lead.fields,
      });
      db.markMailed(leadId);
    } catch (error) {
      // Заявка уже в базе, но человек этого не знает — витрина покажет «не
      // вышло» и предложит письмо. Лучше дубль, чем потерянный клиент.
      log.error(`[uklad] письмо по заявке #${leadId} не ушло:`, error);
      return send(res, 502, { ok: false }, cors);
    }

    if (lead.kind === "demo") await sendDemo(lead, leadId, t);
    return send(res, 200, { ok: true }, cors);
  }

  /**
   * Демо-ссылка — дополнение к заявке, а не её условие: если письмо со ссылкой
   * не ушло, заявка у Кирилла уже есть, и он ответит руками.
   */
  async function sendDemo(lead, leadId, t) {
    const email = mail.replyTo(lead.fields);
    if (!email) return;
    const since = new Date(t.getTime() - DAY_MS).toISOString();
    if (db.demosSince(email, since) >= cfg.demoPerEmailPerDay) {
      log.error(`[uklad] демо по заявке #${leadId}: лимит писем на адрес`);
      return;
    }
    const token = newToken();
    db.addDemo({
      token,
      email,
      leadId,
      createdAt: t.toISOString(),
      expiresAt: new Date(t.getTime() + cfg.demoDays * DAY_MS).toISOString(),
    });
    const letter = demoLetter({
      lang: lead.lang,
      link: `${cfg.publicUrl}/d/${token}`,
      days: cfg.demoDays,
    });
    try {
      await mail.sendTo({ to: email, ...letter });
    } catch (error) {
      log.error(`[uklad] демо-письмо по заявке #${leadId} не ушло:`, error);
    }
  }

  /**
   * Обращение из кабинета. Кабинет живёт на том же домене, поэтому источник
   * проверяется тем же списком, что у заявок. Сессий пользователей на сервере
   * ещё нет: пока держимся на проверке источника, лимите частоты и пределе
   * размера. Когда появится вход, обращение привяжется к компании по сессии,
   * а не по тому, что пришло в теле.
   */
  /** Общий потолок обращений за сутки — поверх лимита по IP. */
  function reportsCapped() {
    const day = db.reportsLastDay(now());
    return day.count >= cfg.reportsPerDay || day.bytes >= cfg.reportsMbPerDay * 1024 * 1024;
  }

  async function handleReport(req, res) {
    const origin = originOf(req);
    const allowed = cfg.allowedOrigins.includes(origin) ? origin : "";
    const cors = allowed ? corsHeaders(allowed) : {};

    if (req.method === "OPTIONS") return send(res, allowed ? 204 : 403, undefined, cors);
    if (req.method !== "POST") return send(res, 405, { ok: false }, cors);
    if (!allowed) {
      log.error("[uklad] обращение с чужого источника:", origin || "(пусто)");
      return send(res, 403, { ok: false });
    }
    if (!limiter.take(clientIp(req, cfg.trustProxy))) {
      return send(res, 429, { ok: false }, { ...cors, "Retry-After": "60" });
    }
    if (reportsCapped()) {
      log.error("[uklad] суточный потолок обращений достигнут");
      return send(res, 429, { ok: false }, { ...cors, "Retry-After": "3600" });
    }
    const body = await readBody(req, MAX_REPORT_BYTES);
    if (!body.ok) return send(res, 413, { ok: false }, { ...cors, Connection: "close" });

    let raw;
    try {
      raw = JSON.parse(body.text);
    } catch {
      return send(res, 400, { ok: false }, cors);
    }
    // Та же ловушка, что у заявок: скрытое поле и слишком быстрая отправка.
    // Боту отвечаем «принято» с выдуманным номером, чтобы он не учился обходить.
    if (isObj(raw) && (filled(raw.website) || tooFast(raw.elapsedMs))) {
      log.error("[uklad] обращение-ловушка отброшено");
      return send(res, 200, { ok: true, id: 0 }, cors);
    }
    const parsed = parseReport(raw);
    if (!parsed.ok) {
      log.error("[uklad] обращение не принято:", parsed.error);
      return send(res, 400, { ok: false }, cors);
    }
    // В базу ложится тело после второй чистки — целиком, а не только
    // сообщение: обезличиванию в браузере сервер не верит.
    const rest = { ...raw };
    delete rest.website;
    delete rest.elapsedMs;
    const payload = JSON.stringify({ ...scrubDeep(rest), message: parsed.report.message });
    const id = db.addReport(parsed.report, payload, now());
    // Копия на почту — уведомление, а не второе хранилище: суть и ссылка в
    // админку. Копия данных склада остаётся только в базе и стирается там
    // сама через 90 дней; из почтового ящика её пришлось бы удалять руками.
    // Сбой письма человеку не показываем — обращение уже в базе.
    mail
      .sendLetter(reportLetter(id, parsed.report, cfg.adminOrigin))
      .catch((error) => log.error(`[uklad] письмо по обращению #${id} не ушло:`, error));
    return send(res, 200, { ok: true, id }, cors);
  }

  /**
   * Ошибка у пользователя — сама, без кнопки (`clientErrors.js`). Источник и
   * лимит те же, что у обращений; ответ без подробностей — кабинету он не
   * нужен, а боту ни к чему знать, что принято.
   */
  async function handleClientError(req, res) {
    const origin = originOf(req);
    const allowed = cfg.allowedOrigins.includes(origin) ? origin : "";
    const cors = allowed ? corsHeaders(allowed) : {};
    if (req.method === "OPTIONS") return send(res, allowed ? 204 : 403, undefined, cors);
    if (req.method !== "POST") return send(res, 405, { ok: false }, cors);
    if (!allowed) return send(res, 403, { ok: false });
    if (!clientErrors) return send(res, 503, { ok: false }, cors);
    if (!errorLimiter.take(clientIp(req, cfg.trustProxy)))
      return send(res, 429, { ok: false }, cors);
    const body = await readBody(req, MAX_ERROR_BYTES);
    if (!body.ok) return send(res, 413, { ok: false }, { ...cors, Connection: "close" });
    let parsed;
    try {
      parsed = parseClientError(JSON.parse(body.text));
    } catch {
      return send(res, 400, { ok: false }, cors);
    }
    if (!parsed.ok) return send(res, 400, { ok: false }, cors);
    clientErrors.accept(parsed.error, now());
    return send(res, 200, { ok: true }, cors);
  }

  // Пропуск в демо — кука с тем же токеном, что в письме. Кабинет в сборке
  // с сервером без входа закрыт целиком (`App.tsx`), и открывает его только
  // ответ `GET /api/demo/pass`: ссылка на экран сама по себе демо не даёт.
  // Локально по http браузер не сохранит куку с `Secure` и `__Host-`.
  const demoLocal = !cfg.publicUrl.startsWith("https://");
  const DEMO_COOKIE = demoLocal ? "uklad_demo" : "__Host-uklad_demo";
  const demoAttrs = `Path=/; HttpOnly;${demoLocal ? "" : " Secure;"} SameSite=Lax`;

  /** Живая демо-ссылка по токену: есть в базе и срок не вышел. */
  function liveDemo(token, t) {
    const row = isToken(token) ? db.findDemo(token) : undefined;
    return row && !row.revoked_at && row.expires_at >= t.toISOString() ? row : undefined;
  }

  // Номер браузера для подсчёта «сколько человек открыли»: случайный, живёт
  // в своей куке год. Не связан ни с почтой, ни с IP.
  const VISITOR_COOKIE = demoLocal ? "uklad_dv" : "__Host-uklad_dv";
  const visitorOf = (req) => {
    const v = cookieValue(req, VISITOR_COOKIE);
    return /^[A-Za-z0-9_-]{16}$/.test(v) ? v : "";
  };
  const eventLimiter = createRateLimit({ capacity: 30, refillPerMinute: 30 });
  const EVENT_KINDS = new Set(["start", "view", "click", "beat", "leave"]);
  const EVENTS_PER_LINK = 20_000;

  /**
   * События демо от кабинета: какие экраны, куда нажал, сколько пробыл.
   * Принимаем только от браузера с живым пропуском; текст — короткая
   * подпись кнопки или экрана, введённых значений кабинет не шлёт.
   */
  async function handleDemoEvents(req, res) {
    const t = now();
    const row = liveDemo(cookieValue(req, DEMO_COOKIE), t);
    const visitor = visitorOf(req);
    if (!row || !visitor) return send(res, 200, { ok: false });
    if (!eventLimiter.take(row.token)) return send(res, 429, { ok: false });
    const body = await readBody(req, 16 * 1024);
    let list = [];
    try {
      list = body.ok ? JSON.parse(body.text).events : [];
    } catch {
      list = [];
    }
    if (!Array.isArray(list)) return send(res, 400, { ok: false });
    let room = EVENTS_PER_LINK - db.countDemoEvents(row.token);
    const device = deviceOf(req.headers["user-agent"]);
    for (const e of list.slice(0, 50)) {
      if (room <= 0) break;
      if (!e || !EVENT_KINDS.has(e.k)) continue;
      const what = String(e.v ?? "")
        .replace(/\s+/g, " ")
        .replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, "")
        .slice(0, 80);
      db.addDemoEvent({ token: row.token, at: t.toISOString(), visitor, kind: e.k, what, device });
      room -= 1;
    }
    return send(res, 200, { ok: true });
  }

  function handleDemo(req, res, token) {
    const t = now();
    const row = liveDemo(token, t);
    if (!row) {
      return send(res, 302, undefined, {
        Location: "/?demo=expired#demo",
        "Set-Cookie": `${DEMO_COOKIE}=; ${demoAttrs}; Max-Age=0`,
      });
    }
    db.openDemo(token, t);
    const left = Math.max(1, Math.floor((Date.parse(row.expires_at) - t.getTime()) / 1000));
    const visitor = visitorOf(req) || newToken().slice(0, 16);
    db.addDemoEvent({
      token,
      at: t.toISOString(),
      visitor,
      kind: "open",
      what: "",
      device: deviceOf(req.headers["user-agent"]),
    });
    return send(res, 302, undefined, {
      Location: "/app/",
      "Set-Cookie": [
        `${DEMO_COOKIE}=${token}; ${demoAttrs}; Max-Age=${left}`,
        `${VISITOR_COOKIE}=${visitor}; ${demoAttrs}; Max-Age=31536000`,
      ],
    });
  }

  /** Есть ли у браузера живой пропуск в демо. Сам токен наружу не отдаём. */
  function handleDemoPass(req, res) {
    const row = liveDemo(cookieValue(req, DEMO_COOKIE), now());
    if (!row) return send(res, 200, { ok: false });
    return send(res, 200, { ok: true, until: row.expires_at });
  }

  return async function handler(req, res) {
    try {
      const url = new URL(req.url ?? "/", "http://local");
      if (url.pathname === "/api/health" && req.method === "GET") {
        // Флаг читает сторож (`deploy/watchdog.sh`) и пишет в Telegram.
        return send(res, 200, { ok: true, reportsCapped: reportsCapped() });
      }
      if (url.pathname === "/api/leads") return await handleLead(req, res);
      if (url.pathname === "/api/support/reports") return await handleReport(req, res);
      if (url.pathname === "/api/support/errors") return await handleClientError(req, res);
      const demo = /^\/d\/([^/]+)\/?$/.exec(url.pathname);
      if (demo && req.method === "GET") return handleDemo(req, res, demo[1]);
      if (url.pathname === "/api/demo/events" && req.method === "POST") {
        return await handleDemoEvents(req, res);
      }
      if (url.pathname === "/api/demo/pass" && req.method === "GET") {
        return handleDemoPass(req, res);
      }
      if (cabinet && (await cabinet.handle(req, res, url))) return;
      // Кабинет без базы не работает: честный 503, а не «нет такого адреса».
      if (
        !cabinet &&
        /^\/api\/(auth|staff|team|chat|telegram|cabinet|company)\//.test(url.pathname)
      ) {
        return send(res, 503, { ok: false });
      }
      return send(res, 404, { ok: false });
    } catch (error) {
      // Отказ, решённый в сессии (продавцу закрыт маршрут, `auth.js`), — не сбой.
      if (error?.httpStatus === 403) {
        if (!res.headersSent) send(res, 403, { ok: false });
        return;
      }
      log.error("[uklad] сбой обработчика:", error);
      if (!res.headersSent) send(res, 500, { ok: false });
    }
  };
}

function main() {
  const cfg = readEnv(process.env);
  // Почта читает свои переменные при первом письме — проверим их на старте,
  // чтобы сервер не встал молча без SMTP.
  for (const name of ["SMTP_USER", "SMTP_PASSWORD", "MAIL_TO"]) {
    if (!process.env[name]) throw new Error(`не задана переменная окружения ${name}`);
  }
  const db = openDb(path.resolve(cfg.dbFile));
  const mail = require("../../leads/mail");
  // Кабинет — Postgres. Подключение под ролью приложения (uklad_app): без
  // BYPASSRLS, без DELETE (server/db/README.md).
  let cabinet = null;
  let pool = null;
  let notifierPool = null;
  if (process.env.DATABASE_URL) {
    const pg = require("pg");
    const { createAuth } = require("./cabinet/auth");
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
    // Обрыв простаивающего соединения не должен ронять процесс.
    pool.on("error", (e) => console.error("[uklad] база:", e.message));
    const { registeredAccount, verifiedAccount } = require("./admin/registered");
    const auth = createAuth({
      pool,
      cfg,
      send,
      readBody,
      log: console,
      mail,
      onRegister: (r) => registeredAccount(db.raw, r, new Date()),
      onVerified: (r) => verifiedAccount(db.raw, r, new Date()),
    });
    auth.purge();
    setInterval(auth.purge, DAY_MS).unref();
    // Чат: без CENTRIFUGO_* работает, только кабинет сам перечитывает ленту.
    const { createChat } = require("./cabinet/chat");
    const { createRealtime } = require("./cabinet/realtime");
    const realtime = createRealtime({
      apiUrl: process.env.CENTRIFUGO_API_URL,
      apiKey: process.env.CENTRIFUGO_API_KEY,
      tokenSecret: process.env.CENTRIFUGO_TOKEN_SECRET,
      log: console,
    });
    const chat = createChat({ auth, realtime, send, log: console });
    // Телеграм-бот и письма о непрочитанном. Без TELEGRAM_* бот молчит,
    // письма работают на той же почте, что и заявки.
    const { createTelegram, createTelegramApi } = require("./cabinet/telegram");
    const { createNotifier } = require("./cabinet/notify");
    const tgApi = createTelegramApi({ token: process.env.TELEGRAM_BOT_TOKEN, log: console });
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    // Рассылка и вебхук бота — своим подключением под ролью uklad_notifier:
    // у роли приложения их функций нет (init.sql, 007).
    if (process.env.NOTIFIER_DATABASE_URL) {
      notifierPool = new pg.Pool({ connectionString: process.env.NOTIFIER_DATABASE_URL, max: 2 });
      notifierPool.on("error", (e) => console.error("[uklad] база рассылки:", e.message));
    } else {
      console.log("[uklad] рассылка выключена: не задан NOTIFIER_DATABASE_URL");
    }
    const telegram = createTelegram({
      notifierPool,
      auth,
      api: tgApi,
      botName: process.env.TELEGRAM_BOT_NAME,
      webhookSecret,
      send,
      readBody,
      log: console,
    });
    if (notifierPool) {
      if (tgApi.enabled && webhookSecret) {
        tgApi.setWebhook(`${cfg.publicUrl}/api/telegram/webhook`, webhookSecret);
      }
      createNotifier({
        pool: notifierPool,
        telegram: tgApi,
        mail,
        appUrl: `${cfg.publicUrl}/app/`,
        log: console,
      }).start();
    }
    const { createAccount } = require("./cabinet/account");
    const account = createAccount({ pool, auth, send, cfg, log: console });
    account.purge();
    // Раз в час, а не в сутки: закрытая компания ждёт стирания час, и обещанные
    // 30 дней не должны превращаться в 31.
    setInterval(account.purge, DAY_MS / 24).unref();
    const { createSnapshot } = require("./cabinet/snapshot");
    // Лимиты тарифа и неоплата (planLimits): склады, сотрудники, продавцы.
    const { createPlanLimits } = require("./cabinet/planLimits");
    const limits = db.raw ? createPlanLimits({ db: db.raw, auth, send }) : null;
    const snapshot = createSnapshot({ auth, send, log: console, limits });
    // Журнал действий склада (миграция 039): операции столов и правки кабинета.
    const { createJournal } = require("./cabinet/journal");
    const journal = createJournal({ auth, send, log: console });
    // Путь товара: посылки по коду и лента посылки от приёмки до рейса.
    const { createGoodsPath } = require("./cabinet/goodsPath");
    const goodsPath = createGoodsPath({ auth, send, log: console });
    // Ответ продавца на акт расхождений приёмки (миграция 047).
    const { createReceivingAnswers } = require("./cabinet/receivingAnswers");
    const receivingAnswers = createReceivingAnswers({ auth, send, log: console });
    // Заявка продавца на отгрузку — операцией, склад и товар решает сервер.
    const { createSellerRequests } = require("./cabinet/sellerRequests");
    const sellerRequests = createSellerRequests({ auth, send, log: console });
    const { createSellerJournal } = require("./cabinet/sellerJournal");
    const sellerJournal = createSellerJournal({ auth, send, log: console });
    // Счёт и акт продавцу (миграция 080): выставляет руководитель, продавец видит свои.
    const { createSellerInvoices } = require("./cabinet/sellerInvoices");
    const sellerInvoices = createSellerInvoices({ auth, send, log: console });
    const { createTeam } = require("./cabinet/team");
    const team = createTeam({ auth, cfg, send, log: console, limits });
    const { createDeskBadges } = require("./cabinet/deskBadges");
    const deskBadges = createDeskBadges({ auth, send, log: console, limits });
    // Стол первым: со своей кукой он отвечает за вход и снимок сам, а в
    // остальной кабинет его не пускает.
    const { createDesks } = require("./cabinet/desks");
    // Ключ шифрования подключений площадок: стол просит ярлык, сервер
    // расшифровывает ключ (`deskLabel.js`); его же берёт подкачка ниже.
    const { readSecretKey } = require("./cabinet/secretBox");
    const secretKey = readSecretKey(process.env.CONNECTOR_SECRET_KEY);
    const desks = createDesks({ auth, cfg, send, log: console, secretKey });
    // Реквизиты по ИНН: без DADATA_API_KEY маршрут отвечает 503, профиль
    // сохраняет ИНН и пишет, что справочник не подключён.
    const { createOrgName } = require("./cabinet/orgName");
    const orgName = createOrgName({ auth, send });
    // Тариф компании: назначает админка, кабинет только видит и просит другой.
    const { createPlan } = require("./cabinet/plan");
    const plan = createPlan({ auth, db: db.raw, send, mail, log: console });
    const { createCompanyLookup } = require("./cabinet/company");
    const company = createCompanyLookup({
      auth,
      send,
      log: console,
      token: process.env.DADATA_API_KEY,
    });
    // Площадки (WB, Ozon, Маркет): без CONNECTOR_SECRET_KEY сохранить ключ и
    // сходить к площадке нельзя — маршрут отвечает 503.
    const { createConnectors } = require("./cabinet/connectors");
    // Заказы площадок сервер подкачивает сам, раз в полторы минуты на
    // подключение, без открытого кабинета (миграция 050).
    const { createOrderPull } = require("./cabinet/orderPull");
    const pull = createOrderPull({
      auth,
      log: console,
      secretKey,
      unpaid: (orgId) => !!limits?.paymentFor(orgId).readOnly,
    });
    pull?.start();
    const connectors = createConnectors({ auth, send, log: console, secretKey, pull });
    cabinet = {
      handle: async (req, res, url) =>
        // Неоплата: правка кабинета закрыта, столы работают (planLimits).
        (await limits?.handle(req, res, url)) ||
        (await desks.handle(req, res, url)) ||
        (await auth.handle(req, res, url)) ||
        (await team.handle(req, res, url)) ||
        (await account.handle(req, res, url)) ||
        (await snapshot.handle(req, res, url)) ||
        (await journal.handle(req, res, url)) ||
        (await goodsPath.handle(req, res, url)) ||
        (await receivingAnswers.handle(req, res, url)) ||
        (await sellerRequests.handle(req, res, url)) ||
        (await sellerJournal.handle(req, res, url)) ||
        (await sellerInvoices.handle(req, res, url)) ||
        (await deskBadges.handle(req, res, url)) ||
        (await company.handle(req, res, url)) ||
        (await orgName.handle(req, res, url)) ||
        (await plan.handle(req, res, url)) ||
        (await connectors.handle(req, res, url)) ||
        (await chat.handle(req, res, url)) ||
        (await telegram.handle(req, res, url)),
    };
  } else {
    console.log("[uklad] кабинет выключен: не задан DATABASE_URL");
  }
  const errorRows = errorStore(db.raw);
  const clientErrors = createClientErrors({
    store: errorRows,
    mail,
    adminOrigin: cfg.adminOrigin,
  });
  const server = http.createServer(createApp({ cfg, db, mail, cabinet, clientErrors }));
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  const purge = () => {
    const gone = db.purge(new Date(), cfg.retentionDays, cfg.reportRetentionDays);
    gone.errors = errorRows.purge(new Date(), cfg.reportRetentionDays);
    if (gone.leads || gone.demos || gone.reports || gone.errors)
      console.log("[uklad] чистка:", gone);
  };
  purge();
  setInterval(purge, DAY_MS).unref();
  // Сводка ошибок пользователей: проверяем раз в час, письмо — раз в сутки
  // и только если ошибки были.
  const digest = () =>
    clientErrors.digestDue(new Date()).catch((e) => console.error("[uklad] сводка:", e.message));
  digest();
  setInterval(digest, 3_600_000).unref();

  server.listen(cfg.port, () => console.log(`[uklad] сервер слушает порт ${cfg.port}`));

  // Админка на отдельном порту: наружу он открыт только на 127.0.0.1
  // сервера, вход — SSH-туннелем (deploy/admin-tunnel.sh).
  let admin;
  if (cfg.adminOrigin) {
    const { createAdminApp } = require("./admin/app");
    const { adminStore } = require("./admin/store");
    const { createInvoices, readPayee } = require("./admin/invoices");
    adminStore(db.raw); // таблица счетов ссылается на аккаунты админки
    const payee = readPayee(process.env);
    if (!payee) console.log("[uklad] счета не выставляются: не заданы реквизиты PAYEE_*");
    const invoices = createInvoices({ db: db.raw, payee, send: mail.sendTo });
    const leavingOrgs = async (orgs) =>
      (await pool.query(`SELECT auth.leaving_orgs($1::uuid[]) AS id`, [orgs])).rows.map(
        (r) => r.id,
      );
    // Раз в час: кому до конца срока 7 дней, выставить счёт и отправить письмом.
    // База кабинета не ответила — обход пропускаем: лучше счёт через час, чем
    // счёт удалённой компании.
    const billRound = () =>
      (pool ? invoices.markLeaving(leavingOrgs) : Promise.resolve())
        .then(() => invoices.issueDue(new Date().toISOString()))
        .then((made) => made.length && console.log(`[uklad] выставлено счетов: ${made.length}`))
        .catch((e) => console.error("[uklad] обход счетов:", e.message));
    billRound();
    setInterval(billRound, 3_600_000).unref();
    admin = http.createServer(createAdminApp({ cfg, db: db.raw, invoices }));
    admin.requestTimeout = 15_000;
    admin.headersTimeout = 10_000;
    admin.listen(cfg.adminPort, () => console.log(`[uklad] админка слушает порт ${cfg.adminPort}`));
  } else {
    console.log(
      "[uklad] админка выключена: не задан ADMIN_ORIGIN (https://… или http://localhost для туннеля)",
    );
  }

  const stop = () => {
    admin?.close();
    server.close(() => (db.close(), pool?.end(), notifierPool?.end(), process.exit(0)));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (require.main === module) main();

module.exports = { createApp, readEnv, send, readBody };
