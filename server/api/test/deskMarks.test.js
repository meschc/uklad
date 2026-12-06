/**
 * Коды «Честного знака» на приёмке (`deskMarks.js`, `applyRecvUnit`). Ошибка
 * здесь — чужой или повторный код, принятый как настоящий (площадка
 * откажет в отгрузке), или штука без кода, ушедшая в сборку.
 */
/* global require, Buffer */
/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const {
  parseMark,
  checkMarks,
  storeMarks,
  markSealer,
  openMark,
} = require("../src/cabinet/deskMarks");
const { applyRecvUnit, applyRecvUndo } = require("../src/cabinet/deskReceive");
const { heldQty } = require("../src/cabinet/overageHold");

const GS = "\u001d";
const EAN = "4601234567893";
const mark = (serial, ean = EAN) => `010${ean}21${serial}${GS}91EE07${GS}92${"A".repeat(44)}`;
const AT = 1_800_000_000_000;

const data = () => ({
  products: [
    { id: "p1", barcode: EAN, marked: true },
    { id: "p2", barcode: "4607654321015" },
  ],
  boxes: [{ id: "b1", barcode: "UK-BOX-1", lines: [] }],
  expectedShipments: [],
  receivingEvents: [],
  requests: [],
  disputes: [],
});
const unit = (over = {}) => ({
  eventId: "rv-1",
  at: AT,
  productId: "p1",
  qty: 2,
  boxId: "b1",
  marks: [mark("ABCDEFGHIJKL1"), mark("ABCDEFGHIJKL2")],
  ...over,
});

test("код ЧЗ: GTIN, серийник, криптохвост; без хвоста и с битым GTIN — нет", () => {
  assert.deepEqual(parseMark(mark("ABCDEFGHIJKL1")), {
    gtin: `0${EAN}`,
    cis: `010${EAN}21ABCDEFGHIJKL1`,
  });
  // Короткий хвост 93 (молоко, вода) — тоже код.
  assert.ok(parseMark(`010${EAN}21ABC123${GS}93dGVz`));
  for (const bad of [
    `010${EAN}21ABCDEFGHIJKL1${GS}91EE07`, // без криптохвоста
    `010460123456789021ABCDEFGHIJKL1${GS}92${"A".repeat(44)}`, // контрольная цифра
    `010${EAN}21ABCDEFGHIJKL1`, // только код идентификации
    "UK-BOX-1",
    mark("A".repeat(21)), // серийник длиннее 20
    `010${EAN}21АБВ${GS}92xx`, // не ASCII
    null,
  ]) {
    assert.equal(parseMark(bad), null, String(bad));
  }
});

test("скан приёмки: код на каждую штуку — в ответ, для записи в таблицу", () => {
  const r = applyRecvUnit(data(), unit(), "stf-ivan", { marksTaken: new Map() });
  assert.equal(r.flag, undefined);
  assert.deepEqual(r.marks.cis, [`010${EAN}21ABCDEFGHIJKL1`, `010${EAN}21ABCDEFGHIJKL2`]);
  assert.deepEqual(r.data.boxes[0].lines, [{ productId: "p1", qty: 2 }]);
  // В снимок коды не попадают: только строками в таблицу.
  assert.equal(JSON.stringify(r.data).includes("ABCDEFGHIJKL1"), false);
});

test("скан приёмки: чужой GTIN, повтор, не та сумма — отказ", () => {
  const taken = new Map([[`010${EAN}21ABCDEFGHIJKL1`, "rv-0"]]);
  assert.equal(applyRecvUnit(data(), unit(), "stf-ivan", { marksTaken: taken }).flag, "mark_dup");
  const twice = unit({ marks: [mark("ABCDEFGHIJKL1"), mark("ABCDEFGHIJKL1")] });
  assert.equal(applyRecvUnit(data(), twice, "stf-ivan", {}).flag, "mark_dup");
  const foreign = unit({ marks: [mark("X1", "4607654321015"), mark("X2")] });
  assert.equal(applyRecvUnit(data(), foreign, "stf-ivan", {}).flag, "mark");
  assert.equal(applyRecvUnit(data(), unit({ qty: 3 }), "stf-ivan", {}).flag, "mark");
  // Товар с отметкой без кодов вовсе — не принят молча как с кодами.
  assert.equal(applyRecvUnit(data(), unit({ marks: undefined }), "stf-ivan", {}).flag, "mark");
  // Товар без отметки с кодами и брак с кодами — мусор.
  assert.equal(applyRecvUnit(data(), unit({ productId: "p2" }), "stf-ivan", {}).flag, "bad");
  assert.equal(applyRecvUnit(data(), unit({ defect: true }), "stf-ivan", {}).flag, "bad");
  // Карточка без штрихкода: сверить не с чем — код не принимаем.
  const noEan = data();
  noEan.products[0].barcode = "";
  assert.equal(applyRecvUnit(noEan, unit(), "stf-ivan", {}).flag, "mark");
  // Больше 500 кодов в одном скане — не скан, а загрузка.
  const many = Array.from({ length: 501 }, (_, i) => mark(`S${i}`));
  assert.equal(
    checkMarks({ marked: true, barcode: EAN }, { qty: 501, marks: many }, new Map()).flag,
    "bad",
  );
  assert.equal(
    checkMarks({ marked: true, barcode: EAN }, { qty: 1, marks: "x" }, new Map()).flag,
    "bad",
  );
});

