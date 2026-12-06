/**
 * Коды «Честного знака» с приёмки (миграция 076, Кирилл 05.12: «на приёмке
 * честный знак тоже сканировать надо и добавлять в базу сразу»).
 *
 * Стол присылает в `recv_unit` полные коды (`marks`) товара с отметкой
 * «Нужен Честный знак» — по коду на штуку — и число штук без кода
 * (`unmarked`): их старший разбирает спорным «Нет кода ЧЗ». Сервер разбирает
 * коды заново и не верит разбору стола: GTIN кода — штрихкод этого товара,
 * криптохвост на месте, код не принят раньше и не повторён в пачке.
 *
 * Коды лежат строками в `uklad.marking_codes`, не в снимке (ADR 0009–0010):
 * полный код с криптохвостом — то, чем маркируют товар, поэтому наружу (в
 * кабинет, продавцу, в журнал операций) он не уходит, а в базе лежит
 * зашифрованным (миграция 077, `secretBox.js`): копия базы без ключа из
 * окружения криптохвостов не отдаёт. Код идентификации (`cis`, GTIN +
 * серийник, без хвоста) — открытым: он напечатан на упаковке цифрами, по
 * нему ищут повтор и посылку, а подделать знак без хвоста нельзя.
 */
/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
const { createSealer, subKey } = require("./secretBox");

const GS = "\u001d";
const MAX_MARK = 200;
// Кодов в одном скане: стол сканирует их по одному и отправляет пачками,
// больше — уже не скан, а загрузка, и запрос раздувается.
const MAX_MARKS = 500;
// Разделённый GS код: GTIN, серийник до 20 знаков, дальше ключ 91 и
// криптохвост 92 (подпись) или 93 (короткий хвост). Стол уже привёл запись
// сканера к настоящему GS (`parseMarkingCode` в браузере).
// eslint-disable-next-line no-control-regex
const MARK_RE = /^01(\d{14})21([\x21-\x7e]{1,20})((?:\x1d9[123][\x21-\x7e]{1,100}){1,3})$/;

