// Кабинет стирает короб с товаром или рисует лишнее: сервер не принимает, ни
// правкой, ни целиком («Сломать Уклад» 24.12: короб с 7 штуками стёрся с 200).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { SKIP, db, call, cabinetData, company, stocked } from "./deskStand.mjs";

const { splitRecords } = createRequire(import.meta.url)("../src/cabinet/records.js");
const at = "/api/cabinet/snapshot/changes";
const line = (qty) => [{ productId: "pr1", qty }];

test("запись кабинета: товар не стереть и не нарисовать", { skip: SKIP }, async () => {
  const { a } = await company("bal-a@sklad.ru", "10.0.6.1");
  const boxes = [
    { id: "b1", barcode: "UK-BOX-1", lines: line(7) },
    { id: "b2", barcode: "UK-BOX-2", lines: [] },
  ];
  const data = stocked({ ...cabinetData(), boxes });
  const full = (version, d) =>
    call("/api/cabinet/snapshot", { ...a, body: { version, format: 8, data: d } });
  assert.equal((await full(1, data)).status, 200);
  const w = data.warehouse.id;
  const count = async () =>
    (await call("/api/cabinet/snapshot", a)).json.snapshot.data.boxes.map((b) => [
      b.id,
      b.lines.reduce((n, l) => n + l.qty, 0),
    ]);
  /** Правка «только изменённое» поверх документа из базы. */
  const changes = (version, { upsert = [], remove = [], boxes: n = 2, events: e = 1 }) => {
    const doc = { ...splitRecords(data).doc };
    delete doc.products;
    doc.boxes = { $rows: n };
    doc.receivingEvents = { $rows: e };
    const row = (d) => (x, pos) => ({ w, d, ref: x.id, pos, data: x });
    return call(at, {
      ...a,
      body: {
        version,
        format: 8,
        doc,
        slots: ["boxes", "receivingEvents"].map((d) => ({ w, d })),
        upsert: [
          ...upsert.map(row("boxes")),
          ...(e > 1 ? [row("receivingEvents")({ id: "e2", productId: "pr1", qty: 2 }, 1)] : []),
        ],
        remove: remove.map((ref) => ({ w, d: "boxes", ref })),
      },
    });
  };
  const refused = (r) => assert.deepEqual([r.status, r.json.error], [409, "stock_mismatch"]);

  // Целиком: короба нет; короб лишний; ввод остатка больше, чем легло в тару.
  refused(await full(2, { ...data, boxes: [boxes[1]] }));
  refused(await full(2, { ...data, boxes: [{ ...boxes[0], lines: line(8) }, boxes[1]] }));
  const opening = { ...data.receivingEvents[0], id: "e-new", qty: 5 };
  refused(await full(2, { ...data, receivingEvents: [...data.receivingEvents, opening] }));
  // Короб «убрали» выдуманной отменой приёмки: книга сходится, товара нет.
  const undo = { ...opening, qty: 7, opening: undefined, undoes: "нет такой" };
  refused(
    await full(2, {
      ...data,
      boxes: [{ ...boxes[0], lines: [] }, boxes[1]],
      receivingEvents: [...data.receivingEvents, undo],
    }),
  );
  // Правкой: то же самое.
  const probe = await changes(2, { remove: ["b1"], boxes: 1 });
  refused(probe);
  refused(await changes(2, { upsert: [{ ...boxes[0], lines: line(8) }] }));
  assert.deepEqual(await count(), [
    ["b1", 7],
    ["b2", 0],
  ]);
  // Отказ не оставил следа: ни движений, ни строки «ввод остатков».
  const trail = await db.root.query(
    `SELECT count(*)::int AS n FROM uklad.stock_moves WHERE org_id = $1 AND snapshot_version > 2`,
    [a.org],
  );
  assert.equal(trail.rows[0].n, 0);
  const journal = await db.root.query(
    `SELECT count(*)::int AS n FROM uklad.audit_events
     WHERE org_id = $1 AND action = 'stock.opening' AND target = 'e-new'`,
    [a.org],
  );
  assert.equal(journal.rows[0].n, 0);

  // Переложили и приняли ещё две — принимает.
  const moved = await changes(2, {
    upsert: [
      { ...boxes[0], lines: line(4) },
      { ...boxes[1], lines: line(5) },
    ],
    events: 2,
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.deepEqual(await count(), [
    ["b1", 4],
    ["b2", 5],
  ]);
});

test(
  "запись кабинета: архивная запись из старой копии — не новый товар",
  { skip: SKIP },
  async () => {
    const { a } = await company("bal-b@sklad.ru", "10.0.6.2");
    const data = stocked({
      ...cabinetData(),
      boxes: [{ id: "b1", barcode: "UK-BOX-1", lines: line(2) }],
      outboundBoxes: [{ id: "o1", code: "UK-OUT-1", lines: line(3), requestIds: [] }],
    });
    const full = (version, d) =>
      call("/api/cabinet/snapshot", { ...a, body: { version, format: 8, data: d } });
    assert.equal((await full(1, data)).status, 200);
    await db.root.query(
      `UPDATE uklad.cabinet_records SET archived_at = now() WHERE org_id = $1 AND ref = 'o1'`,
      [a.org],
    );
    assert.equal((await full(2, data)).status, 200);
  },
);
