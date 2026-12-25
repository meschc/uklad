// Удаление компании (миграция 078): через 30 дней от неё не остаётся ничего.
//
// Список таблиц тест берёт из самой базы. Появилась новая — он падает, пока
// её не наполнит стенд (`fill`) и не стирает `auth.erase_org`, либо пока она
// не записана в `KEPT` с причиной. Кроме счёта строк ищем метку компании по
// всей базе: личное могло остаться и в чужой строке.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setupDb, createOrg } from "./helpers.js";

/** Не данные компании, и почему остаются. */
const KEPT = {
  "uklad.permissions": "справочник прав, общий на всех",
  "uklad.orgs": "строка без названия: на неё ссылаются договоры других компаний",
  "auth.org_erasures": "журнал уничтожения: когда и сколько строк, без личного",
  "auth.accounts": "заглушка вместо почты — след обезличивания (009)",
};
/** Строки аккаунта, а не компании: ключ у них другой. */
const BY_ACCOUNT = { "auth.consents": "account_id", "auth.email_codes": "account_id" };
const BY_EMAIL = { "auth.login_failures": "email" };

let db;
before(async () => {
  db = await setupDb();
});
after(() => db.teardown());

const q = async (sql, args) => (await db.root.query(sql, args)).rows;
const id = async (sql, args) => (await q(sql, args))[0].id;
const key = () => randomBytes(32);
// Триггеры схемы (роли склада, журнал остатков) пишут под RLS: им нужна компания.
const enter = (org) => db.root.query(`SELECT set_config('app.org_id', $1, false)`, [org]);

const tables = async () =>
  (
    await q(`SELECT n.nspname || '.' || c.relname AS t FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname IN ('uklad', 'auth') AND c.relkind IN ('r', 'p') ORDER BY 1`)
  ).map((r) => r.t);

const role = (org, boss) =>
  id(
    `SELECT id FROM uklad.roles WHERE org_id = $1 AND ('org.manage' = ANY (permissions)) = $2
       AND ($2 OR NOT 'staff.manage' = ANY (permissions))
     ORDER BY created_at, id LIMIT 1`,
    [org, boss],
  );

const account = (email) =>
  id(
    `INSERT INTO auth.accounts (email, password_hash, email_verified_at)
     VALUES ($1, 'хэш', now()) RETURNING id`,
    [email],
  );

