/**
 * Операции стола (миграция 015): вместо целого снимка стол шлёт факты.
 *
 * Каждая операция несёт свой ключ повтора. Сервер применяет её к текущему
 * снимку сам, поэтому:
 *   · повтор после обрыва связи не задваивает работу — тот же ключ отвечает
 *     `duplicate`;
 *   · правка руководителя в это же время не отбрасывает работу стола: версии
 *     снимка стол не знает и не должен знать;
 *   · кто сделал, решает сервер (`auth.desk_staff`), а не стол.
 *
 * Физический факт не отклоняется, а помечается (`flagged` с причиной): он
 * хранится в журнале операций, но в снимок не идёт. Отказ всем запросом
 * (400) — только для того, что не похоже на операцию вовсе.
 *
 * Здесь отметки смены, упаковка (`deskPack.js`), сборка и её отмена (`deskPick.js`),
 * приёмка (`deskReceive.js`) и инвентаризация (`deskInventory.js`).
 */

/* global module, require, Buffer, process */
"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

const { applyPackEvent, applyPackDone } = require("./deskPack");
const { withRejected, withUnverified } = require("./deskRejected");
const { applyToteMerge, applyToteMove } = require("./deskMerge");
const {
  applyPickUnit,
  applyPickDone,
  applyPickUndo,
  applyPickMissing,
  applyCancelPutBack,
} = require("./deskPick");
const {
  applyRecvUnit,
  applyRecvUndo,
  applyRecvOpen,
  applyRecvPlace,
  applyRecvAttach,
  applyRecvClose,
  applyRecvCargo,
  applyRecvTote,
  cargoMade,
  toteMade,
} = require("./deskReceive");
const { applyShipRun, applyDisputeResolve } = require("./deskShip");
const { applyInvCount, applyInvCell } = require("./deskInventory");
const { applySortClose, applySortPlace, applySortUndo } = require("./deskSort");
const { applyTaskTake, applyTaskDone } = require("./deskTasks");
const { GOODS_DECIDE, may } = require("./deskPerms");
const { cacheKey, rowsOf } = require("./deskCache");
const { takenMarks, noteMarks, storeMarks } = require("./deskMarks");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const SHIFT_TYPES = new Set([
  "shift_start",
  "shift_end",
  "break_start",
  "break_end",
  "idle_start",
  "idle_end",
]);
const PACK_KINDS = new Set(["pack_event", "pack_done", "pack_merge"]);
const PICK_KINDS = new Set(["pick_unit", "pick_done", "pick_undo", "pick_missing"]);
const RECV_KINDS = new Set([
  "recv_open",
  "recv_unit",
  "recv_place",
  "recv_attach",
  "recv_close",
  "recv_cargo",
  "recv_tote",
  "recv_undo",
]);
const SHIP_KINDS = new Set([
  "ship_run",
  "dispute_resolve",
  "sort_place",
  "sort_undo",
  "sort_close",
]);
const INV_KINDS = new Set(["inv_count", "inv_cell"]);
/**
 * Работы склада (`deskTasks.js`): право зависит от вида работы, поэтому его
 * проверяет сама операция, а не общий список `OP_PERM`. Процесса у работы нет:
 * маркировку берут с любого стола.
 */
const TASK_KINDS = new Set(["task_take", "task_done"]);
/** Действия старшего: право решать по товару, только того, кто сейчас за столом. */
const SENIOR_KINDS = new Set(["pack_move", "cancel_putback"]);
const NOW_ONLY = new Set(["dispute_resolve", ...SENIOR_KINDS]);
/** Какое право роли нужно операции (миграция 024). */
const OP_PERM = new Map([
  ...[...PACK_KINDS].map((k) => [k, "packing.do"]),
  ...[...PICK_KINDS].map((k) => [k, "picking.do"]),
  ...[...RECV_KINDS].map((k) => [k, "receiving.do"]),
  ["ship_run", "shipping.do"],
  // Сортировка — часть отгрузки: отдельного права у роли нет.
  ["sort_place", "shipping.do"],
  ["sort_undo", "shipping.do"],
  ["sort_close", "shipping.do"],
  ["dispute_resolve", GOODS_DECIDE],
  // Тару перекладывает старший с любого стола: процесса у действия нет.
  ...[...SENIOR_KINDS].map((k) => [k, GOODS_DECIDE]),
  ["inv_count", "inventory.count"],
  ["inv_cell", "inventory.count"],
]);
/**
 * Процесс, в котором операция законна (смена процесса — `deskSwitch.js`):
 * работу другого процесса, даже разрешённого ролью, стол шлёт только после
 * перехода, подтверждённого старшим. Решение старшего и отметки смены — в
 * любом процессе.
 */
