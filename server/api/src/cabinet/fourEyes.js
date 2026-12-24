/**
 * Четыре глаза в записи кабинета: решения по спорному, которые двигают
 * товар, и своя оплата (поправки, ставка, отметки смены). Вынесено из
 * `snapshot.js` (06.12, рефакторинг по правилу «файл до ~800 строк»):
 * обе дороги записи — целиком и строками — зовут отсюда одни и те же
 * проверки, правило живёт в одном месте.
 */
/* global module */

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Есть ли в записи новое решение по спорному, подходящее под `match`:
 * строка `disputes` с решением, которое у той же строки на сервере другое
 * или отсутствует.
 */
async function newDecision(c, items, match) {
  const decided = items.filter(
    (i) =>
      i.d === "disputes" &&
      isObject(i.data) &&
      typeof i.data.resolution === "string" &&
      match(i.data),
  );
  if (decided.length === 0) return false;
  const { rows } = await c.query(
    `SELECT warehouse_ref AS w, ref, data->>'resolution' AS res FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND domain = 'disputes' AND ref = ANY($1::text[])`,
    [decided.map((i) => i.ref)],
  );
  const was = new Map(rows.map((r) => [`${r.w}\u0000${r.ref}`, r.res]));
  return decided.some((i) => was.get(`${i.w}\u0000${i.ref}`) !== i.data.resolution);
}

/**
 * Права на решения в записи кабинета: правка учёта по инвентаризации —
 * `goods.decide` (миграция 024), списание — `goods.writeoff`, начальник
 * склада (миграция 030, Кирилл 13.11).
 */
async function decisionsForbidden(c, ctx, items) {
  const inventory = (d) => d.kind === "inventory_short" || d.kind === "inventory_over";
  if (!ctx.can("goods.decide") && (await newDecision(c, items, inventory))) return true;
  const writeOff = (d) => d.resolution === "written_off";
  if (!ctx.can("goods.writeoff") && (await newDecision(c, items, writeOff))) return true;
  return selfDecision(c, ctx, items);
}

/**
 * Карточка сотрудника этого участника (`members.staff_ref`) и жива ли она.
 * Привязывает её другой человек — себе нельзя (`team:self`). Карточку удалили
 * — привязки всё равно что нет: иначе хватило бы удалить свою и завести новую.
 */
async function myCard(c, ctx) {
  const { rows } = await c.query(
    `SELECT m.staff_ref AS ref,
            EXISTS (SELECT 1 FROM uklad.staff s
                    WHERE s.org_id = m.org_id AND s.ref = m.staff_ref AND s.deleted_at IS NULL)
            OR EXISTS (SELECT 1 FROM uklad.warehouses w
                       WHERE w.org_id = m.org_id AND w.deleted_at IS NULL AND NOT w.staff_rows
                         AND w.card->'staff' @> jsonb_build_array(
                               jsonb_build_object('id', m.staff_ref))) AS live
     FROM uklad.members m WHERE m.id = $1`,
    [ctx.memberId],
  );
  return rows[0] ?? { ref: null, live: false };
}

/** Решение, которое само меняет остаток (`changesStock` в `lib/disputes.ts`). */
const WRITES_OFF = new Set([
  "shortage",
  "not_packable",
  "no_mark",
  "receive_overage",
  "inventory_short",
]);
const MOVES_GOODS = (d) =>
  (d.resolution === "written_off" && WRITES_OFF.has(d.kind)) ||
  (d.resolution === "accepted" && d.kind === "inventory_over");

/**
 * Четыре глаза в кабинете — те же, что у стола (`deskShip.js`, `desks.js`):
 * списание и оприходование решает не тот, кто завёл спорное. Кто решает —
 * участник по своей карточке сотрудника (`members.staff_ref`), а не строка
 * `resolvedBy` из браузера: в ней — только «manager» или своя карточка, чужой
 * быть не может. Кто завёл — из базы, а не из записи.
 *
 * Руководитель без живой карточки таких решений не принимает вовсе: своё
 * спорное, заведённое за столом, сервер от чужого не отличит («Безопасность»
 * 24.12). Владельца это не касается.
 */
