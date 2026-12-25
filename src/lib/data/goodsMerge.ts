import { mergeCabinet, sameValue } from "./cabinetMerge";
import { swapWarehouseData } from "../store/warehouseData";
import type { EditorState } from "../store/state";

/**
 * Правка руководителя поверх работы склада, когда обе стороны двигали товар.
 *
 * `mergeCabinet` сливает записи по одной, а движение товара всегда меняет две
 * записи и больше: в одной таре убыло, в другой прибыло. Стол снял штуку из
 * той же тары — половина правки ложилась, половина нет, и товар задваивался
 * («Сломать Уклад» 24.12, в двух браузерах 25.12: было 10, стало 11). Поэтому
 * движение товара ложится целиком или не ложится вовсе: тронули одну и ту же
 * запись с товаром и здесь, и на складе — остаётся работа склада (скан —
 * физический факт), а правка руководителя по товару снимается вся, и ему об
 * этом говорят. Правки без товара (названия, адреса, новые заявки) ложатся
 * как прежде.
 *
 * Отмена заявки — решение, а не движение: она главнее скана. Собранное
 * остаётся в таре, его возвращают обычным путём (`cancelledInTote`). Уехавшую
 * заявку отменой не вернуть.
 */

type Obj = Record<string, unknown>;
type Rec = Obj & { id: string };

const isObject = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const recs = (v: unknown): Rec[] =>
  Array.isArray(v) ? v.filter((x): x is Rec => isObject(x) && typeof x.id === "string") : [];
const byId = (v: unknown) => new Map(recs(v).map((r) => [r.id, r]));

const REQUEST_FIELDS = [
  "status",
  "pickedQty",
  "toteId",
  "packedAt",
  "packedBy",
  "putBackQty",
  "shipmentId",
];
/** Идут следом за движением: без него и они прежние. */
const REQUEST_TRAIL = ["pickedAt", "startedAt", "updatedAt", "partial", "shippedAt"];

/** Поля записи, которые говорят о товаре, — по спискам склада. */
const GOODS: Record<string, (r: Rec) => unknown> = {
  boxes: (r) => r.lines,
  outboundBoxes: (r) => [r.lines, r.requestIds, r.shipmentId],
  requests: (r) => REQUEST_FIELDS.map((k) => r[k] ?? null),
  disputes: (r) => r.resolution ?? null,
  expectedShipments: (r) => recs(r.lines).map((l) => [l.id, l.receivedQty]),
  shipments: (r) => r,
};
/** Отметки смены товара не касаются, остальные события сотрудника — о нём. */
const SHIFT = /^(shift|break|idle)_/;

const hasGoods = (list: string, r: Rec): boolean => {
  if (list === "boxes") return Array.isArray(r.lines) && r.lines.length > 0;
  if (list === "requests") return Number(r.pickedQty ?? 0) > 0;
  return list !== "expectedShipments";
};

const cancelledHere = (was: Rec | undefined, mine: Rec | undefined) =>
  mine?.status === "cancelled" && was !== undefined && was.status !== "cancelled";

/** Заявка без отмены: остальное, что в ней поменяли, — отдельно от решения. */
const beforeCancel = (was: Rec, mine: Rec): Rec => ({ ...mine, status: was.status });

/** Тронута ли в записи её часть о товаре. */
function moved(list: string, was: Rec | undefined, now: Rec | undefined): boolean {
  if (!was || !now) return was !== now && hasGoods(list, (was ?? now)!);
  return !sameValue(GOODS[list](was), GOODS[list](now));
}

/** Работа складов: у открытого — в корне, у остальных — в `warehouseData`. */
function places(d: Obj): Map<string, Obj> {
  const out = new Map<string, Obj>([["", d]]);
  if (isObject(d.warehouseData))
    for (const [id, w] of Object.entries(d.warehouseData)) if (isObject(w)) out.set(id, w);
  return out;
}
function mapPlaces(d: Obj, fn: (place: Obj, id: string) => Obj): Obj {
  const out = { ...fn(d, "") };
  if (isObject(d.warehouseData)) {
    out.warehouseData = Object.fromEntries(
      Object.entries(d.warehouseData).map(([id, w]) => [id, isObject(w) ? fn(w, id) : w]),
    );
  }
  return out;
}