const OP_STATION = new Map([
  ...[...PACK_KINDS].map((k) => [k, "pack"]),
  ...[...PICK_KINDS].map((k) => [k, "picking"]),
  ...[...RECV_KINDS].map((k) => [k, "receiving"]),
  ["ship_run", "shipping"],
  ["sort_place", "sorting"],
  ["sort_undo", "sorting"],
  ["sort_close", "sorting"],
  ["inv_count", "inventory"],
  ["inv_cell", "inventory"],
]);
/** Работа с товаром: правка снимка проходит сверку остатков. */
const WORK = new Map([
  ["pack_event", applyPackEvent],
  ["pack_done", applyPackDone],
  ["pack_merge", applyToteMerge],
  ["pack_move", applyToteMove],
  ["pick_unit", applyPickUnit],
  ["pick_done", applyPickDone],
  ["pick_undo", applyPickUndo],
  ["pick_missing", applyPickMissing],
  ["recv_open", applyRecvOpen],
  ["recv_unit", applyRecvUnit],
  ["recv_undo", applyRecvUndo],
  ["recv_place", applyRecvPlace],
  ["recv_attach", applyRecvAttach],
  ["recv_close", applyRecvClose],
  ["recv_cargo", applyRecvCargo],
  ["recv_tote", applyRecvTote],
  ["ship_run", applyShipRun],
  ["sort_place", applySortPlace],
  ["sort_undo", applySortUndo],
  ["sort_close", applySortClose],
  ["dispute_resolve", applyDisputeResolve],
  ["cancel_putback", applyCancelPutBack],
  ["inv_count", applyInvCount],
  ["inv_cell", applyInvCell],
  ["task_take", applyTaskTake],
  ["task_done", applyTaskDone],
]);
const KINDS = new Set([
  "shift_mark",
  "shift_undo",
  ...PACK_KINDS,
  ...PICK_KINDS,
  ...RECV_KINDS,
  ...SHIP_KINDS,
  ...INV_KINDS,
  ...TASK_KINDS,
  ...SENIOR_KINDS,
]);
/** Заморозить объект со всем вложенным (только под тестами, см. `runDeskOps`). */
function deepFreeze(x) {
  if (x === null || typeof x !== "object" || Object.isFrozen(x)) return x;
  Object.freeze(x);
  for (const v of Object.values(x)) deepFreeze(v);
  return x;
}

/**
 * Окно отмены по часам сервера: как в кабинете (`MARK_UNDO_MS`) плюс запас
 * на сеть. Отмена, застрявшая в очереди дольше, помечается.
 */
const UNDO_MS = 5_000 + 2_000;
/** Расхождение часов стола и сервера, которое ещё не считается «задним числом». */
const SKEW_MS = 2 * 60 * 1000;
/** Сколько операция может пролежать в очереди устройства. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_AHEAD_MS = 5 * 60 * 1000;
/**
 * Похоже на бейдж (`deskBadges.js`): приставка в любой раскладке или сам
 * секрет — 22 знака base64url, где бывают «-» и «_». Берём от 20 с буквой:
 * ловится и опечатка в приставке, и недобранный знак. Одни цифры — штрихкод.
 * То же правило на столе — `src/lib/typedCodes.ts`.
 */
const BADGE_LIKE = /^.{2}-?(?:STF|СТФ|ЫЕА)|(?=[\d_-]*\p{L})[\p{L}\d_-]{20,}/iu;
const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Процесс человека за столом в момент `at` (часы стола): последний переход,
 * подтверждённый старшим за эту его смену у стола (`who.switches[ref]`,
 * `{ at, station }` по возрастанию), иначе процесс устройства.
 */