async function selfDecision(c, ctx, items) {
  const decided = items.filter(
    (i) => i.d === "disputes" && isObject(i.data) && MOVES_GOODS(i.data),
  );
  if (decided.length === 0) return false;
  const { rows } = await c.query(
    `SELECT warehouse_ref AS w, ref, data->>'resolution' AS res, data->>'raisedBy' AS raised
     FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND domain = 'disputes' AND ref = ANY($1::text[])`,
    [decided.map((i) => i.ref)],
  );
  const was = new Map(rows.map((r) => [`${r.w}\u0000${r.ref}`, r]));
  const fresh = decided.filter((i) => was.get(`${i.w}\u0000${i.ref}`)?.res !== i.data.resolution);
  if (fresh.length === 0) return false;
  const { ref: own, live } = await myCard(c, ctx);
  if (!live && !ctx.can("org.manage")) return true;
  return fresh.some((i) => {
    const by = i.data.resolvedBy;
    if (by !== "manager" && (own === null || by !== own)) return true;
    // Новое спорное сразу решённым кабинет не заводит: решать нечего.
    const raised = was.get(`${i.w}\u0000${i.ref}`)?.raised;
    if (raised === undefined) return true;
    return own !== null && raised === own;
  });
}

/** То, что в поправке оплаты значит деньги или часы; порядок ключей jsonb не важен. */
const payFacts = (d) =>
  isObject(d)
    ? JSON.stringify([d.staffId, d.kind, d.amount, d.minutes ?? null, d.at, d.reason])
    : null;

/** Отметки, из которых складываются оплачиваемые часы (`paidHours.ts`). */
const SHIFT_MARKS = new Set([
  "shift_start",
  "shift_end",
  "break_start",
  "break_end",
  "idle_start",
  "idle_end",
]);
/** То, что в записи журнала смен значит часы: чья, какая и когда. */
const markFacts = (d) => (isObject(d) ? JSON.stringify([d.staffId, d.type, d.at]) : null);

/**
 * Своё действие — только «сейчас»: после #384 последнее действие решает,
 * докуда оплачена забытая смена, а действия рядом сшивают её разрывы.
 * Скан задним числом во вчерашнюю смену — это часы («Безопасность» 06.12).
 */
const OWN_ACTION_SKEW_MS = 10 * 60_000;
const justNow = (at) => typeof at === "number" && Math.abs(at - Date.now()) <= OWN_ACTION_SKEW_MS;

/**
 * Свои строки, которые правкой кабинета не меняют. Поправку оплаты себе не
 * заводят вовсе; запись журнала смен свою новую можно (действие в кабинете —
 * скан, снятие с полки, и только с временем «сейчас», `justNow`), а отметку смены — только со стола своим бейджем
 * (`deskOps.js`, «Безопасность» 06.12): иначе «вчера работал 14 ч» дописывается
 * задним числом. Уже лежащую свою строку не меняют и не удаляют.
 */
const OWN_ROWS = {
  payAdjustments: { facts: payFacts, fresh: () => true },
  staffEvents: { facts: markFacts, fresh: (d) => SHIFT_MARKS.has(d.type) || !justNow(d.at) },
};

/**
 * Чья оплата для этого участника «своя» — проверка по id сотрудника.
 *
 * - Карточка привязана (`myCard`) — своя только она.
 * - Владелец без карточки — своей оплаты нет: смен он не ведёт.
 * - Руководитель без карточки — «своей» считается любая: кто из сотрудников
 *   он сам, сервер не знает, и запрет обходился бы тем, что карточку не
 *   привязали (узел `l-pay-self-guard`).
 */
async function ownPay(c, ctx) {
  const { ref, live } = await myCard(c, ctx);
  if (ctx.can("org.manage")) return ref === null ? null : (id) => id === ref;
  return live ? (id) => id === ref : (id) => typeof id === "string";
}

/**
 * Четыре глаза в оплате (Кирилл 06.12, поправка часов): свою оплату не
 * правит никто — ни поправку часов, ни премию, ни удержание, ни отметки
 * своей смены: ни добавить, ни изменить, ни удалить. Кто правит — участник
 * по своей карточке сотрудника (`members.staff_ref`), как у списания
 * (`selfDecision`); чья строка — и по присланному, и по базе. Кто без
 * карточки — `ownPay`.
 */