test("нет кода: спорное «Нет кода ЧЗ» старшему, штука в карантине, а не брак", () => {
  const r = applyRecvUnit(data(), unit({ qty: 3, unmarked: 1 }), "stf-ivan", {});
  assert.equal(r.flag, undefined);
  assert.equal(r.marks.cis.length, 2);
  assert.deepEqual(r.data.disputes, [
    {
      id: "nom-rv-1",
      kind: "no_mark",
      boxId: "b1",
      toteCode: "UK-BOX-1",
      productId: "p1",
      qty: 1,
      raisedBy: "stf-ivan",
      raisedAt: AT,
    },
  ]);
  assert.equal(heldQty(r.data.disputes, "b1", "p1"), 1);
  // Всё без кода: кодов в ответе нет, все штуки в спорном.
  const none = applyRecvUnit(data(), unit({ marks: [], unmarked: 2 }), "stf-ivan", {});
  assert.equal(none.marks, undefined);
  assert.equal(none.data.disputes[0].qty, 2);
  // Отменить скан, по которому старший не решил, нельзя — к старшему.
  const undo = applyRecvUndo(r.data, { eventId: "rv-2", undoes: "rv-1", at: AT + 1 }, "stf-ivan");
  assert.equal(undo.flag, "disputed");
});

const SEAL = { sealer: markSealer(randomBytes(32)), orgId: "org-1" };

test("запись кодов: принятые — вставкой, отменённый скан освобождает свои", async () => {
  const calls = [];
  const c = { query: async (sql, args) => calls.push({ sql, args }) };
  await storeMarks(
    c,
    [
      {
        op: { kind: "recv_unit", body: { eventId: "rv-1", productId: "p1", boxId: "b1", at: AT } },
        status: "applied",
        staffRef: "stf-ivan",
        marks: { cis: ["c1"], full: ["f1"], unmarked: 0 },
      },
      {
        op: { kind: "recv_unit", body: { eventId: "rv-3" } },
        status: "flagged",
        marks: { cis: ["c3"], full: ["f3"], unmarked: 0 },
      },
      { op: { kind: "recv_undo", body: { undoes: "rv-0" } }, status: "applied" },
    ],
    "desk-1",
    "wh-1",
    SEAL,
  );
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /UPDATE uklad\.marking_codes SET released_at/);
  assert.deepEqual(calls[0].args, [["rv-0"]]);
  assert.match(calls[1].sql, /INSERT INTO uklad\.marking_codes/);
  const [row] = JSON.parse(calls[1].args[0]);
  const { code, ...rest } = row;
  assert.deepEqual(rest, {
    cis: "c1",
    event: "rv-1",
    product: "p1",
    box: "b1",
    staff: "stf-ivan",
    at: AT,
  });
  // Полный код уходит в базу только шифротекстом.
  assert.notEqual(code, "f1");
  const blob = Buffer.from(code, "base64");
  assert.equal(openMark(SEAL.sealer, "org-1", { cis: "c1", full_code_sealed: blob }), "f1");
  // Пачка без кодов и без отмен в базу не ходит.
  calls.length = 0;
  await storeMarks(c, [], "desk-1", null);
  assert.equal(calls.length, 0);
});

test("без ключа шифрования коды не принимаются и открытым не пишутся", async () => {
  assert.equal(markSealer(null), null);
  assert.equal(markSealer(Buffer.alloc(16)), null);
  // Скан с кодами — отказ `mark_key`; без кодов («нет кода») — как обычно.
  const locked = { marksTaken: new Map(), marksLocked: true };
  assert.equal(applyRecvUnit(data(), unit(), "stf-ivan", locked).flag, "mark_key");
  const none = applyRecvUnit(data(), unit({ marks: [], unmarked: 2 }), "stf-ivan", locked);
  assert.equal(none.flag, undefined);
  assert.equal(checkMarks(data().products[0], unit(), new Map(), true).flag, "mark_key");
  // Дошли коды до записи без шифра — исключение, пачка откатывается.
  const c = { query: async () => {} };
  const res = [
    {
      op: { kind: "recv_unit", body: { eventId: "rv-1", productId: "p1", boxId: "b1", at: AT } },
      status: "applied",
      marks: { cis: ["c1"], full: ["f1"], unmarked: 0 },
    },
  ];
  await assert.rejects(storeMarks(c, res, "desk-1", null, null), /no sealer/);
  // Шифр другого ключа и шифротекст чужой компании не открываются.
  const blob = SEAL.sealer.seal("f1", "marking:org-1:c1");
  assert.throws(() => openMark(SEAL.sealer, "org-2", { cis: "c1", full_code_sealed: blob }));
  assert.throws(() =>
    openMark(markSealer(randomBytes(32)), "org-1", { cis: "c1", full_code_sealed: blob }),
  );
});