function stationAt(who, shift, at) {
  const own = (who.switches?.[shift.ref] ?? []).filter(
    (s) => s.at >= shift.from - SKEW_MS && s.at <= at,
  );
  return own.length > 0 ? own[own.length - 1].station : (who.station ?? null);
}

/** Похоже ли это на операцию. Нет — весь запрос 400. */
function isOp(op) {
  return (
    isObject(op) &&
    typeof op.key === "string" &&
    KEY_RE.test(op.key) &&
    KINDS.has(op.kind) &&
    isObject(op.body) &&
    Number.isFinite(op.body.at)
  );
}

/**
 * Применить новые операции к снимку.
 *
 * `who` — кто за столом по серверу (`auth.desk_staff_times`), время в мс:
 * { staff, staffSince, prev, prevSince, prevLeft }.
 * `received` — когда сервер принял отметки, которые просят отменить
 * (eventId → мс). Часам стола здесь не верим ни в чём, что меняет часы в
 * зарплате: окно отмены — по приёму на сервере, а отметка не может быть
 * раньше, чем человек встал за стол, и раньше его последней отметки.
 *
 * `verify(before, after)` — общие правила записи стола (`mergeDeskWrite`):
 * правка упаковки проходит через них, `{ ok: false }` — остатки не сошлись.
 */
