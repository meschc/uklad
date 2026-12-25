// Изменённый браузер удаляет товар с остатком или отдаёт его другому продавцу:
// сервер не принимает, ни целиком, ни правкой («Безопасность» на #406).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { SKIP, db, call, cabinetData, company, stocked } from "./deskStand.mjs";

const { splitRecords } = createRequire(import.meta.url)("../src/cabinet/records.js");

const card = (id, partnerId) => ({
  id,
  sku: id.toUpperCase(),
  name: `Товар ${id}`,
  barcode: "",
  ...(partnerId ? { partnerId } : {}),
});
const refused = (r) =>
  assert.deepEqual([r.status, r.json.error], [409, "product_history"], JSON.stringify(r.json));

async function start(email, ip) {
  const { a } = await company(email, ip);
  const base = cabinetData();
  const data = stocked({
    ...base,
    products: [card("box", "s1"), card("req", "s1"), card("old", "s1"), card("free", "s1")],
    boxes: [{ id: "b1", barcode: "UK-BOX-1", lines: [{ productId: "box", qty: 7 }] }],
    requests: [
      { id: "r1", productId: "req", qty: 1, status: "new" },
      { id: "r2", productId: "old", qty: 1, status: "cancelled" },
    ],
  });
  const full = (version, d) =>
    call("/api/cabinet/snapshot", { ...a, body: { version, format: 8, data: d } });
  assert.equal((await full(1, data)).status, 200);
  const ids = async () =>
    (await call("/api/cabinet/snapshot", a)).json.snapshot.data.products.map((p) => p.id);
  return { a, data, full, ids };
}
const without = (data, id) => data.products.filter((p) => p.id !== id);

test(
  "целиком: товар с остатком, заявкой и архивной историей остаётся",
  { skip: SKIP },
  async () => {
    const { a, data, full, ids } = await start("hist-a@sklad.ru", "10.0.7.1");
    // Заявка r2 ушла в архив: кабинет её больше не присылает и о ней не знает.
    await db.root.query(
      `UPDATE uklad.cabinet_records SET archived_at = now() WHERE org_id = $1 AND ref = 'r2'`,
      [a.org],
    );
    const live = { ...data, requests: [data.requests[0]] };
    const deleted = async () =>
      (
        await db.root.query(
          `SELECT count(*)::int AS n FROM uklad.audit_events
         WHERE org_id = $1 AND action = 'product.delete'`,
          [a.org],
        )
      ).rows[0].n;
    const before = await deleted();
    for (const id of ["box", "req", "old"])
      refused(await full(2, { ...live, products: without(live, id) }));
    const other = live.products.map((p) => (p.id === "old" ? card("old", "s2") : p));
    refused(await full(2, { ...live, products: other }));
    // Отказ откатил всё: каталог прежний, в журнале удаления нет.
    assert.deepEqual(await ids(), ["box", "req", "old", "free"]);
    assert.equal(await deleted(), before);
    // Товар без истории убирается, название меняется свободно.
    const renamed = without(live, "free").map((p) => ({ ...p, name: `${p.name}!` }));
    const ok = await full(2, { ...live, products: renamed });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.deepEqual(await ids(), ["box", "req", "old"]);
  },
);

test("правкой: то же самое, а снятый с полки товар удаляется", { skip: SKIP }, async () => {
  const { a, data, full, ids } = await start("hist-b@sklad.ru", "10.0.7.2");
  const placed = { ...data, placements: { free: { floorId: "f1", moduleId: "m1" } } };
  assert.equal((await full(2, placed)).status, 200);
  const doc = { ...splitRecords(placed).doc };
  delete doc.products;
  const change = (products, extra = {}) =>
    call("/api/cabinet/snapshot/changes", {
      ...a,
      body: { version: 3, format: 8, doc, slots: [], upsert: [], remove: [], products, ...extra },
    });
  refused(await change(without(data, "box")));
  refused(await change(without(data, "free")));
  const ok = await change(without(data, "free"), {
    doc: { ...doc, placements: { $rows: 0 } },
    slots: [{ w: "", d: "placements" }],
    remove: [{ w: "", d: "placements", ref: "free" }],
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(await ids(), ["box", "req", "old"]);
});
