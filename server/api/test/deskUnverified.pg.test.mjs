// Бейдж истёк, пока стол был без связи: очередь уходит на настоящий сервер.
// Работа видна старшему, повтор ключа её не задваивает, товар и журнал целы.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SKIP,
  db,
  call,
  cabinetData,
  company,
  makeDesk,
  ops,
  serverEvents,
  stocked,
} from "./deskStand.mjs";

test(
  "истёкший бейдж: сборка без связи — в «Спорное», повтор не задвоен",
  { skip: SKIP },
  async () => {
    const { a, ivan } = await company("ops-unv@sklad.ru", "10.0.5.77");
    const cell = { floorId: "f1", moduleId: "m1", shelfIndex: 0, cellIndex: 0 };
    const boxes = [
      { id: "b1", barcode: "UK-BOX-1", address: cell, lines: [{ productId: "pr1", qty: 9 }] },
      { id: "t1", barcode: "UK-BOX-2", lines: [] },
    ];
    const data = {
      ...cabinetData(),
      boxes,
      disputes: [],
      requests: [{ id: "r1", productId: "pr1", qty: 9, status: "new" }],
    };
    const saved = await call("/api/cabinet/snapshot", {
      ...a,
      body: { version: 1, format: 8, data: stocked(data) },
    });
    assert.equal(saved.status, 200);
    const desk = await makeDesk(a, "dev-pick");
    await call("/api/cabinet/badges/check", { desk, body: { code: ivan } });
    await db.root.query(
      `UPDATE auth.desk_sessions SET staff_since = now() - interval '13 hours',
       staff_until = now() - interval '1 hour' WHERE org_id = $1`,
      [a.org],
    );
    const at = Date.now() - 6 * 3_600_000;
    const queue = Array.from({ length: 12 }, (_, i) => ({
      key: `key-unv-${100 + i}`,
      kind: "pick_unit",
      body: {
        eventId: `ev-unv-${i}`,
        staffId: "stf-ivan",
        at: at + i,
        requestId: "r1",
        productId: "pr1",
        toteId: "t1",
        cell,
      },
    }));
    const r = await ops(desk, queue);
    assert.ok(r.json.results.every((x) => x.status === "flagged" && x.reason === "nobody"));
    assert.ok((await ops(desk, queue)).json.results.every((x) => x.duplicate));

    const { snap } = await serverEvents("ops-unv@sklad.ru", a.org);
    const { id, ...row } = snap.data.disputes[0];
    assert.equal(snap.data.disputes.length, 1);
    assert.equal(id, "rej-key-unv-100");
    assert.deepEqual(row, {
      kind: "op_rejected",
      opKind: "pick_unit",
      opReason: "nobody",
      raisedBy: "desk",
      raisedAt: at,
      deskRef: "dev-pick",
      claimedBy: "stf-ivan",
      productId: "pr1",
      boxId: "t1",
      qty: 12,
    });
    assert.deepEqual(
      snap.data.boxes.map((b) => b.lines),
      boxes.map((b) => b.lines),
    );
    const moves = await db.root.query(
      `SELECT count(*)::int AS n FROM uklad.stock_moves WHERE org_id = $1 AND desk_id IS NOT NULL`,
      [a.org],
    );
    assert.equal(moves.rows[0].n, 0);
  },
);
