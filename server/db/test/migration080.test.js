// Миграция 080: счёт продавцу — неизменная запись.
//
// Выставленный счёт не переписывается ни браузером, ни сервером: меняются
// только отметки оплаты и отмены, и каждая один раз. У продавца на складе за
// месяц — один живой счёт, номер отменённого не переиспользуется, удалить
// счёт приложению нельзя, чужая компания счетов не видит.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupDb, asOrg, createOrg } from "./helpers.js";

let db;
before(async () => {
  db = await setupDb();
});
after(() => db.teardown());

const MEMBER = "00000000-0000-7000-8000-000000000001";

const issue = (c, number, period = "2026-11", partner = "p1") =>
  c.query(
    `INSERT INTO uklad.seller_invoices
       (org_id, number, warehouse_ref, partner_ref, period, doc, total_kopecks, issued_by)
     VALUES (uklad.current_org(), $1, 'wh', $2, $3, '{"lines":[]}', 1000, $4)
     RETURNING id`,
    [number, partner, period, MEMBER],
  );

const refused = async (org, fn, code) => {
  await assert.rejects(
    () => asOrg(db.pool, org, fn),
    (err) => err.code === code,
  );
};

test("документ, номер, продавец и месяц не меняются; оплата и отмена — один раз", async () => {
  const org = await createOrg(db.pool, { name: "Склад счетов", warehouse: true });
  const id = (await asOrg(db.pool, org, (c) => issue(c, 1))).rows[0].id;
  const upd = (set) => (c) =>
    c.query(`UPDATE uklad.seller_invoices SET ${set} WHERE id = $1`, [id]);

  await refused(org, upd(`doc = '{"lines":[1]}'`), "UK002");
  await refused(org, upd(`total_kopecks = 1`), "UK002");
  await refused(org, upd(`number = 7`), "UK002");
  await refused(org, upd(`partner_ref = 'p2'`), "UK002");
  await refused(org, upd(`period = '2026-10'`), "UK002");

  await asOrg(db.pool, org, upd(`paid_at = now(), paid_by = '${MEMBER}'`));
  await refused(org, upd(`paid_at = NULL, paid_by = NULL`), "UK002");
  // Оплаченный счёт не отменяют.
  await refused(
    org,
    upd(`cancelled_at = now(), cancelled_by = '${MEMBER}', cancel_reason = 'x'`),
    "23514",
  );
  // Удалить счёт приложению нечем.
  await refused(
    org,
    (c) => c.query(`DELETE FROM uklad.seller_invoices WHERE id = $1`, [id]),
    "42501",
  );
});

test("один живой счёт за месяц; после отмены — новый номер, старый остаётся", async () => {
  const org = await createOrg(db.pool, { name: "Склад отмен", warehouse: true });
  const first = (await asOrg(db.pool, org, (c) => issue(c, 1))).rows[0].id;
  await refused(org, (c) => issue(c, 2), "23505");
  await asOrg(db.pool, org, (c) =>
    c.query(
      `UPDATE uklad.seller_invoices
       SET cancelled_at = now(), cancelled_by = $2, cancel_reason = 'опечатка в цене'
       WHERE id = $1`,
      [first, MEMBER],
    ),
  );
  // Номер занят и после отмены.
  await refused(org, (c) => issue(c, 1), "23505");
  await asOrg(db.pool, org, (c) => issue(c, 2));
  // Отменённый остаётся отменённым.
  await refused(
    org,
    (c) =>
      c.query(
        `UPDATE uklad.seller_invoices SET cancelled_at = NULL, cancelled_by = NULL,
           cancel_reason = NULL WHERE id = $1`,
        [first],
      ),
    "UK002",
  );
  const rows = await asOrg(db.pool, org, (c) =>
    c.query(
      `SELECT number, cancelled_at IS NOT NULL AS gone FROM uklad.seller_invoices
       ORDER BY number`,
    ),
  );
  assert.deepEqual(rows.rows, [
    { number: 1, gone: true },
    { number: 2, gone: false },
  ]);
});

test("чужая компания счетов не видит и не пишет", async () => {
  const a = await createOrg(db.pool, { name: "Склад А счёт", warehouse: true });
  const b = await createOrg(db.pool, { name: "Склад Б счёт", warehouse: true });
  await asOrg(db.pool, a, (c) => issue(c, 1));
  const seen = await asOrg(db.pool, b, (c) => c.query(`SELECT 1 FROM uklad.seller_invoices`));
  assert.equal(seen.rowCount, 0);
  await refused(
    b,
    (c) =>
      c.query(
        `INSERT INTO uklad.seller_invoices
           (org_id, number, warehouse_ref, partner_ref, period, doc, total_kopecks, issued_by)
         VALUES ($1, 9, 'wh', 'p1', '2026-11', '{}', 1, $2)`,
        [a, MEMBER],
      ),
    "42501",
  );
});