/** Контрольная цифра GTIN/EAN по модулю 10 — как `isValidGtin` в браузере. */
function gtinOk(gtin) {
  if (!/^\d{8,14}$/.test(gtin)) return false;
  const d = gtin.split("").map(Number);
  const check = d.pop();
  const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * Полный код → `{ gtin, cis }` или `null`. Без криптохвоста (92 или 93) код
 * не принимаем: площадка такой не возьмёт, а штука уже легла бы как с кодом.
 */
function parseMark(full) {
  if (typeof full !== "string" || full.length > MAX_MARK) return null;
  const m = MARK_RE.exec(full);
  if (!m || !gtinOk(m[1])) return null;
  const tail = m[3].split(GS).filter(Boolean);
  if (!tail.some((f) => f.startsWith("92") || f.startsWith("93"))) return null;
  return { gtin: m[1], cis: `01${m[1]}21${m[2]}` };
}

/** Штрихкоды карточки, приведённые к GTIN-14: EAN-13 — с нулём впереди. */
function productGtins(product) {
  const all = [product.barcode, ...(Array.isArray(product.codes) ? product.codes : [])];
  const out = new Set();
  for (const c of all) {
    if (typeof c !== "string") continue;
    const s = c.trim();
    if (/^\d{8,14}$/.test(s) && gtinOk(s)) out.add(s.padStart(14, "0"));
  }
  return out;
}

const NONE = { cis: [], full: [], unmarked: 0 };

/**
 * Проверить коды скана приёмки. `taken` — коды, уже принятые компанией (из
 * таблицы и раньше в этой пачке), `Map` код → скан. `locked` — серверу нечем
 * шифровать коды (нет ключа): коды не принимаем вовсе, открытым текстом они
 * в базу не лягут. Ответ — `{ flag }` (отказ) или `{ cis, full, unmarked }`;
 * товар без отметки — пустые списки.
 */
function checkMarks(product, body, taken, locked = false) {
  const sent = body.marks !== undefined || body.unmarked !== undefined;
  // Товар без отметки и брак (его не продают) кодов не несут.
  if (!product.marked || body.defect === true) return sent ? { flag: "bad" } : NONE;
  const marks = body.marks ?? [];
  const unmarked = body.unmarked ?? 0;
  if (!Array.isArray(marks) || marks.length > MAX_MARKS) return { flag: "bad" };
  if (!Number.isInteger(unmarked) || unmarked < 0) return { flag: "bad" };
  if (marks.length + unmarked !== body.qty) return { flag: "mark" };
  if (locked && marks.length > 0) return { flag: "mark_key" };
  const gtins = productGtins(product);
  const cis = [];
  for (const full of marks) {
    const m = parseMark(full);
    if (!m || !gtins.has(m.gtin)) return { flag: "mark" };
    if (taken.has(m.cis) || cis.includes(m.cis)) return { flag: "mark_dup" };
    cis.push(m.cis);
  }
  return { cis, full: marks, unmarked };
}

/** Какие из присланных кодов компания уже приняла. Пачка без кодов в базу не ходит. */
async function takenMarks(c, ops) {
  const cis = [];
  for (const op of ops) {
    if (op.kind !== "recv_unit" || !Array.isArray(op.body?.marks)) continue;
    for (const full of op.body.marks) {
      const m = parseMark(full);
      if (m) cis.push(m.cis);
    }
  }
  if (cis.length === 0) return new Map();
  const r = await c.query(
    `SELECT cis, event_ref FROM uklad.marking_codes
     WHERE org_id = uklad.current_org() AND cis = ANY($1::text[]) AND released_at IS NULL`,
    [cis],
  );
  return new Map(r.rows.map((x) => [x.cis, x.event_ref]));
}

/**
 * Занятые коды по ходу пачки (`taken`: код → скан приёмки): принятый скан
 * занимает свои коды, отменённый (`recv_undo`) их отпускает — та же штука,
 * принятая заново в этой же пачке, не повтор.
 */
function noteMarks(taken, op, r) {
  if (!taken) return;
  if (r.marks) for (const cis of r.marks.cis) taken.set(cis, op.body.eventId);
  if (op.kind === "recv_undo") {
    for (const [cis, ev] of taken) if (ev === op.body.undoes) taken.delete(cis);
  }
}

/** Шифр кодов ЧЗ: свой ключ из `CONNECTOR_SECRET_KEY`. Нет ключа — `null`. */
function markSealer(secretKey) {
  return createSealer(subKey(secretKey, "marking-codes"));
}

/** Шифротекст привязан к компании и коду: в чужой строке не откроется. */
const markAad = (orgId, cis) => `marking:${orgId}:${cis}`;

/**
 * Полный код из строки таблицы — для передачи площадке (следующий шаг).
 * Чужая компания, чужой код или подменённый шифротекст — исключение.
 */
function openMark(sealer, orgId, row) {
  return sealer.open(row.full_code_sealed, markAad(orgId, row.cis));
}

/**
 * Записать коды принятых сканов и освободить коды отменённых (`recv_undo`):
 * иначе ту же штуку, принятую заново, не пустила бы проверка на повтор.
 * `results` — ответы `applyDeskOps`, в них `marks` от `applyRecvUnit`.
 * `seal` — `{ sealer, orgId }`: полный код пишется только шифротекстом.
 */
async function storeMarks(c, results, deskId, warehouseRef, seal = null) {
  const rows = [];
  const undone = [];
  for (const r of results) {
    if (r.status !== "applied") continue;
    if (r.op.kind === "recv_undo" && typeof r.op.body.undoes === "string") {
      undone.push(r.op.body.undoes);
    }
    if (!r.marks) continue;
    r.marks.cis.forEach((cis, i) =>
      rows.push({
        cis,
        code: r.marks.full[i],
        event: r.op.body.eventId,
        product: r.op.body.productId,
        box: r.op.body.boxId,
        staff: typeof r.staffRef === "string" ? r.staffRef.slice(0, 100) : null,
        at: r.op.body.at,
      }),
    );
  }
  // Скан, принятый и отменённый в одной пачке, кодов не занимает вовсе.
  const kept = rows.filter((x) => !undone.includes(x.event));
  if (undone.length > 0) {
    await c.query(
      `UPDATE uklad.marking_codes SET released_at = now()
       WHERE org_id = uklad.current_org() AND event_ref = ANY($1::text[])
         AND released_at IS NULL`,
      [undone],
    );
  }
  if (kept.length === 0) return;
  // Сюда без шифра коды не доходят (`checkMarks`, `mark_key`); дошли — это
  // ошибка, и пачка откатывается целиком, а не пишет код открытым.
  if (!seal?.sealer || !seal.orgId) throw new Error("marking codes: no sealer");
  const sealed = kept.map(({ code, ...x }) => ({
    ...x,
    code: seal.sealer.seal(code, markAad(seal.orgId, x.cis)).toString("base64"),
  }));
  // Обычная вставка, без ON CONFLICT: пачки компании идут по очереди (снимок
  // FOR UPDATE), повтор отсечён проверкой — конфликт здесь ошибка, а не
  // тихо потерянный код.
  await c.query(
    `INSERT INTO uklad.marking_codes (org_id, cis, full_code_sealed, event_ref, product_ref,
       box_ref, staff_ref, desk_id, warehouse_ref, received_at)
     SELECT uklad.current_org(), m.cis, decode(m.code, 'base64'), m.event, m.product, m.box, m.staff, $2, $3,
       to_timestamp(m.at / 1000.0)
     FROM jsonb_to_recordset($1::jsonb)
       AS m(cis text, code text, event text, product text, box text, staff text,
            at double precision)`,
    [JSON.stringify(sealed), deskId, warehouseRef],
  );
}

module.exports = {
  parseMark,
  checkMarks,
  takenMarks,
  noteMarks,
  storeMarks,
  markSealer,
  openMark,
  MAX_MARKS,
};
