// Коды «Честного знака» с приёмки (миграции 076–077, `deskMarks.js`): строками в
// базе, полный код — шифротекстом, один код компании — один раз, отмена скана
// освобождает, полный код не попадает ни в снимок, ни в журнал операций.
/* global Buffer */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  SKIP,
  SECRET_KEY,
  db,
  call,
  company,
  cabinetData,
  makeDesk,
  ops,
  serverEvents,
} from "./deskStand.mjs";

const require = createRequire(import.meta.url);
const { markSealer, openMark } = require("../src/cabinet/deskMarks.js");

const GS = "\u001d";
const EAN = "4601234567893";
const mark = (serial) => `010${EAN}21${serial}${GS}91EE07${GS}92${"Q".repeat(44)}`;

/** Компания, где товар pr1 — с отметкой «Нужен Честный знак», стол приёмки. */
async function stand(email, ip, boxId) {
  const { a, ivan } = await company(email, ip);
  const base = cabinetData();
  const data = {
    ...base,
    products: [{ ...base.products[0], barcode: EAN, marked: true }],
    boxes: [{ id: boxId, barcode: `UK-${boxId}`, lines: [] }],
    // Поставка с запасом: принятое без строки — «лишнее», его отмену сервер
    // отдаёт старшему, а здесь проверяется отмена обычного скана.
    expectedShipments: [
      {
        id: "s1",
        status: "receiving",
        lines: [{ id: "l1", productId: "pr1", expectedQty: 10, receivedQty: 0 }],
      },
    ],
    receivingEvents: [],
  };
  const saved = await call("/api/cabinet/snapshot", {
    ...a,
    body: { version: 1, format: 8, data },
  });
  assert.equal(saved.status, 200);
  const desk = await makeDesk(a, "dev-recv");
  await call("/api/cabinet/badges/check", { desk, body: { code: ivan } });
  return { a, desk };
}

test("коды ЧЗ: принятые — в таблице, повтор и без кодов — отказ", { skip: SKIP }, async () => {
  const { a, desk } = await stand("marks@sklad.ru", "10.0.6.1", "b7");
  const unit = (n, body) => ({
    key: `key-mark-${n}`,
    kind: "recv_unit",
    body: {
      eventId: `ev-mark-${n}`,
      staffId: "stf-ivan",
      at: Date.now() - 500,
      productId: "pr1",
      boxId: "b7",
      ...body,
    },
  });
  const r = await ops(desk, [
    unit(1, { qty: 3, marks: [mark("SER0000000001"), mark("SER0000000002")], unmarked: 1 }),
    // Тот же код другим сканом — повтор: отказ, штука в руках — старшему.
    unit(2, { qty: 1, marks: [mark("SER0000000001")] }),
    // Без кодов у товара с отметкой — не принимаем молча.
    unit(3, { qty: 1 }),
  ]);
  assert.deepEqual(
    r.json.results.map((x) => [x.key, x.status, x.reason ?? null]),
    [
      ["key-mark-1", "applied", null],
      ["key-mark-2", "flagged", "mark_dup"],
      ["key-mark-3", "flagged", "mark"],
    ],
  );
  const rows = await db.root.query(
    `SELECT cis, full_code_sealed, event_ref, box_ref, staff_ref FROM uklad.marking_codes
     WHERE org_id = $1 ORDER BY cis`,
    [a.org],
  );
  // В базе — шифротекст: ни серийника, ни криптохвоста открытым текстом.
  for (const x of rows.rows) {
    assert.equal(x.full_code_sealed.includes(Buffer.from("SER00")), false);
    assert.equal(x.full_code_sealed.includes(Buffer.from("Q".repeat(44))), false);
  }
  // Открывает только сервер с ключом и только для своей компании и кода.
  const sealer = markSealer(SECRET_KEY);
  assert.deepEqual(
    rows.rows.map((x) => [x.cis, openMark(sealer, a.org, x), x.event_ref, x.box_ref, x.staff_ref]),
    [
      [`010${EAN}21SER0000000001`, mark("SER0000000001"), "ev-mark-1", "b7", "stf-ivan"],
      [`010${EAN}21SER0000000002`, mark("SER0000000002"), "ev-mark-1", "b7", "stf-ivan"],
    ],
  );
  const { snap } = await serverEvents("marks@sklad.ru", a.org);
  assert.deepEqual(
    snap.data.disputes.filter((d) => d.kind === "no_mark").map((d) => [d.id, d.qty, d.boxId]),
    [["nom-ev-mark-1", 1, "b7"]],
  );
  assert.ok(snap.data.disputes.some((d) => d.kind === "op_rejected" && d.opReason === "mark_dup"));
  // Полного кода нет ни в снимке, ни в журнале операций.
  assert.equal(JSON.stringify(snap.data).includes("SER0000000001"), false);
  const journal = await db.root.query(
    `SELECT count(*)::int AS n FROM uklad.desk_ops WHERE org_id = $1 AND body::text LIKE '%SER00%'`,
    [a.org],
  );
  assert.equal(journal.rows[0].n, 0);
  const [one, two] = rows.rows;
  const other = "00000000-0000-4000-8000-000000000000";
  assert.throws(() => openMark(sealer, other, one));
  assert.throws(() => openMark(sealer, a.org, { ...two, full_code_sealed: one.full_code_sealed }));
  assert.throws(() => openMark(markSealer(Buffer.alloc(32, 7)), a.org, one));
});

