import { FIELDS, HIDDEN, TYPES, typeOf, WORDS } from "./recordTypes";

/**
 * Связи между записями склада. Их никто не перечисляет: если внутри записи
 * встретился номер другой записи — это связь, и видна она с обеих сторон.
 */

export type Row = { id: string } & Record<string, unknown>;
export type RecordSet = Record<string, Row[]>;
export type Ref = { type: string; id: string; field: string; qty?: number };
export type Graph = {
  sets: RecordSet;
  byId: Map<string, { type: string; row: Row }>;
  /** Строка поставки → сама поставка. */
  lines: Map<string, string>;
  /** Кто ссылается на запись: по её номеру. */
  back: Map<string, Ref[]>;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Номера чужих записей внутри этой. Строка поставки ведёт к самой поставке. */
function refsIn(g: Pick<Graph, "byId" | "lines">, row: Row): Ref[] {
  const out: Ref[] = [];
  const walk = (v: unknown, field: string, qty?: number) => {
    if (typeof v === "string") {
      const id = g.lines.get(v) ?? v;
      const hit = g.byId.get(id);
      if (hit && id !== row.id && !out.some((r) => r.id === id && r.field === field))
        out.push({ type: hit.type, id, field, qty });
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, field));
    else if (isObject(v))
      for (const [k, x] of Object.entries(v))
        if (k !== "id") walk(x, field, typeof v.qty === "number" ? v.qty : undefined);
  };
  for (const [k, v] of Object.entries(row)) if (k !== "id" && !HIDDEN.has(k)) walk(v, k);
  return out;
}

export function buildGraph({ sets }: { sets: RecordSet }): Graph {
  const byId: Graph["byId"] = new Map();
  for (const [type, rows] of Object.entries(sets))
    for (const row of rows) byId.set(row.id, { type, row });
  const back: Graph["back"] = new Map();
  const lines = linesOf(sets);
  for (const [type, rows] of Object.entries(sets))
    for (const row of rows)
      for (const r of refsIn({ byId, lines }, row))
        back.set(r.id, [
          ...(back.get(r.id) ?? []),
          { type, id: row.id, field: r.field, qty: r.qty },
        ]);
  return { sets, byId, lines, back };
}

const linesOf = (sets: RecordSet) =>
  new Map(
    (sets.expectedShipments ?? []).flatMap((s) =>
      ((s.lines as { id: string }[]) ?? []).map((l) => [l.id, s.id] as const),
    ),
  );

const isTime = (v: unknown): v is number => typeof v === "number" && v > 1e12 && v < 1e13;
export const timeOf = (r: Row): number =>
  (["at", "timestamp", "shippedAt", "createdAt"] as const).map((k) => r[k]).find(isTime) ?? 0;

const clock = new Intl.DateTimeFormat("ru", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
export const when = (ms: number) => (ms ? clock.format(ms) : "");

function show(v: unknown): string {
  if (isTime(v)) return when(v);
  if (typeof v === "boolean") return v ? "Да" : "Нет";
  if (typeof v === "number") return v.toLocaleString("ru");
  return WORDS[String(v)] ?? String(v);
}

/** Как запись называется: имя, штрихкод или то, что случилось. */
export function titleOf(g: Graph, type: string, row: Row): string {
  if (type === "receivingEvents") return `Принял ${show(row.qty)} шт.`;
  if (type === "requests") {
    const p = g.byId.get(String(row.productId))?.row.name;
    return `${p ?? "Заказ"}, ${show(row.qty)} шт.`;
  }
  const key = typeOf(type).title.find((k) => row[k]);
  return key ? show(row[key]) : typeOf(type).one;
}

export type Field = { key: string; label: string; value: string };
/** Собственные поля записи: всё, что не ссылка и не внутреннее. */
export function fieldsOf(g: Graph, type: string, row: Row): Field[] {
  const titleKeys = typeOf(type).title;
  return Object.entries(row)
    .filter(
      ([k, v]) =>
        !HIDDEN.has(k) &&
        !titleKeys.includes(k) &&
        v !== undefined &&
        v !== null &&
        v !== "" &&
        typeof v !== "object" &&
        !g.byId.has(String(v)) &&
        !/Id$/.test(k),
    )
    .map(([key, v]) => ({ key, label: FIELDS[key] ?? key, value: show(v) }));
}

export type Group = { key: string; label: string; refs: Ref[] };
export const JOURNAL = "journal";
const EVENTS = new Set(TYPES.filter((t) => t.isEvent).map((t) => t.id));

/** Во что эта запись ссылается сама: по одной строке на поле. */
export function outOf(g: Graph, row: Row): Group[] {
  const refs = refsIn(g, row);
  return [...new Set(refs.map((r) => r.field))].map((f) => ({
    key: `out:${f}`,
    label: FIELDS[f] ?? f,
    refs: refs.filter((r) => r.field === f),
  }));
}

/**
 * Кто ссылается на неё: события одним журналом, остальное по видам записей.
 * Свежее сверху. То, что уже видно строкой выше, второй раз не повторяем.
 */
export function backOf(g: Graph, row: Row): Group[] {
  const all = g.back.get(row.id) ?? [];
  const kinds = [...new Set(all.map((r) => (EVENTS.has(r.type) ? JOURNAL : r.type)))];
  const order = [JOURNAL, ...TYPES.map((t) => t.id)];
  return kinds
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((kind) => {
      const seen = new Set<string>();
      const refs = all
        .filter((r) => (kind === JOURNAL ? EVENTS.has(r.type) : r.type === kind))
        .filter((r) => !seen.has(r.id) && seen.add(r.id))
        .map((r) => ({ r, at: timeOf(g.byId.get(r.id)!.row) }))
        .sort((a, b) => b.at - a.at)
        .map(({ r }) => r);
      return {
        key: kind,
        label: kind === JOURNAL ? "Журнал действий" : typeOf(kind).many,
        refs,
      };
    });
}

/** Строка списка: когда, что и с чем. Своя запись в «с чем» не повторяется. */
export function lineOf(g: Graph, ref: Ref, self?: string) {
  const { type, row } = g.byId.get(ref.id)!;
  const near = EVENTS.has(type)
    ? outOf(g, row)
        .flatMap((x) => x.refs)
        .filter((r) => r.id !== self && r.type !== "expectedShipments")
    : [];
  return {
    title: titleOf(g, type, row),
    at: EVENTS.has(type) ? when(timeOf(row)) : "",
    qty: ref.qty,
    near: near.map((r) => ({ ref: r, title: titleOf(g, r.type, g.byId.get(r.id)!.row) })),
  };
}