/** Обе стороны тронули одну и ту же запись с товаром. */
function goodsClash(base: Obj, mine: Obj, theirs: Obj): boolean {
  const b = places(base);
  const t = places(theirs);
  for (const [id, m] of places(mine)) {
    for (const list of Object.keys(GOODS)) {
      const was = byId(b.get(id)?.[list]);
      const here = byId(m[list]);
      const there = byId(t.get(id)?.[list]);
      for (const ref of new Set([...was.keys(), ...here.keys()])) {
        const w = was.get(ref);
        let h = here.get(ref);
        if (list === "requests" && w && h && cancelledHere(w, h)) h = beforeCancel(w, h);
        if (moved(list, w, h) && moved(list, w, there.get(ref))) return true;
      }
    }
  }
  return placedBoth(base, mine, theirs);
}

const map = (v: unknown): Obj => (isObject(v) ? v : {});
const placedBoth = (base: Obj, mine: Obj, theirs: Obj) => {
  const [b, m, t] = [map(base.placements), map(mine.placements), map(theirs.placements)];
  return [...new Set([...Object.keys(b), ...Object.keys(m)])].some(
    (k) => !sameValue(b[k], m[k]) && !sameValue(b[k], t[k]),
  );
};

/** Правка руководителя без движений товара. */
function withoutMoves(base: Obj, mine: Obj): Obj {
  const b = places(base);
  const out = mapPlaces(mine, (place, id) => {
    const was = b.get(id) ?? {};
    const next = { ...place };
    for (const list of Object.keys(GOODS)) {
      const before = byId(was[list]);
      const here = recs(place[list]);
      const kept = here
        .filter((r) => before.has(r.id) || !hasGoods(list, r))
        .map((r) => (before.has(r.id) ? restore(list, before.get(r.id)!, r) : r));
      const ids = new Set(here.map((r) => r.id));
      const removed = recs(was[list]).filter((r) => !ids.has(r.id) && hasGoods(list, r));
      if (Array.isArray(place[list])) next[list] = [...kept, ...removed];
    }
    const received = byId(was.receivingEvents);
    if (Array.isArray(place.receivingEvents))
      next.receivingEvents = recs(place.receivingEvents).filter((e) => received.has(e.id));
    return next;
  });
  const events = byId(base.staffEvents);
  if (Array.isArray(mine.staffEvents))
    out.staffEvents = recs(mine.staffEvents).filter(
      (e) => events.has(e.id) || SHIFT.test(String(e.type)),
    );
  out.placements = base.placements;
  return out;
}

/** Запись руководителя с прежним товаром; поля не о товаре остаются его. */
function restore(list: string, was: Rec, mine: Rec): Rec {
  if (!moved(list, was, mine)) return mine;
  if (list === "boxes") return { ...mine, lines: was.lines };
  if (list !== "requests") return was;
  if (cancelledHere(was, mine) && !moved(list, was, beforeCancel(was, mine))) return mine;
  const out: Rec = { ...mine };
  for (const k of [...REQUEST_FIELDS, ...REQUEST_TRAIL]) {
    if (was[k] === undefined) delete out[k];
    else out[k] = was[k];
  }
  // Отменили и до этого собирали здесь же: сборка снята, решение остаётся.
  if (cancelledHere(was, mine))
    Object.assign(out, { status: "cancelled", updatedAt: mine.updatedAt });
  return out;
}