async function selfPay(c, ctx, items, remove = []) {
  const doms = Object.keys(OWN_ROWS);
  const sent = items.filter((i) => doms.includes(i.d) && isObject(i.data));
  const gone = remove.filter((r) => isObject(r) && doms.includes(r.d));
  if (sent.length === 0 && gone.length === 0) return false;
  const isOwn = await ownPay(c, ctx);
  if (!isOwn) return false;
  const { rows } = await c.query(
    `SELECT warehouse_ref AS w, domain AS d, ref, data FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND domain = ANY($1::text[]) AND ref = ANY($2::text[])`,
    [doms, [...sent, ...gone].map((i) => i.ref)],
  );
  const key = (i) => `${i.w}\u0000${i.d}\u0000${i.ref}`;
  const was = new Map(rows.map((r) => [key(r), r.data]));
  const before = (i) => was.get(key(i));
  const touched = sent.some((i) => {
    const rule = OWN_ROWS[i.d];
    const b = before(i);
    if (rule.facts(b) === rule.facts(i.data)) return false;
    if (b === undefined) return isOwn(i.data.staffId) && rule.fresh(i.data);
    return isOwn(i.data.staffId) || isOwn(b?.staffId);
  });
  return touched || gone.some((r) => isOwn(before(r)?.staffId));
}

/**
 * То же для записи снимка целиком: удалённая — та своя живая строка в базе,
 * которой нет в присланном списке (список прислан — его слот есть). Плюс
 * своя ставка в карточке сотрудника (`selfRate`).
 */
async function selfPayFull(c, ctx, split, doc) {
  if (await selfPay(c, ctx, split.items)) return true;
  if (await selfRate(c, ctx, doc)) return true;
  const doms = Object.keys(OWN_ROWS).filter((d) => split.slots.some((s) => s.d === d));
  if (doms.length === 0) return false;
  const isOwn = await ownPay(c, ctx);
  if (!isOwn) return false;
  const { rows } = await c.query(
    `SELECT warehouse_ref AS w, domain AS d, ref, data->>'staffId' AS staff
     FROM uklad.cabinet_records
     WHERE org_id = uklad.current_org() AND domain = ANY($1::text[])
       AND deleted_at IS NULL AND archived_at IS NULL`,
    [doms],
  );
  const key = (i) => `${i.w}\u0000${i.d}\u0000${i.ref}`;
  const sent = new Set(split.items.filter((i) => doms.includes(i.d)).map(key));
  return rows.some((r) => isOwn(r.staff) && !sent.has(key(r)));
}

/** Ставка карточки: число больше нуля, остальное — «ставки нет». */
const rateOf = (card) =>
  isObject(card) && typeof card.hourlyRate === "number" && card.hourlyRate > 0
    ? card.hourlyRate
    : null;

/**
 * Своя ставка («Безопасность» 06.12): руководитель, поднявший ставку в своей
 * карточке, поднял бы сумму за все свои часы без всякой поправки. Ставку
 * своей карточки (`members.staff_ref`) на любом складе документа меняет
 * только другой человек. Сравниваем с базой: строки `uklad.staff` и
 * сотрудники, ещё лежащие в карточке склада.
 */
async function selfRate(c, ctx, doc) {
  if (!isObject(doc)) return false;
  const whs = [doc.warehouse, ...(Array.isArray(doc.otherWarehouses) ? doc.otherWarehouses : [])];
  const isOwn = await ownPay(c, ctx);
  if (!isOwn) return false;
  const sent = [];
  for (const w of whs) {
    if (!isObject(w) || !Array.isArray(w.staff)) continue;
    for (const m of w.staff) {
      if (isObject(m) && isOwn(m.id)) sent.push([w.id, m.id, rateOf(m)]);
    }
  }
  if (sent.length === 0) return false;
  const { rows } = await c.query(
    `SELECT s.warehouse_ref AS w, s.ref, s.card FROM uklad.staff s
     WHERE s.org_id = uklad.current_org() AND s.ref = ANY($1::text[]) AND s.deleted_at IS NULL
     UNION ALL
     SELECT w.ref, e->>'id', e FROM uklad.warehouses w,
            jsonb_array_elements(CASE jsonb_typeof(w.card->'staff')
              WHEN 'array' THEN w.card->'staff' ELSE '[]' END) e
     WHERE w.org_id = uklad.current_org() AND w.deleted_at IS NULL AND NOT w.staff_rows
       AND e->>'id' = ANY($1::text[])`,
    [sent.map(([, id]) => id)],
  );
  const was = new Map(rows.map((r) => [`${r.w}\u0000${r.ref}`, rateOf(r.card)]));
  return sent.some(([w, id, rate]) => (was.get(`${w}\u0000${id}`) ?? null) !== rate);
}

module.exports = { decisionsForbidden, selfPay, selfPayFull, selfRate };