const member = async (org, acc, name, { boss = true, status = "active" } = {}) => {
  await enter(org);
  return id(
    `INSERT INTO uklad.members (org_id, account_id, role_id, display_name, status)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [org, acc, await role(org, boss), name, status],
  );
};

/** Компания, у которой есть строка в каждой таблице. `m` — метка в личном. */
async function fill(m) {
  const org = await createOrg(db.pool, { name: `Склад ${m}`, warehouse: true });
  const put = (sql, args = []) => db.root.query(sql, [org, ...args]);
  const email = `boss@${m}.ru`;
  const boss = await account(email);
  const worker = await account(`worker@${m}.ru`);
  const bossId = await member(org, boss, `Начальник ${m}`);
  const workerId = await member(org, worker, `Кладовщик ${m}`, { boss: false });

  // Склад, люди, товар.
  const wh = await id(
    `INSERT INTO uklad.warehouses (org_id, name, address, ref, card)
     VALUES ($1, $2, $2, 'wh', jsonb_build_object('id', 'wh', 'name', $2::text)) RETURNING id`,
    [org, `Мезонин ${m}`],
  );
  await put(
    `INSERT INTO uklad.staff (org_id, warehouse_ref, ref, name, role, card, position)
     VALUES ($1, 'wh', 's1', $2, 'Кладовщик', jsonb_build_object('phone', $2::text), 0)`,
    [`Иван ${m}`],
  );
  await put(
    `INSERT INTO uklad.partners (org_id, warehouse_ref, ref, name, card, position)
     VALUES ($1, 'wh', 'p1', $2, '{}', 0)`,
    [`Продавец ${m}`],
  );
  const product = await id(
    `INSERT INTO uklad.products (org_id, sku, name) VALUES ($1, $2, $2) RETURNING id`,
    [org, `Товар ${m}`],
  );
  const stock = await id(
    `INSERT INTO uklad.stock (org_id, warehouse_id, product_id, cell, qty)
     VALUES ($1, $2, $3, 'A-01', 5) RETURNING id`,
    [org, wh, product],
  );
  await put(
    `INSERT INTO uklad.reservations (org_id, stock_id, qty, idempotency_key)
     VALUES ($1, $2, 1, 'reserve-0001')`,
    [stock],
  );

  // Столы и журналы.
  const desk = await id(
    `INSERT INTO auth.desk_sessions (org_id, token_hash, device_ref, name, created_by, expires_at)
     VALUES ($1, $2, 'dev', $3, $4, now() + interval '1 day') RETURNING id`,
    [org, key(), `Стол ${m}`, bossId],
  );
  await put(
    `INSERT INTO uklad.stock_moves
       (org_id, place_kind, place_ref, product_ref, delta, member_id, desk_id, snapshot_version)
     VALUES ($1, 'cell', 'A-01', 'p', 5, $2, $3, 1)`,
    [bossId, desk],
  );
  await put(
    `INSERT INTO uklad.desk_ops (org_id, op_key, desk_id, staff_ref, kind, body, status)
     VALUES ($1, 'key-00001', $2, 's1', 'shift_mark', jsonb_build_object('n', $3::text), 'applied')`,
    [desk, m],
  );
  await put(
    `INSERT INTO uklad.marking_codes
       (org_id, cis, event_ref, product_ref, box_ref, desk_id, received_at, full_code_sealed)
     VALUES ($1, $2, 'e', 'p', 'b', $3, now(), $4)`,
    [`010460000000001521${m}`, desk, randomBytes(60)],
  );
  await put(
    `INSERT INTO uklad.desk_switch_requests (org_id, desk_id, warehouse_ref, staff_ref, station)
     VALUES ($1, $2, 'wh', 's1', 'pack')`,
    [desk],
  );
  await put(
    `INSERT INTO uklad.receiving_answers
       (org_id, warehouse_ref, shipment_ref, partner_ref, answer, comment, answered_by)
     VALUES ($1, 'wh', 'sh1', 'p1', 'dispute', $2, $3)`,
    [`не хватает ${m}`, bossId],
  );
  await put(
    `INSERT INTO uklad.storage_days (org_id, warehouse_ref, day, partner_ref, pallets, boxes)
     VALUES ($1, 'wh', current_date, 'p1', 1, 1)`,
  );
  await put(
    `INSERT INTO uklad.seller_invoices
       (org_id, number, warehouse_ref, partner_ref, period, doc, total_kopecks, issued_by)
     VALUES ($1, 1, 'wh', 'p1', '2026-11', jsonb_build_object('n', $2::text), 100, $3)`,
    [m, bossId],
  );
  await put(
    `INSERT INTO uklad.audit_events (org_id, member_id, action, target, details)
     VALUES ($1, $2, 'staff.create', 's1', jsonb_build_object('n', $3::text))`,
    [bossId, m],
  );

  // Входы, приглашения, бейджи.
  const badge = await id(
    `INSERT INTO auth.badges (org_id, member_id, warehouse_id, secret_hash)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [org, workerId, wh, key()],
  );
  await put(
    `INSERT INTO auth.sessions (org_id, token_hash, kind, member_id, warehouse_id, badge_id, expires_at)
     VALUES ($1, $2, 'badge', $3, $4, $5, now() + interval '1 day')`,
    [key(), workerId, wh, badge],
  );
  await put(
    `INSERT INTO auth.invitations (org_id, member_id, email, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + interval '1 day')`,
    [workerId, `invited@${m}.ru`, key(), bossId],
  );
  await put(
    `INSERT INTO auth.telegram_codes (org_id, member_id, code_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '1 day')`,
    [workerId, key()],
  );
  await put(`INSERT INTO auth.telegram_links (org_id, member_id, chat_id) VALUES ($1, $2, $3)`, [
    workerId,
    randomBytes(4).readUInt32BE(),
  ]);
  await put(
    `INSERT INTO uklad.desk_badges (org_id, staff_ref, secret_hash, issued_by)
     VALUES ($1, 's1', $2, $3)`,
    [key(), bossId],
  );
  await put(
    `INSERT INTO uklad.desk_staff_roles (org_id, staff_ref, role_id) VALUES ($1, 's1', $2)`,
    [await role(org, false)],
  );

  // Кабинет и подключения.
  await put(
    `INSERT INTO uklad.connector_accounts (org_id, system, label, params, secret)
     VALUES ($1, 'ozon', $2, '{}', $3)`,
    [`Кабинет ${m}`, randomBytes(40)],
  );
  await put(
    `INSERT INTO uklad.cabinet_snapshots (org_id, format, data, updated_by)
     VALUES ($1, 8, '{}', $2)`,
    [bossId],
  );
  await put(
    `INSERT INTO uklad.cabinet_records (org_id, warehouse_ref, domain, ref, position, data)
     VALUES ($1, 'wh', 'requests', 'r1', 0, jsonb_build_object('to', $2::text))`,
    [`адрес ${m}`],
  );
  await put(
    `INSERT INTO uklad.cabinet_slots (org_id, place, domain, n) VALUES ($1, 'x', 'requests', 1)`,
  );

  // Чат своей компании.
  const conv = await id(
    `INSERT INTO uklad.conversations (org_id, org_ids, title) VALUES ($1, ARRAY[$1::uuid], $2)
     RETURNING id`,
    [org, `Смена ${m}`],
  );
  const say = (body, reply = null) =>
    id(
      `INSERT INTO uklad.messages (org_id, conversation_id, author_member_id, body, reply_to)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [org, conv, bossId, body, reply],
    );
  await say(`ответ ${m}`, await say(`привет ${m}`));
  await put(
    `INSERT INTO uklad.conversation_members (org_id, conversation_id, member_id)
     VALUES ($1, $2, $3)`,
    [conv, bossId],
  );
  await put(
    `INSERT INTO auth.chat_notified (org_id, member_id, conversation_id, channel, notified_upto)
     VALUES ($1, $2, $3, 'email', now())`,
    [bossId, conv],
  );

  // Строки аккаунтов.
  for (const [acc, mail] of [
    [boss, email],
    [worker, `worker@${m}.ru`],
  ]) {
    await db.root.query(
      `INSERT INTO auth.consents (account_id, email, purpose, edition, ip, user_agent)
       VALUES ($1, $2, 'register', '2026-11-28', '10.0.0.1', 'браузер')`,
      [acc, mail],
    );
  }
  await db.root.query(
    `INSERT INTO auth.email_codes (account_id, purpose, code_hash, expires_at)
     VALUES ($1, 'reset', $2, now() + interval '1 hour')`,
    [boss, key()],
  );
  await db.root.query(`INSERT INTO auth.login_failures (email, ip) VALUES ($1, '10.0.0.1')`, [
    email,
  ]);
  return { org, m, boss, worker, bossId, workerId, wh, email };
}

/** Договор с продавцом — отдельной компанией; его товар лежит у склада. */
async function contract(w, sellerOrg) {
  await enter(w.org);
  await db.root.query(
    `INSERT INTO uklad.products (org_id, seller_org_id, sku, name) VALUES ($1, $2, $3, $3)`,
    [w.org, sellerOrg, `Товар продавца ${w.m}`],
  );
  return id(
    `INSERT INTO uklad.contracts (org_id, warehouse_id, seller_org_id) VALUES ($1, $2, $3)
     RETURNING id`,
    [w.org, w.wh, sellerOrg],
  );
}

/** Общий чат по договору, сообщение от каждой стороны. */
async function sharedChat(w, s, k) {
  const conv = await id(
    `INSERT INTO uklad.conversations (org_id, org_ids, contract_id, title)
     VALUES ($1, ARRAY[$1::uuid, $2::uuid], $3, 'Поставки') RETURNING id`,
    [w.org, s.org, k],
  );
  for (const [side, text] of [
    [w, "от склада"],
    [s, "от продавца"],
  ]) {
    await db.root.query(
      `INSERT INTO uklad.conversation_members (org_id, conversation_id, member_id)
       VALUES ($1, $2, $3)`,
      [side.org, conv, side.bossId],
    );
    await db.root.query(
      `INSERT INTO uklad.messages (org_id, conversation_id, author_member_id, body)
       VALUES ($1, $2, $3, $4)`,
      [side.org, conv, side.bossId, text],
    );
  }
  return conv;
}

const ask = (acc, days) =>
  db.root.query(
    `UPDATE auth.accounts SET delete_requested_at = now() - $2::interval WHERE id = $1`,
    [acc, `${days} days`],
  );

/** Уборка — как `account.js`: под ролью приложения, двумя транзакциями, стирание — час спустя. */
async function night() {
  await db.pool.query(`SELECT auth.purge_deleted()`);
  await db.root.query(
    `UPDATE auth.org_erasures SET closed_at = closed_at - interval '2 hours' WHERE erased_at IS NULL`,
  );
  return (await db.pool.query(`SELECT * FROM auth.erase_closed_orgs()`)).rows;
}

/** Сколько строк компании в таблице. */
async function count(t, w) {
  const [col, val] = BY_ACCOUNT[t]
    ? [BY_ACCOUNT[t], w.boss]
    : BY_EMAIL[t]
      ? [BY_EMAIL[t], w.email]
      : ["org_id", w.org];
  return (await q(`SELECT count(*)::int AS n FROM ${t} WHERE ${col} = $1`, [val]))[0].n;
}

/** Все строки базы, где упомянута компания, — сверить, что её не тронули. */
async function dump(w) {
  const marks = [w.org, w.boss, w.worker, w.m].map((v) => `%${v}%`);
  const out = {};
  for (const t of await tables()) {
    const found = await q(
      `SELECT to_jsonb(x) AS r FROM ${t} x WHERE to_jsonb(x)::text LIKE ANY ($1)`,
      [marks],
    );
    out[t] = found.map((r) => JSON.stringify(r.r)).sort();
  }
  return out;
}

/** Где по всей базе осталась метка компании. */
async function traces(m) {
  const found = [];
  for (const t of await tables()) {
    const sql = `SELECT count(*)::int AS n FROM ${t} x WHERE to_jsonb(x)::text LIKE $1`;
    const [{ n }] = await q(sql, [`%${m}%`]);
    if (n) found.push(`${t}: ${n}`);
  }
  return found;
}

test("через 30 дней от компании не остаётся ни строки, сосед цел", async () => {
  const a = await fill("metkaa");
  const b = await fill("metkab");
  await contract(a, b.org);
  const erasable = (await tables()).filter((t) => !KEPT[t]);
  for (const t of erasable) {
    assert.ok(
      await count(t, a),
      `${t}: новая таблица? Строку — в fill(), удаление — в auth.erase_org, или в KEPT с причиной`,
    );
  }
  const neighbour = await dump(b);
  // Договор и товар «сосед — продавец» лежат у склада и уходят вместе с ним.
  for (const t of ["uklad.contracts", "uklad.products", "uklad.stock_log"]) {
    neighbour[t] = neighbour[t].filter((r) => !r.includes(a.org));
  }

  await ask(a.boss, 31);
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);

  for (const t of erasable) assert.equal(await count(t, a), 0, `${t}: строки компании остались`);
  assert.deepEqual(await traces("metkaa"), [], "личное компании осталось в базе");
  assert.deepEqual(await dump(b), neighbour, "соседняя компания изменилась");

  const [log] = await q(`SELECT * FROM auth.org_erasures WHERE org_id = $1`, [a.org]);
  assert.ok(log.erased_at);
  assert.equal(log.rows_erased["uklad.messages"], 2);
  // Второй раз стирать нечего.
  assert.deepEqual(await night(), []);
});

test("раньше срока и после отмены не стирается ничего", async () => {
  const a = await fill("metkac");
  const was = await dump(a);
  await ask(a.boss, 29);
  assert.deepEqual(await night(), []);
  await db.root.query(`UPDATE auth.accounts SET delete_requested_at = NULL WHERE id = $1`, [
    a.boss,
  ]);
  assert.deepEqual(await night(), []);
  assert.deepEqual(await dump(a), was);
});

test("обрыв посередине: компания цела, со следующей попытки стёрта, другие не ждут", async () => {
  const a = await fill("metkad");
  const b = await fill("metkae");
  await ask(a.boss, 32);
  await ask(b.boss, 31);
  // Роли стираются в самом конце: к этому шагу почти всё уже удалено.
  await db.root.query(`
    CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'обрыв'; END $$;
    CREATE TRIGGER boom BEFORE DELETE ON uklad.roles FOR EACH ROW
      WHEN (OLD.org_id = '${a.org}') EXECUTE FUNCTION public.boom()`);
  const first = await night();
  assert.deepEqual(Object.fromEntries(first.map((r) => [r.org_id, r.error])), {
    [a.org]: "обрыв",
    [b.org]: null,
  });
  for (const t of ["uklad.products", "uklad.desk_ops", "uklad.messages", "uklad.staff"]) {
    assert.ok(await count(t, a), `${t}: стёрта наполовину`);
  }
  assert.deepEqual(await traces("metkae"), []);

  await db.root.query(`DROP TRIGGER boom ON uklad.roles; DROP FUNCTION public.boom()`);
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);
  assert.deepEqual(await traces("metkad"), []);
});

test("общий чат с живой компанией остаётся ей, без личного; гаснет вторая — стирается", async () => {
  const wh = await fill("metkaf");
  const seller = await fill("metkag");
  const conv = await sharedChat(wh, seller, await contract(wh, seller.org));
  const said = async () =>
    (await q(`SELECT body FROM uklad.messages WHERE conversation_id = $1`, [conv]))
      .map((r) => r.body)
      .sort();

  await ask(wh.boss, 31);
  assert.deepEqual(await night(), [{ org_id: wh.org, error: null }]);
  assert.deepEqual(await said(), ["от продавца", "от склада"]);
  assert.deepEqual(await traces("metkaf"), [], "имя, склад и почта стёрты");
  for (const t of ["uklad.products", "uklad.staff", "uklad.audit_events", "auth.badges"]) {
    assert.equal(await count(t, wh), 0, t);
  }

  await ask(seller.boss, 31);
  assert.deepEqual(await night(), [{ org_id: seller.org, error: null }]);
  assert.deepEqual(await said(), []);
  assert.equal(await count("uklad.contracts", wh), 0);
});

test("аккаунты людей: без другой компании обезличены, с другой — живы", async () => {
  const a = await fill("metkah");
  const b = await fill("metkai");
  // Кладовщик удаляемой компании работает ещё и в соседней.
  await member(b.org, a.worker, "Совместитель", { boss: false });
  const lone = await account("lone@metkah.ru");
  await member(a.org, lone, "Один", { boss: false });
  await ask(a.boss, 31);
  await night();
  const state = async (acc) =>
    (
      await q(`SELECT email, disabled_at IS NULL AS live FROM auth.accounts WHERE id = $1`, [acc])
    )[0];
  assert.deepEqual(await state(a.worker), { email: "worker@metkah.ru", live: true });
  assert.equal((await state(lone)).live, false);
  // Почта свободна: человек может зарегистрироваться заново.
  await account("lone@metkah.ru");
});

test("бывший сотрудник удаляет аккаунт — чужая компания не гаснет", async () => {
  const b = await fill("metkaj");
  // Единственный руководитель выключен: войти он не может, но решать судьбу
  // компании уходом постороннего нельзя.
  await db.root.query(`UPDATE auth.accounts SET disabled_at = now() WHERE id = $1`, [b.boss]);
  await db.root.query(`UPDATE uklad.members SET deleted_at = now() WHERE id = $1`, [b.workerId]);
  await ask(b.worker, 31);
  assert.deepEqual(await night(), []);
  assert.ok(await count("uklad.products", b));
});

test("выключенный второй руководитель не держит компанию", async () => {
  const a = await fill("metkak");
  await member(a.org, await account("off@metkak.ru"), "Выключен", { status: "disabled" });
  await ask(a.boss, 31);
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);
  assert.deepEqual(await traces("metkak"), []);
});

/** Начальник склада: руководит людьми, но компанией не владеет. */
async function manager(org, email) {
  const acc = await account(email);
  await enter(org);
  await db.root.query(
    `INSERT INTO uklad.members (org_id, account_id, role_id, display_name, status)
     SELECT $1, $2, id, 'Начальник', 'active' FROM uklad.roles
     WHERE org_id = $1 AND name = 'Начальник склада' LIMIT 1`,
    [org, acc],
  );
  return acc;
}
const due = async () => (await db.notifier.query(`SELECT * FROM auth.leaving_due(100)`)).rows;
const noticed = (r) =>
  db.notifier.query(
    `SELECT auth.leaving_noticed(account_id, leaves_at, step) FROM auth.leaving_due(100)
     WHERE account_id = $1`,
    [r.account_id],
  );

test("владелец ушёл, начальник склада остался: предупреждён трижды, компания стёрта", async () => {
  const a = await fill("metkap");
  const boss = await manager(a.org, "chief@metkap.ru");
  assert.deepEqual(await due(), [], "никто не уходит — писем нет");
  for (const [days, step] of [
    [0, 1],
    [24, 2],
    [29.5, 3],
  ]) {
    await db.root.query(
      `UPDATE auth.accounts SET delete_requested_at = now() - $2::float8 * interval '1 day'
       WHERE id = $1`,
      [a.boss, days],
    );
    const [r, ...rest] = await due();
    assert.deepEqual([r.account_id, r.email, r.step], [boss, "chief@metkap.ru", step]);
    assert.deepEqual(rest, [], "кладовщику и владельцу не пишем");
    await noticed(r);
    assert.deepEqual(await due(), [], "второй раз о том же не пишем");
  }
  await ask(a.boss, 31);
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);
  assert.deepEqual(await traces("metkap"), []);
});

test("владелец передумал: писем больше нет; начальник уходит сам — компания живёт", async () => {
  const a = await fill("metkaq");
  const chief = await manager(a.org, "chief@metkaq.ru");
  await ask(a.boss, 1);
  assert.equal((await due()).length, 1);
  await db.root.query(`UPDATE auth.accounts SET delete_requested_at = NULL WHERE id = $1`, [
    a.boss,
  ]);
  assert.deepEqual(await due(), []);
  await ask(chief, 31);
  assert.deepEqual(await night(), []);
  assert.ok(await count("uklad.products", a));
});

test("второй владелец держит компанию, пока не уйдёт сам", async () => {
  const a = await fill("metkar");
  const second = await account("second@metkar.ru");
  await member(a.org, second, "Второй");
  await manager(a.org, "chief@metkar.ru");
  await ask(a.boss, 31);
  assert.deepEqual(await due(), []);
  assert.deepEqual(await night(), []);
  await ask(second, 2);
  assert.equal((await due()).length, 1);
  await ask(second, 31);
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);
});

test("счета: уходящие и стёртые компании названы, живые — нет", async () => {
  const live = await fill("metkas");
  const leaving = await fill("metkat");
  const gone = await fill("metkau");
  await ask(gone.boss, 31);
  await night();
  await ask(leaving.boss, 1);
  const { rows } = await db.pool.query(`SELECT auth.leaving_orgs($1::uuid[]) AS id`, [
    [live.org, leaving.org, gone.org],
  ]);
  assert.deepEqual(rows.map((r) => r.id).sort(), [leaving.org, gone.org].sort());
  // Почты начальников и список уходящих приложению не выданы.
  await assert.rejects(db.pool.query(`SELECT * FROM auth.leaving_due(1)`), /permission denied/);
  await assert.rejects(db.pool.query(`SELECT * FROM auth.leaving_managers()`), /permission denied/);
});

test("сброс пароля до подтверждения почты: старая компания стёрта, аккаунт жив", async () => {
  const a = await fill("metkal");
  await db.root.query(`UPDATE auth.accounts SET email_verified_at = NULL WHERE id = $1`, [a.boss]);
  await db.root.query(`UPDATE uklad.members SET deleted_at = now() WHERE id = $1`, [a.workerId]);
  await db.pool.query(`SELECT auth.set_password($1, 'новый')`, [a.boss]);
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);
  const [acc] = await q(`SELECT email, disabled_at FROM auth.accounts WHERE id = $1`, [a.boss]);
  assert.deepEqual(acc, { email: a.email, disabled_at: null });
});

test("закрытая только что компания ждёт час: запрос, начатый до закрытия, успевает закончиться", async () => {
  const a = await fill("metkan");
  await ask(a.boss, 31);
  await db.pool.query(`SELECT auth.purge_deleted()`);
  assert.deepEqual((await db.pool.query(`SELECT * FROM auth.erase_closed_orgs()`)).rows, []);
  assert.ok(await count("uklad.products", a));
  assert.deepEqual(await night(), [{ org_id: a.org, error: null }]);
  assert.deepEqual(await traces("metkan"), []);
});

test("флаг стирания на живой компании ничего не открывает даже владельцу таблиц", async () => {
  const a = await fill("metkao");
  const c = db.root;
  await c.query("BEGIN");
  try {
    await c.query("SET LOCAL ROLE uklad_owner");
    await c.query(
      `SELECT set_config('app.org_id', $1, true), set_config('app.erase', 'on', true)`,
      [a.org],
    );
    for (const t of ["products", "stock", "audit_events", "desk_ops", "contracts"]) {
      const { rowCount } = await c.query(`DELETE FROM uklad.${t} WHERE org_id = $1`, [a.org]);
      assert.equal(rowCount, 0, t);
    }
  } finally {
    await c.query("ROLLBACK");
  }
});

test("приложение само стереть компанию не может", async () => {
  const a = await fill("metkam");
  const c = await db.pool.connect();
  try {
    for (const sql of [
      `SELECT auth.erase_org('${a.org}')`,
      `SELECT auth.close_org('${a.org}')`,
      `SELECT auth.forget_account('${a.boss}')`,
      `INSERT INTO auth.org_erasures (org_id) VALUES ('${a.org}')`,
      `DELETE FROM uklad.products WHERE org_id = '${a.org}'`,
    ]) {
      await c.query("BEGIN");
      await c.query(
        `SELECT set_config('app.org_id', $1, true), set_config('app.erase', 'on', true)`,
        [a.org],
      );
      await assert.rejects(c.query(sql), /permission denied/, sql);
      await c.query("ROLLBACK");
    }
  } finally {
    c.release();
  }
  const grants = await q(
    `SELECT table_schema || '.' || table_name AS t FROM information_schema.role_table_grants
     WHERE grantee IN ('uklad_app', 'uklad_notifier') AND privilege_type IN ('DELETE', 'TRUNCATE')
       AND table_schema IN ('uklad', 'auth')`,
  );
  assert.deepEqual(grants, [], "права на удаление нет ни у одной рабочей роли");
  // Живую компанию не сотрёт и владелец таблиц.
  await assert.rejects(db.root.query(`SELECT auth.erase_org($1)`, [a.org]), /не закрыта/);
});
