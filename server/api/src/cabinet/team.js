/**
 * Команда компании: приглашение, роли, отключение (миграция 023).
 *
 * Правила «кому что можно» живут в базе (`auth.invite_member`,
 * `auth.change_role` …): роль можно дать, только если все её права есть у
 * самого делающего; выше себя и себя самого не тронуть. Здесь — только
 * вход (право `staff.manage`, вход по паролю), разбор тела и перевод
 * отказов базы в коды ответа.
 *
 * Маршруты руководителя (`staff.manage`, вход по паролю):
 *   GET  /api/team              — { members, roles, permissions, me }
 *   POST /api/team/invite       — { email, roleId, name?, warehouseRef, staffRef? } → письмо
 *                                 или { email, name?, warehouseRef, partnerRef } — продавец
 *                                 (миграция 039): роль «Продавец», видит только свой товар
 *   POST /api/team/place        — { memberId, warehouseRef, staffRef? } — склад и карточка
 *   POST /api/team/invite/revoke — { memberId }
 *   POST /api/team/role         — { memberId, roleId }
 *   POST /api/team/disable      — { memberId, disabled }
 *   POST /api/team/roles/save   — { roleId?, name, permissions }
 *   POST /api/team/roles/delete — { roleId }
 *
 * Без сессии (человека ещё нет в системе; токен из письма):
 *   POST /api/auth/invite/info   — { token } → компания, роль, почта, есть ли вход
 *   POST /api/auth/invite/accept — { token, password, consent?, name? } → вход
 */
/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
const { isEmail } = require("../validate");
const { randomBytes, createHash } = require("node:crypto");
const { hashPassword, checkPassword, isAcceptable } = require("./password");
const { createRateLimit, clientIp } = require("../rateLimit");
const { inviteLetter } = require("./letters");
const { FAIL_WINDOW_MS, FAIL_PAIR, FAIL_EMAIL } = require("./auth");
const { findPlace } = require("./viewerPlace");
const { PlanLimitError } = require("./planLimits");
const { withWarehouses } = require("./warehouses");
const { logAction, staffPlace } = require("./audit");
const { noteConsent } = require("./consent");
const { managerWarehouse, memberHere, ownScope } = require("./managerScope");

const INVITE_TTL_MS = 7 * 86_400_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const sha256 = (s) => createHash("sha256").update(s).digest();

/** Отказ базы `team:*` → код ответа. Остальное — настоящий сбой. */
const TEAM_STATUS = {
  not_found: 404,
  role_warehouse: 409,
  role_name: 422,
  role_not_allowed: 403,
  self: 403,
  default_role: 403,
  // Роль владельца из кабинета не дать (057): передача владения — через поддержку.
  owner_role: 403,
  already_member: 409,
  role_in_use: 409,
  too_many_invites: 429,
  bad_name: 400,
  no_warehouse: 400,
  card_taken: 409,
  plan_unpaid: 402,
};
function teamError(err) {
  const m = /^team:(\w+)/.exec(err?.message ?? "");
  return m && TEAM_STATUS[m[1]] ? { status: TEAM_STATUS[m[1]], error: m[1] } : null;
}

/**
 * `inviteRate` — частота приглашений на компанию; сквозной тест ролей
 * (`roleMatrix.pg.test.mjs`) зовёт людей десятками и поднимает её.
 */