test("коды ЧЗ: удаление компании по 152-ФЗ стирает её коды", { skip: SKIP }, async () => {
  const { a, desk } = await stand("marks-purge@sklad.ru", "10.0.6.3", "b9");
  const r = await ops(desk, [
    {
      key: "key-purge-1",
      kind: "recv_unit",
      body: {
        eventId: "ev-purge-1",
        staffId: "stf-ivan",
        at: Date.now() - 500,
        productId: "pr1",
        boxId: "b9",
        qty: 1,
        marks: [mark("PURGE00000001")],
      },
    },
  ]);
  assert.equal(r.json.results[0].status, "applied");
  const count = async () =>
    (
      await db.root.query(`SELECT count(*)::int AS n FROM uklad.marking_codes WHERE org_id = $1`, [
        a.org,
      ])
    ).rows[0].n;
  assert.equal(await count(), 1);
  // Удаление по просьбе владельца назначено больше 30 дней назад.
  await db.root.query(
    `UPDATE auth.accounts SET delete_requested_at = now() - interval '31 days'
     WHERE email = 'marks-purge@sklad.ru'`,
  );
  await db.root.query(`SELECT auth.purge_deleted()`);
  await db.root.query(`UPDATE auth.org_erasures SET closed_at = closed_at - interval '2 hours'`);
  await db.root.query(`SELECT auth.erase_closed_orgs()`);
  assert.equal(await count(), 0);
  // А роль приложения коды удалять по-прежнему не может.
  const grants = await db.root.query(
    `SELECT has_table_privilege('uklad_app', 'uklad.marking_codes', 'DELETE') AS d`,
  );
  assert.equal(grants.rows[0].d, false);
});

test(
  "коды ЧЗ: отмена скана освобождает коды, их можно принять заново",
  { skip: SKIP },
  async () => {
    const { a, desk } = await stand("marks-undo@sklad.ru", "10.0.6.2", "b8");
    const at = Date.now() - 900;
    const body = {
      staffId: "stf-ivan",
      productId: "pr1",
      boxId: "b8",
      shipmentId: "s1",
      lineId: "l1",
      qty: 1,
      marks: [mark("UNDO000000001")],
    };
    // Принятый скан — отдельной пачкой: отмена освобождает уже записанные коды.
    const first = await ops(desk, [
      { key: "key-undo-1", kind: "recv_unit", body: { ...body, eventId: "ev-u-1", at } },
    ]);
    const r = await ops(desk, [
      {
        key: "key-undo-2",
        kind: "recv_undo",
        body: { eventId: "ev-u-2", staffId: "stf-ivan", at: at + 100, undoes: "ev-u-1" },
      },
      { key: "key-undo-3", kind: "recv_unit", body: { ...body, eventId: "ev-u-3", at: at + 200 } },
    ]);
    assert.deepEqual(
      [...first.json.results, ...r.json.results].map((x) => [x.key, x.status, x.reason ?? null]),
      [
        ["key-undo-1", "applied", null],
        ["key-undo-2", "applied", null],
        ["key-undo-3", "applied", null],
      ],
    );
    const rows = await db.root.query(
      `SELECT event_ref, released_at IS NOT NULL AS released FROM uklad.marking_codes
       WHERE org_id = $1 ORDER BY event_ref`,
      [a.org],
    );
    assert.deepEqual(
      rows.rows.map((x) => [x.event_ref, x.released]),
      [
        ["ev-u-1", true],
        ["ev-u-3", false],
      ],
    );
  },
);