/** Склад успел отсканировать отменённую заявку — отмена главнее. */
function withCancels(base: Obj, mine: Obj, theirs: Obj): Obj {
  const b = places(base);
  const m = places(mine);
  return mapPlaces(theirs, (place, id) => {
    const was = byId(b.get(id)?.requests);
    const here = byId(m.get(id)?.requests);
    if (![...here.values()].some((r) => cancelledHere(was.get(r.id), r))) return place;
    return {
      ...place,
      requests: recs(place.requests).map((r) => {
        const h = here.get(r.id);
        if (!cancelledHere(was.get(r.id), h) || r.status === "shipped" || r.shipmentId) return r;
        return { ...r, status: "cancelled", updatedAt: h!.updatedAt };
      }),
    };
  });
}

const openId = (d: Obj) => (isObject(d.warehouse) ? d.warehouse.id : undefined);

/** Тот же кабинет, открытый на складе `id`; такого склада нет — `null`. */
function openedAt<T extends Obj>(d: T, id: unknown): T | null {
  if (openId(d) === id) return d;
  const others = recs(d.otherWarehouses);
  const target = others.find((w) => w.id === id);
  if (!target || !isObject(d.warehouse)) return null;
  const s = { ...d, warehouseData: map(d.warehouseData) } as unknown as EditorState;
  return {
    ...d,
    ...swapWarehouseData(s, target.id, target.ownCatalog === true),
    warehouse: target,
    otherWarehouses: [...others.filter((w) => w.id !== id), d.warehouse],
  };
}

/** Записи движений, которых не было: сборка, приёмка, решения. */
const freshIds = (base: Obj, d: Obj): string[] => {
  const old = new Set(
    [...places(base).values()]
      .flatMap((p) => [...recs(p.receivingEvents), ...recs(p.staffEvents)])
      .map((e) => e.id),
  );
  return [...places(d).values()]
    .flatMap((p) => [...recs(p.receivingEvents), ...recs(p.staffEvents)])
    .map((e) => e.id)
    .filter((id) => !old.has(id));
};

/** Правка уже на сервере: ответ на прошлую запись потерялся по дороге. */
function alreadyThere(base: Obj, mine: Obj, theirs: Obj): boolean {
  const t = places(theirs);
  const b = places(base);
  const events = new Set(freshIds(base, theirs));
  return (
    freshIds(base, mine).every((id) => events.has(id)) &&
    [...places(mine)].every(([id, m]) =>
      Object.keys(GOODS).every((list) => {
        const was = byId(b.get(id)?.[list]);
        const there = byId(t.get(id)?.[list]);
        const here = byId(m[list]);
        return (
          [...here].every(
            ([ref, r]) => sameValue(was.get(ref), r) || sameValue(there.get(ref), r),
          ) && [...was.keys()].every((ref) => here.has(ref) || !there.has(ref))
        );
      }),
    )
  );
}

/**
 * Свежий снимок `theirs` с правками кабинета. `goods` — движение товара не
 * легло и снято целиком, `lost` — сколько прочих правок уступило складу.
 * `null` — открытого здесь склада на сервере нет: накладывать не на что.
 */
export function mergeOverWork<T extends Obj>(
  base: T,
  mine: T,
  theirs: T,
): { data: T; lost: number; goods: boolean } | null {
  // Руководитель мог открыть другой склад: списки в корне тогда о разном.
  const at = openId(mine);
  const b = openedAt(base, at);
  const fresh = openedAt(theirs, at);
  if (!b || !fresh) return null;
  const goods = goodsClash(b, mine, fresh) && !alreadyThere(b, mine, fresh);
  const own = goods ? (withoutMoves(b, mine) as T) : mine;
  const out = mergeCabinet(b, own, withCancels(b, own, fresh) as T);
  return { ...out, goods };
}

/**
 * Правка кабинета без движений товара: сервер их не принял (`stockBalance.js`).
 * Остальное в правке — названия, цены, новые заявки — не пропадает вместе с
 * ними. `null` — открытого здесь склада в прежней копии нет.
 */
export function dropMoves<T extends Obj>(base: T, mine: T): T | null {
  const b = openedAt(base, openId(mine));
  return b && (withoutMoves(b, mine) as T);
}