function createTeam({
  auth,
  cfg,
  send,
  log,
  limits = null,
  inviteRate = { capacity: 10, refillPerMinute: 5 },
}) {
  const { withSession, readJson, tx } = auth;
  const mayUse = (ctx) => Boolean(ctx.accountId) && ctx.can("staff.manage");
  const inviteLimiter = createRateLimit(inviteRate);
  const acceptLimiter = createRateLimit({ capacity: 20, refillPerMinute: 10 });

  /** Выполнить действие руководителя; отказы базы — в ответ, а не в 500. */
  async function guarded(req, res, act, ok = () => ({})) {
    const b = req.method === "POST" ? await readJson(req, res) : {};
    if (!b) return;
    const out = await overLimit(
      withSession(req, async (c, ctx) => {
        if (!mayUse(ctx)) return { status: 403, error: "forbidden" };
        // Руководитель склада — только люди своего склада (Кирилл 22.11).
        const ref = await managerWarehouse(c, ctx);
        if (ref === false) return { status: 403, error: "no_warehouse" };
        try {
          return { value: await act(c, ctx, b, ref) };
        } catch (err) {
          if (err instanceof PlanLimitError) throw err;
          const known = teamError(err);
          if (known) return known;
          throw err;
        }
      }),
    );
    if (!out) return send(res, 401, { ok: false });
    if (out.status) return send(res, out.status, { ok: false, error: out.error, ...out.extra });
    return send(res, 200, { ok: true, ...ok(out.value) });
  }

  const uuid = (v) => (UUID_RE.test(String(v ?? "")) ? String(v) : null);
  const bad = (res) => send(res, 400, { ok: false, error: "bad_request" });

  /**
   * Склад, чьё это действие, для журнала (`audit.js`): человека или роли. Нет склада — действие компании (видит только владелец).
   */
  async function whereIs(c, kind, id) {
    const sql = {
      member: `SELECT warehouse_ref AS ref FROM uklad.members
               WHERE org_id = uklad.current_org() AND id = $1`,
      role: `SELECT warehouse_ref AS ref FROM uklad.roles
             WHERE org_id = uklad.current_org() AND id = $1`,
    }[kind];
    return (await c.query(sql, [id])).rows[0]?.ref ?? null;
  }
  const note = (c, action, warehouse, target, details) =>
    logAction(c, log, { action, warehouse, target, details });

  async function list(req, res) {
    return guarded(
      req,
      res,
      async (c, ctx, _b, ref) => {
        let members = (await c.query(`SELECT * FROM auth.team_list()`)).rows;
        const roles = (
          await c.query(
            `SELECT id, name, permissions, is_default, warehouse_ref FROM uklad.roles
             WHERE org_id = uklad.current_org() AND deleted_at IS NULL
               AND ($1::text IS NULL OR warehouse_ref IS NULL OR warehouse_ref = $1)
             ORDER BY created_at`,
            [ref ?? null],
          )
        ).rows;
        const permissions = (
          await c.query(`SELECT code, title FROM uklad.permissions ORDER BY code`)
        ).rows;
        let deskRoles = (
          await c.query(
            `SELECT staff_ref, role_id FROM uklad.desk_staff_roles
             WHERE org_id = uklad.current_org() AND role_id IS NOT NULL`,
          )
        ).rows;
        if (ref) {
          // Руководитель видит людей своего склада и владельца, а не всю компанию.
          const owner = new Set(
            roles.filter((r) => r.permissions.includes("org.manage")).map((r) => r.id),
          );
          members = members.filter((m) => m.warehouse_ref === ref || owner.has(m.role_id));
          const scope = await ownScope(c, ref);
          deskRoles = deskRoles.filter((d) => scope.staff.has(d.staff_ref));
        }
        return { members, roles, permissions, deskRoles, me: ctx.memberId };
      },
      (v) => ({
        me: v.me,
        permissions: v.permissions,
        roles: v.roles.map((r) => ({
          id: r.id,
          name: r.name,
          permissions: r.permissions,
          builtIn: r.is_default,
          // Склад роли; `null` — роль компании (владелец, продавец).
          warehouseRef: r.warehouse_ref,
        })),
        members: v.members.map((m) => ({
          id: m.member_id,
          name: m.name,
          email: m.email,
          roleId: m.role_id,
          roleName: m.role_name,
          status: m.status,
          hasLogin: m.has_login,
          hasBadge: m.has_badge,
          lastSeenAt: m.last_seen_at,
          inviteExpiresAt: m.invite_expires_at,
          warehouseRef: m.warehouse_ref,
          staffRef: m.staff_ref,
          partnerRef: m.partner_ref,
        })),
        // Роли сотрудников стола (вход по бейджу): `staffRef → roleId`.
        deskRoles: Object.fromEntries(v.deskRoles.map((d) => [d.staff_ref, d.role_id])),
      }),
    );
  }

  /** Отказ лимита тарифа — 409 `plan_limit` с самим лимитом; транзакция уже откачена. */
  async function overLimit(pending) {
    try {
      return await pending;
    } catch (err) {
      if (!(err instanceof PlanLimitError)) throw err;
      return { status: 409, error: "plan_limit", extra: { limit: err.key, max: err.limit } };
    }
  }

  async function invite(req, res) {
    const b = await readJson(req, res);
    if (!b) return;
    const email = String(b.email ?? "")
      .trim()
      .toLowerCase();
    const place = placeOf(b);
    const partnerRef = refOrNull(b.partnerRef);
    // Продавец: склад и партнёр обязательны, карточки сотрудника у него нет,
    // роль выбирает сервер.
    const seller = Boolean(partnerRef);
    const badSeller = seller && place?.staffRef;
    let roleId = seller ? null : uuid(b.roleId);
    // Склад обязателен всем (Кирилл 24.11): человек без склада при втором
    // складе не мог работать вовсе, а в «Доступе» висел «Не закреплены».
    // Роль владельца из кабинета не выдаётся, так что без склада звать некого.
    if (
      !isEmail(email) ||
      (!seller && !roleId) ||
      !place?.warehouseRef ||
      partnerRef === false ||
      badSeller
    ) {
      return bad(res);
    }
    const token = randomBytes(32).toString("base64url");
    const out = await overLimit(
      withSession(req, async (c, ctx) => {
        if (!mayUse(ctx)) return { status: 403, error: "forbidden" };
        if (!inviteLimiter.take(ctx.orgId)) return { status: 429, error: "too_often" };
        // Руководитель зовёт только на свой склад.
        const ref = await managerWarehouse(c, ctx);
        if (ref === false) return { status: 403, error: "no_warehouse" };
        if (ref && place.warehouseRef !== ref) return { status: 404, error: "not_found" };
        // Лимит тарифа из админки: сотрудники или кабинеты продавцов (planLimits).
        const room = limits ? await limits.guard(c, ctx.orgId, seller ? "sellers" : "staff") : null;
        try {
          await assertPlace(c, place, partnerRef || null);
          if (seller) roleId = await sellerRole(c);
          const { rows: made } = await c.query(
            `SELECT auth.invite_member($1, $2, $3, $4, $5::interval, $6, $7) AS id`,
            [
              email,
              roleId,
              String(b.name ?? "").slice(0, 200),
              sha256(token),
              `${INVITE_TTL_MS / 1000} seconds`,
              place.warehouseRef,
              place.staffRef,
            ],
          );
          // Ждущее приглашение на ту же почту переиспользуется: продавец,
          // позванный сотрудником, перестаёт быть продавцом, и наоборот.
          await c.query(`SELECT auth.set_member_partner($1, $2)`, [made[0].id, partnerRef || null]);
          await room?.check();
          await note(c, "member.invite", place.warehouseRef, made[0].id, {
            role: roleId,
            ...(place.staffRef ? { staff: place.staffRef } : {}),
            ...(partnerRef ? { partner: partnerRef } : {}),
          });
        } catch (err) {
          if (err instanceof PlanLimitError) throw err;
          const known = teamError(err);
          if (known) return known;
          throw err;
        }
        const { rows } = await c.query(
          `SELECT (SELECT name FROM uklad.orgs WHERE id = uklad.current_org()) AS company,
                (SELECT name FROM uklad.roles WHERE id = $1) AS role`,
          [roleId],
        );
        return { company: rows[0].company, role: rows[0].role };
      }),
    );
    if (!out) return send(res, 401, { ok: false });
    if (out.status) return send(res, out.status, { ok: false, error: out.error, ...out.extra });
    // Ссылка с `#`: фрагмент не уходит на сервер и в его журналы.
    const link = `${cfg.publicUrl}/app/#invite=${token}`;
    auth.deliver(email, inviteLetter({ company: out.company, role: out.role, link }));
    return send(res, 200, { ok: true });
  }

  // Склад и карточка — из кабинета компании (id склада и сотрудника в
  // снимке). Сервер сверяет их со снимком: несуществующий склад или чужая
  // карточка — отказ, а не «запишем, разберёмся при входе».
  const REF_RE = /^[A-Za-z0-9_-]{1,100}$/;
  const refOrNull = (v) =>
    v == null || v === "" ? null : REF_RE.test(String(v)) ? String(v) : false;
  function placeOf(b) {
    const warehouseRef = refOrNull(b.warehouseRef);
    const staffRef = refOrNull(b.staffRef);
    if (warehouseRef === false || staffRef === false) return null;
    if (staffRef && !warehouseRef) return null;
    return { warehouseRef, staffRef };
  }
  async function assertPlace(c, place, partnerRef = null) {
    if (!place.warehouseRef) return;
    const { rows } = await c.query(
      `SELECT data FROM uklad.cabinet_snapshots WHERE org_id = uklad.current_org()`,
    );
    const doc = rows[0] ? await withWarehouses(c, rows[0].data) : null;
    const found = findPlace(doc, place.warehouseRef, place.staffRef);
    if (!found) throw new Error("team:not_found");
    // Продавец — из списка продавцов этого склада, а не любой строкой.
    const partners = Array.isArray(found.warehouse.partners) ? found.warehouse.partners : [];
    if (partnerRef && !partners.some((p) => p && p.id === partnerRef)) {
      throw new Error("team:not_found");
    }
  }

  /** Роль «Продавец» компании (миграция 039): по умолчанию и без прав. */
  async function sellerRole(c) {
    const { rows } = await c.query(
      `SELECT id FROM uklad.roles
       WHERE org_id = uklad.current_org() AND deleted_at IS NULL AND is_default
         AND name = 'Продавец' AND cardinality(permissions) = 0
       ORDER BY created_at LIMIT 1`,
    );
    if (!rows[0]) throw new Error("team:not_found");
    return rows[0].id;
  }

  // Перевод на другую карточку может добавить человека в лимите: старая
  // карточка с живым бейджем остаётся посчитанной (ревью безопасности #201).
  const setPlace = (req, res) =>
    guarded(req, res, async (c, ctx, b, ref) => {
      const m = uuid(b.memberId);
      const place = placeOf(b);
      if (!m || !place?.warehouseRef) throw new Error("team:not_found");
      // Руководитель склада: своего человека и только на свой склад.
      if (ref && (place.warehouseRef !== ref || !(await memberHere(c, m, ref)))) {
        throw new Error("team:not_found");
      }
      await assertPlace(c, place);
      const from = await whereIs(c, "member", m);
      const room = limits ? await limits.guard(c, ctx.orgId, "staff") : null;
      await c.query(`SELECT auth.set_member_place($1, $2, $3)`, [
        m,
        place.warehouseRef,
        place.staffRef,
      ]);
      await room?.check();
      // Перевод виден обоим складам: новому — кто пришёл, прежнему — кто ушёл.
      await note(c, "member.place", place.warehouseRef, m, {
        ...(place.staffRef ? { staff: place.staffRef } : {}),
        ...(from ? { from } : {}),
      });
      if (from && from !== place.warehouseRef) {
        await note(c, "member.place", from, m, { to: place.warehouseRef });
      }
    });

  const revokeInvite = (req, res) =>
    guarded(req, res, async (c, _ctx, b, ref) => {
      const id = uuid(b.memberId);
      if (!id || (ref && !(await memberHere(c, id, ref)))) throw new Error("team:not_found");
      const where = await whereIs(c, "member", id);
      await c.query(`SELECT auth.revoke_invite($1)`, [id]);
      await note(c, "member.uninvite", where, id, {});
    });

  const changeRole = (req, res) =>
    guarded(req, res, async (c, _ctx, b, ref) => {
      const [m, r] = [uuid(b.memberId), uuid(b.roleId)];
      if (!m || !r || (ref && !(await memberHere(c, m, ref)))) throw new Error("team:not_found");
      await c.query(`SELECT auth.change_role($1, $2)`, [m, r]);
      await note(c, "member.role", await whereIs(c, "member", m), m, { role: r });
    });

  // Выключить можно всегда — это гасит доступ, в том числе в неоплате.
  // Включить — это вернуть человека: лимит тарифа и неоплата как у приглашения.
  const disable = (req, res) =>
    guarded(req, res, async (c, ctx, b, ref) => {
      const m = uuid(b.memberId);
      if (!m || (ref && !(await memberHere(c, m, ref)))) throw new Error("team:not_found");
      const off = b.disabled !== false;
      let room = null;
      if (!off && limits) {
        if (limits.paymentFor(ctx.orgId).readOnly) throw new Error("team:plan_unpaid");
        const { rows } = await c.query(
          `SELECT partner_ref FROM uklad.members WHERE id = $1 AND org_id = uklad.current_org()`,
          [m],
        );
        room = await limits.guard(c, ctx.orgId, rows[0]?.partner_ref ? "sellers" : "staff");
      }
      await c.query(`SELECT auth.set_member_disabled($1, $2)`, [m, off]);
      await room?.check();
      await note(c, off ? "member.disable" : "member.enable", await whereIs(c, "member", m), m, {});
    });

  const saveRole = (req, res) =>
    guarded(
      req,
      res,
      async (c, _ctx, b, ref) => {
        const perms = Array.isArray(b.permissions) ? b.permissions : null;
        if (!perms || perms.some((p) => typeof p !== "string" || p.length > 64)) {
          throw new Error("team:bad_name");
        }
        const roleId = b.roleId == null ? null : uuid(b.roleId);
        if (b.roleId != null && !roleId) throw new Error("team:not_found");
        // Роли у каждого склада свои (058): руководитель — только своего.
        let warehouse = ref ?? refOrNull(b.warehouseRef);
        if (!roleId && !warehouse) {
          // Владелец не назвал склад, а склад один — роль этого склада.
          const one = await c.query(`SELECT uklad.only_warehouse(uklad.current_org()) AS ref`);
          warehouse = one.rows[0].ref;
        }
        if (roleId && ref && !(await roleHere(c, roleId, ref))) throw new Error("team:not_found");
        if (!roleId && !warehouse) throw new Error("team:no_warehouse");
        // «Делать» без «смотреть» не бывает (033): чтение к каждому «делать»
        // добавляет база, а не экран — старый браузер не сохранит роль криво.
        const { rows } = await c.query(
          `SELECT auth.save_role($1, $2, uklad.with_view_perms($3::text[]), $4) AS id`,
          [roleId, String(b.name ?? ""), [...new Set(perms)], warehouse || null],
        );
        const id = rows[0].id;
        // Права — кодами, до лимита подробностей журнала (обрезка — с пометкой).
        const codes = [...new Set(perms)].sort();
        const list = [];
        for (const p of codes) if (JSON.stringify([...list, p]).length <= 1500) list.push(p);
        await note(c, roleId ? "role.save" : "role.create", await whereIs(c, "role", id), id, {
          perms: list,
          ...(list.length < codes.length ? { more: codes.length - list.length } : {}),
        });
        return id;
      },
      (id) => ({ roleId: id }),
    );

  // Роль сотрудника стола (миграция 024); `roleId: null` — снять.
  const STAFF_REF_RE = /^[A-Za-z0-9_-]{1,100}$/;
  const deskRole = (req, res) =>
    guarded(req, res, async (c, _ctx, b, here) => {
      const ref = STAFF_REF_RE.test(String(b.staffRef ?? "")) ? String(b.staffRef) : null;
      const r = b.roleId == null ? null : uuid(b.roleId);
      if (!ref || (b.roleId != null && !r)) throw new Error("team:not_found");
      // Руководитель склада — роль только своему сотруднику стола.
      if (here && !(await ownScope(c, here)).staff.has(ref)) throw new Error("team:not_found");
      await c.query(`SELECT auth.set_desk_staff_role($1, $2)`, [ref, r]);
      await note(c, "staff.role", here || (await staffPlace(c, ref)), ref, { role: r });
    });

  const deleteRole = (req, res) =>
    guarded(req, res, async (c, _ctx, b, ref) => {
      const r = uuid(b.roleId);
      if (!r || (ref && !(await roleHere(c, r, ref)))) throw new Error("team:not_found");
      const where = await whereIs(c, "role", r);
      await c.query(`SELECT auth.delete_role($1)`, [r]);
      await note(c, "role.delete", where, r, {});
    });

  /** Роль — склада `ref` (роли компании руководитель склада не правит). */
  async function roleHere(c, roleId, ref) {
    const { rows } = await c.query(
      `SELECT warehouse_ref FROM uklad.roles
       WHERE org_id = uklad.current_org() AND id = $1 AND deleted_at IS NULL`,
      [roleId],
    );
    return rows[0]?.warehouse_ref === ref;
  }

  // ---- Принятие по ссылке из письма ----

  async function info(req, res) {
    const b = await readJson(req, res);
    if (!b) return;
    if (!acceptLimiter.take(clientIp(req, cfg.trustProxy))) {
      return send(res, 429, { ok: false }, { "Retry-After": "60" });
    }
    if (!TOKEN_RE.test(String(b.token ?? ""))) return send(res, 404, { ok: false });
    const { rows } = await tx((c) =>
      c.query(`SELECT * FROM auth.invite_info($1)`, [sha256(b.token)]),
    );
    if (!rows[0]) return send(res, 404, { ok: false });
    const r = rows[0];
    return send(res, 200, {
      ok: true,
      company: r.company,
      role: r.role_name,
      email: r.email,
      // Занятая почта: нужен пароль от неё; свободная или неподтверждённая —
      // человек придумывает новый.
      hasAccount: r.account_state === "verified",
    });
  }

  async function accept(req, res) {
    const b = await readJson(req, res);
    if (!b) return;
    const ip = clientIp(req, cfg.trustProxy);
    if (!acceptLimiter.take(ip)) return send(res, 429, { ok: false }, { "Retry-After": "60" });
    const token = String(b.token ?? "");
    if (!TOKEN_RE.test(token) || typeof b.password !== "string") return bad(res);
    const hash = sha256(token);
    const { rows: found } = await tx((c) => c.query(`SELECT * FROM auth.invite_info($1)`, [hash]));
    const inv = found[0];
    if (!inv) return send(res, 404, { ok: false, error: "bad_invite" });
    const existing = inv.account_state === "verified";
    // Новый аккаунт — только с согласием и крепким паролем (152-ФЗ, как при регистрации).
    if (!existing && (b.consent !== true || !isAcceptable(b.password))) {
      return send(res, 400, {
        ok: false,
        error: b.consent !== true ? "bad_request" : "weak_password",
      });
    }
    let accountId = null;
    if (existing) {
      // Тот же счётчик неудач, что у входа: ссылка не должна стать способом
      // подбирать чужой пароль.
      const since = new Date(Date.now() - FAIL_WINDOW_MS);
      const { rows: f } = await tx((c) =>
        c.query(`SELECT * FROM auth.failures($1, $2, $3)`, [inv.email, ip, since]),
      );
      if (f[0].pair >= FAIL_PAIR || f[0].email >= FAIL_EMAIL) {
        return send(res, 429, { ok: false, error: "locked" }, { "Retry-After": "900" });
      }
      const { rows } = await tx((c) =>
        c.query(`SELECT * FROM auth.password_hash($1)`, [inv.email]),
      );
      if (!(await checkPassword(b.password, rows[0]?.password_hash ?? null))) {
        await tx((c) => c.query(`SELECT auth.note_failure($1, $2)`, [inv.email, ip]));
        return send(res, 401, { ok: false, error: "bad_credentials" });
      }
      accountId = rows[0].account_id;
    }
    const passwordHash = existing ? null : await hashPassword(b.password);
    try {
      const out = await tx(async (c) => {
        if (!existing) {
          // Неподтверждённая регистрация на эту почту могла быть чужой:
          // `set_password` гасит всё, что завели до подтверждения.
          const { rows: un } = await c.query(
            `SELECT account_id FROM auth.password_hash($1) WHERE NOT verified`,
            [inv.email],
          );
          if (un[0]) {
            await c.query(`SELECT auth.set_password($1, $2)`, [un[0].account_id, passwordHash]);
            accountId = un[0].account_id;
          } else {
            accountId = (
              await c.query(`SELECT auth.create_invited_account($1, $2) AS id`, [
                hash,
                passwordHash,
              ])
            ).rows[0].id;
          }
        }
        const orgId = (await c.query(`SELECT auth.accept_invite($1, $2) AS id`, [hash, accountId]))
          .rows[0].id;
        if (!orgId) return null;
        // Новый человек ставил галочку — согласие пишется в той же
        // транзакции. Подтверждённый аккаунт согласился при регистрации.
        if (!existing) {
          await noteConsent(c, { accountId, purpose: "invite", req, trustProxy: cfg.trustProxy });
        }
        return { orgId, cookie: await auth.startSession(c, accountId) };
      });
      if (!out) return send(res, 404, { ok: false, error: "bad_invite" });
      // Строку журнала пишет сама `auth.accept_invite` (063): у принятия нет
      // сессии компании. Здесь — строка лога поддержки, без почты.
      log?.info?.(`[uklad] действие member.accept ${JSON.stringify({ org: out.orgId })}`);
      return send(res, 200, { ok: true, orgId: out.orgId }, { "Set-Cookie": out.cookie });
    } catch (err) {
      const known = teamError(err);
      if (known) return send(res, known.status, { ok: false, error: known.error });
      throw err;
    }
  }

  const routes = {
    "GET /api/team": list,
    "POST /api/team/invite": invite,
    "POST /api/team/invite/revoke": revokeInvite,
    "POST /api/team/role": changeRole,
    "POST /api/team/place": setPlace,
    "POST /api/team/disable": disable,
    "POST /api/team/roles/save": saveRole,
    "POST /api/team/roles/delete": deleteRole,
    "POST /api/team/desk-role": deskRole,
    "POST /api/auth/invite/info": info,
    "POST /api/auth/invite/accept": accept,
  };

  /** Обработчик маршрутов команды. `false` — маршрут не наш. */
  async function handle(req, res, url) {
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return false;
    try {
      await route(req, res, url);
    } catch (err) {
      log.error("[uklad] сбой команды:", err.message);
      if (!res.headersSent) send(res, err?.httpStatus === 403 ? 403 : 500, { ok: false });
    }
    return true;
  }

  return { handle };
}

module.exports = { createTeam, teamError, INVITE_TTL_MS };