function applyDeskOps(data, ops, who, now, received = new Map(), verify = null) {
  let state = data;
  let events = Array.isArray(data.staffEvents) ? data.staffEvents : [];
  const results = [];
  let changed = false;
  const shifts = [];
  if (typeof who.staff === "string" && who.staff) {
    shifts.push({ ref: who.staff, from: who.staffSince ?? now, to: Infinity });
  }
  if (typeof who.prev === "string" && who.prev) {
    shifts.push({ ref: who.prev, from: who.prevSince ?? now, to: who.prevLeft ?? now });
  }
  const accepted = new Map(received);
  let staffRef = null;
  const flag = (op, reason) => results.push({ op, status: "flagged", reason, staffRef });
  // Отказ операции о сделанном руками — спорное у старшего (`deskRejected.js`).
  const noteRejected = (op, reason) => {
    const next = withRejected(state, op, reason, staffRef, now);
    if (next !== state) {
      state = next;
      changed = true;
    }
  };
  // Вход не подтверждён: товар в руках уже переложен, а записать работу не на
  // кого. Не проводим и не теряем — в «Спорное» от имени стола.
  const flagUnverified = (op, reason) => {
    flag(op, reason);
    if (typeof op.body.eventId !== "string" || !ID_RE.test(op.body.eventId)) return;
    const next = withUnverified(state, op, reason, who.device, now);
    if (next !== state) {
      state = next;
      changed = true;
    }
  };
  const lastMark = (ref) =>
    events.reduce(
      (m, e) =>
        isObject(e) && e.staffId === ref && SHIFT_TYPES.has(e.type) && Number(e.at) > m
          ? Number(e.at)
          : m,
      -Infinity,
    );

  for (const op of ops) {
    const { body } = op;
    // Стол называет, чья это отметка; сервер принимает имя, только если этот
    // человек за столом или стоял за ним последние минуты. Иначе отметка
    // Ивана, догнавшая сервер после смены, легла бы на Ольгу.
    const claimed = typeof body.staffId === "string" ? body.staffId : null;
    const shift = claimed ? shifts.find((x) => x.ref === claimed) : shifts[0];
    staffRef = shift?.ref ?? null;
    if (body.at > now + MAX_AHEAD_MS || body.at < now - MAX_AGE_MS) {
      flagUnverified(op, "time");
      continue;
    }
    if (!staffRef) {
      flagUnverified(op, shifts.length === 0 ? "nobody" : "not_present");
      continue;
    }
    if (typeof body.eventId !== "string" || !ID_RE.test(body.eventId)) {
      flag(op, "bad");
      continue;
    }
    if (WORK.has(op.kind)) {
      // Упаковка, сборка и приёмка — только за время, пока человек стоит за столом.
      if (body.at < shift.from - SKEW_MS || body.at > shift.to + SKEW_MS) {
        flagUnverified(op, "backdated");
        continue;
      }
      // Решение старшего — только от того, кто за столом сейчас: младший не
      // может назваться старшим, который только что отошёл.
      if (NOW_ONLY.has(op.kind) && staffRef !== who.staff) {
        flag(op, "not_yours");
        continue;
      }
      // Сотрудник делает только то, что разрешает его роль. Без роли — ничего
      // (Кирилл 13.11): уже выданным бейджам роль «Кладовщик» дала миграция
      // 028, новому бейджу без роли её даёт выпуск (`deskBadges.js`).
      if (!TASK_KINDS.has(op.kind) && !may(who, staffRef, OP_PERM.get(op.kind))) {
        flag(op, "not_yours");
        continue;
      }
      // И только в процессе, где человек сейчас: устройства по умолчанию или
      // последнем, на который перевёл старший. Процесс не известен (старое
      // устройство без вида) — проверку не делаем, решает право роли.
      const at = stationAt(who, shift, body.at);
      if (at && OP_STATION.has(op.kind) && OP_STATION.get(op.kind) !== at) {
        flag(op, "station");
        continue;
      }
      const before = { ...state, staffEvents: events };
      const r = WORK.get(op.kind)(before, body, staffRef, who);
      if (r.flag) {
        flag(op, r.flag);
        noteRejected(op, r.flag);
        continue;
      }
      let next = r.data;
      if (verify && next !== before) {
        const w = verify(before, next);
        if (!w.ok) {
          flag(op, "stock");
          noteRejected(op, "stock");
          continue;
        }
        next = w.data;
        // Правило, которое знает только запись целиком (кто сейчас за
        // столом): правка прошла сверку, но решение в неё не попало.
        if (r.check && !r.check(next)) {
          flag(op, "not_yours");
          continue;
        }
      }
      // Шаг назад, который общая сверка запрещает столу (отмена скана):
      // сервер делает его сам, по проверке операции, а не по слову стола.
      if (r.post && next !== before) next = r.post(next);
      if (next !== before) {
        state = next;
        events = Array.isArray(next.staffEvents) ? next.staffEvents : [];
        changed = true;
      }
      // Коды ЧЗ скана — в ответ (их пишет `storeMarks`) и в занятые: тот же
      // код дальше в этой пачке — повтор, а после отмены скана — уже нет.
      noteMarks(who.marksTaken, op, r);
      results.push({ op, status: "applied", staffRef, ...(r.marks ? { marks: r.marks } : {}) });
      continue;
    }
    if (op.kind === "shift_mark") {
      if (!SHIFT_TYPES.has(body.type)) {
        flag(op, "bad");
        continue;
      }
      // Та же отметка уже есть (пришла снимком раньше операции) — это она.
      if (events.some((e) => isObject(e) && e.id === body.eventId)) {
        results.push({ op, status: "applied", staffRef });
        continue;
      }
      // Задним числом: раньше, чем человек встал за стол (или позже, чем
      // ушёл), либо раньше его же последней отметки. Не отказ — очередь
      // устройства бывает настоящей, — а пометка: решит руководитель.
      if (
        body.at < shift.from - SKEW_MS ||
        body.at > shift.to + SKEW_MS ||
        body.at < lastMark(staffRef)
      ) {
        flag(op, "backdated");
        continue;
      }
      const reason =
        body.type === "idle_start" && typeof body.reason === "string"
          ? body.reason.slice(0, 50)
          : undefined;
      events = [
        ...events,
        {
          id: body.eventId,
          staffId: staffRef,
          type: body.type,
          at: body.at,
          ...(typeof body.station === "string" ? { station: body.station.slice(0, 20) } : {}),
          ...(reason ? { reason } : {}),
        },
      ];
      accepted.set(body.eventId, now);
      changed = true;
      results.push({ op, status: "applied", staffRef });
      continue;
    }
    // shift_undo: снять свою отметку в первые секунды после того, как её
    // принял сервер.
    const ev = events.find((e) => isObject(e) && e.id === body.eventId);
    if (!ev) {
      // Уже снята или не дошла: снимать нечего, результат тот же.
      results.push({ op, status: "applied", staffRef });
      continue;
    }
    const at = accepted.get(body.eventId);
    const lag = at === undefined ? Infinity : now - at;
    if (ev.staffId !== staffRef || !SHIFT_TYPES.has(ev.type) || lag > UNDO_MS) {
      flag(op, ev.staffId !== staffRef ? "not_yours" : "late");
      continue;
    }
    events = events.filter((e) => e !== ev);
    changed = true;
    results.push({ op, status: "applied", staffRef });
  }
  return { data: changed ? { ...state, staffEvents: events } : data, results, changed };
}

/**
 * Коды, набранные руками вместо скана (`src/lib/typedCodes.ts`). Слову стола
 * не верим: бейдж — секрет входа, в журнал не пишем; у кода маркировки
 * остаётся только номер товара.
 */
function typedCodes(v) {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x) => typeof x === "string")
    .map((x) => x.split("\u001d")[0].replace(/\s+/g, " ").trim())
    .map((x) => /^\(?01\)?\d{14}(?=\(?21)/.exec(x)?.[0] ?? x)
    .filter((x) => x && !BADGE_LIKE.test(x.replace(/ /g, "")))
    .map((x) => x.slice(0, 64))
    .slice(-5);
}

/** Что из присланного хранится в журнале: только известные поля, с пределом длины. */
function cleanBody(body) {
  const out = { at: body.at };
  for (const k of [
    "eventId",
    "pickId",
    "fromToteId",
    "staffId",
    "type",
    "station",
    "reason",
    "toteId",
    "productId",
    "orderId",
    "outboundId",
    "outboundCode",
    "sortCode",
    "code",
    "requestId",
    "boxId",
    "palletId",
    "unitId",
    "shipmentId",
    "lineId",
    "discrepancy",
    "disputeId",
    "resolution",
    "note",
    "vehicle",
  ]) {
    if (typeof body[k] === "string") out[k] = body[k].slice(0, 200);
  }
  // Состав упаковки нужен журналу целиком: по нему разбирают «куда делась
  // штука». Размер ограничен телом запроса.
  for (const k of ["lines", "requestIds", "shortages", "units"]) {
    if (Array.isArray(body[k])) out[k] = body[k];
  }
  const typed = typedCodes(body.typed);
  if (typed.length > 0) out.typed = typed;
  if (isObject(body.dispute)) out.dispute = body.dispute;
  if (isObject(body.cell)) out.cell = body.cell;
  if (typeof body.partial === "boolean") out.partial = body.partial;
  if (Number.isInteger(body.ms)) out.ms = body.ms;
  for (const k of ["qty", "unmarked", "pallets", "boxes", "declaredPallets", "declaredBoxes"]) {
    if (Number.isInteger(body[k])) out[k] = body[k];
  }
  return out;
}

/**
 * Операции на складе стола. `who` — кто за столом; сотрудник другого склада
 * компании за этим столом не считается (`place.staffHere`). `view` — склад
 * стола после операций, `applied.data` — снимок компании с ним на своём месте.
 */
function applyAtPlace(place, base, fresh, who, now, received, verify) {
  const here = (ref) => (place.staffHere ? place.staffHere(ref) : true);
  const atDesk = {
    ...who,
    station: place.station ?? null,
    device: place.device ?? null,
    staff: here(who.staff) ? who.staff : null,
    prev: here(who.prev) ? who.prev : null,
  };
  const check = verify ? (before, after) => verify(before, after, atDesk) : null;
  const r = applyDeskOps(place.data, fresh, atDesk, now, received, check);
  return {
    applied: { ...r, data: r.changed ? place.back(r.data) : base },
    view: r.data,
  };
}

/**
 * Принять пачку операций в транзакции стола. Снимок берётся FOR UPDATE: две
 * пачки одного стола (или стол и руководитель) не применяются наложением.
 * Ответ на каждую операцию — в порядке пачки; уже принятый ключ отвечает
 * тем же статусом, что в первый раз, с пометкой `duplicate`.
 * `before` и `version` — версия снимка до и после: стол сдвигает свою, если
 * она была `before`, иначе следующая запись снимка получит конфликт.
 */
async function runDeskOps(c, deskId, ops, who, now, deps = {}) {
  const { rows } = await c.query(
    `SELECT version, data, archive_checked_at FROM uklad.cabinet_snapshots
     WHERE org_id = uklad.current_org() FOR UPDATE`,
  );
  const cur = rows[0];
  if (!cur) return { conflict: 0 };
  const keys = [...new Set(ops.map((op) => op.key))];
  const seen = await c.query(
    `SELECT op_key, status, reason, kind, body FROM uklad.desk_ops
     WHERE org_id = uklad.current_org() AND desk_id = $2 AND op_key = ANY($1::text[])`,
    [keys, deskId],
  );
  const known = new Map(seen.rows.map((r) => [r.op_key, r]));
  // Внутри пачки ключ тоже может повториться (очередь отправила дважды).
  const fresh = [];
  for (const op of ops) {
    if (known.has(op.key) || fresh.some((f) => f.key === op.key)) continue;
    fresh.push(op);
  }
  // Когда сервер принял отметки, которые просят снять: окно отмены — по нему.
  const undoIds = fresh.filter((op) => op.kind === "shift_undo").map((op) => op.body.eventId);
  const received = new Map();
  if (undoIds.length > 0) {
    const r = await c.query(
      `SELECT body->>'eventId' AS id, max(received_at) AS at FROM uklad.desk_ops
       WHERE org_id = uklad.current_org() AND kind = 'shift_mark' AND status = 'applied'
         AND body->>'eventId' = ANY($1::text[])
       GROUP BY 1`,
      [undoIds.filter((x) => typeof x === "string")],
    );
    for (const row of r.rows) received.set(row.id, new Date(row.at).getTime());
  }
  // Кабинет целиком: каталог — из таблицы товаров (миграция 013), работа
  // склада и журнал смен — со строк (миграция 021). Товары стол не пишет.
  const packing = fresh.some((op) => WORK.has(op.kind));
  const base = deps.load ? await deps.load(c, cur.data, cur) : cur.data;
  // Под тестами кабинет «до» заморожен: строки пишутся разницей по ссылке
  // (`recordChanges`), и правило, поправившее запись на месте, молча потеряло
  // бы правку. Замороженная запись роняет такое правило в CI. В бою не
  // замораживаем — это лишний проход по всему кабинету на каждый скан.
  if (process.env.NODE_TEST_CONTEXT) deepFreeze(base);
  // Склад стола (`deskPlace.js`): операции видят только его, а не склад,
  // открытый сейчас у руководителя. Нет склада — каждая операция помечена.
  const place = deps.place ? deps.place(base) : { data: base, back: (x) => x };
  // Коды ЧЗ, которые компания уже приняла (`deskMarks.js`): повтор — отказ.
  // Без шифра (`deps.marks.sealer`) коды не принимаются: открытым не пишем.
  const marksTaken = await takenMarks(c, fresh);
  const marksLocked = !deps.marks?.sealer;
  const atDesk = { ...who, marksTaken, marksLocked };
  const { applied, view } = place
    ? applyAtPlace(place, base, fresh, atDesk, now, received, deps.verify ?? null)
    : {
        applied: {
          data: base,
          changed: false,
          results: fresh.map((op) => ({
            op,
            status: "flagged",
            reason: "warehouse",
            staffRef: null,
          })),
        },
        view: {},
      };
  // Снимок, который не влезет в лимит, не пишем вовсе — ни снимок, ни журнал
  // операций: стол получает понятный отказ, а не 500.
  const split = applied.changed
    ? deps.split
      ? deps.split(applied.data)
      : { doc: applied.data, items: null }
    : null;
  const payload = split ? JSON.stringify(split.doc) : null;
  if (payload && deps.maxBytes && Buffer.byteLength(payload) > deps.maxBytes) {
    return { tooLarge: true };
  }
  if (applied.results.length > 0) {
    await c.query(
      `INSERT INTO uklad.desk_ops (org_id, op_key, desk_id, staff_ref, kind, body,
         status, reason, happened_at, warehouse_ref)
       SELECT uklad.current_org(), o.key, $2, o.staff, o.kind, o.body, o.status, o.reason,
         to_timestamp(o.at / 1000.0), $3
       FROM jsonb_to_recordset($1::jsonb)
         AS o(key text, staff text, kind text, body jsonb, status text, reason text,
              at double precision)`,
      [
        JSON.stringify(
          applied.results.map((r) => ({
            key: r.op.key,
            staff: typeof r.staffRef === "string" ? r.staffRef.slice(0, 100) : null,
            kind: r.op.kind,
            body: cleanBody(r.op.body),
            status: r.status,
            reason: r.reason ?? null,
            at: r.op.body.at,
          })),
        ),
        deskId,
        // Склад стола — в строку (миграция 044): общий журнал склада читает
        // по нему, и история не пропадает, если устройство снимут со склада.
        typeof place?.ref === "string" ? place.ref : null,
      ],
    );
    const ref = typeof place?.ref === "string" ? place.ref : null;
    await storeMarks(c, applied.results, deskId, ref, deps.marks ?? null);
  }
  let version = cur.version;
  let cache = null;
  if (applied.changed) {
    const upd = await c.query(
      `UPDATE uklad.cabinet_snapshots
       SET previous = data, data = $1::jsonb, version = version + 1,
           updated_at = now(), updated_by = NULL, updated_by_desk = $2
       WHERE org_id = uklad.current_org()
       RETURNING version`,
      [payload, deskId],
    );
    version = upd.rows[0].version;
    // Строки — только разница с кабинетом до операций: скан меняет одну-две
    // записи, а не весь склад (`recordChanges`). Без `storeChanges` — всё целиком.
    if (split.items && deps.storeChanges) {
      await deps.storeChanges(c, deps.split(base).items, split.items);
      // Строки после записи — следующему скану этой компании (`deskCache.js`):
      // в память их кладёт `saveOps` уже после COMMIT.
      cache = {
        key: cacheKey({ version, archive_checked_at: cur.archive_checked_at }),
        rows: rowsOf(split.items),
      };
    } else if (split.items && deps.storeRecords) {
      await deps.storeRecords(c, split.items, split.slots);
    }
    // Склады — строками (миграция 051): `split` вынул их из документа.
    if (split.warehouses && deps.storeWarehouses) await deps.storeWarehouses(c, split.warehouses);
    // Тару разместили, сняли или пересчитали — занятость на сегодня (037).
    if (deps.recordStorage) await deps.recordStorage(c, applied.data);
    if (packing && deps.recordMoves) {
      await deps.recordMoves(c, base, applied.data, version, {
        deskId,
        staffRef: who.staff ?? who.prev,
      });
    }
  }
  const byKey = new Map(applied.results.map((r) => [r.op.key, r]));
  const answered = new Set();
  const results = ops.map((op) => {
    const old = known.get(op.key);
    const first = byKey.get(op.key);
    const duplicate = Boolean(old) || answered.has(op.key);
    answered.add(op.key);
    const reason = old ? old.reason : first.reason;
    const status = old?.status ?? first.status;
    return {
      key: op.key,
      status,
      ...(reason ? { reason } : {}),
      ...(duplicate ? { duplicate: true } : {}),
      // Грузовая приёмка: номера мест выдал сервер, по ним стол печатает
      // ярлыки. Повтор ключа отвечает теми же местами.
      // Повтор ключа отвечает по телу первой операции, а не по присланному:
      // иначе другим eventId можно было бы получить чужие места.
      ...((old ? old.kind : op.kind) === "recv_cargo" && status === "applied"
        ? { made: cargoMade(view, old ? old.body : first.op.body) }
        : {}),
      ...((old ? old.kind : op.kind) === "recv_tote" && status === "applied"
        ? { made: toteMade(view, old ? old.body : first.op.body) }
        : {}),
    };
  });
  return {
    results,
    before: cur.version,
    version,
    ...(payload ? { bytes: Buffer.byteLength(payload) } : {}),
    ...(cache ? { cache } : {}),
  };
}

/**
 * Отметки, снятые операцией за последние сутки: запись снимка от стола,
 * отправленная до отмены, не должна вернуть их обратно.
 */
async function undoneMarks(c) {
  const { rows } = await c.query(
    `SELECT body->>'eventId' AS id FROM uklad.desk_ops
     WHERE org_id = uklad.current_org() AND kind = 'shift_undo' AND status = 'applied'
       AND received_at > now() - interval '1 day'`,
  );
  return new Set(rows.map((r) => r.id));
}

module.exports = { applyDeskOps, isOp, runDeskOps, undoneMarks, MAX_OPS: 50 };
