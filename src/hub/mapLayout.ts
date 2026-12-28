import { branchOf, byOrder, type HubMap, type MapNode } from "./data";

/**
 * Раскладка «Карты» — как была в артефакте: «Уклад» в центре, разработка слева,
 * смысл справа, узел стоит в колонке своей глубины. Здесь только числа и связи,
 * без DOM; рисует `MapNodes.tsx`.
 */

export const NODE_H = 28;
export const NODE_MAX = 216;
export const ROOT_W = 120;
const COL_W = 244;
const ROW_H = 34;
const PAD = 16;
export const HEAD = 30;
export const GAP = 32;
/** Предохранитель от петли «родитель сам себе потомок» в файлах карты. */
const DEEP = 20;

export type Side = "dev" | "sense";
export type Placed = {
  n: MapNode;
  side: Side;
  depth: number;
  /** Внутренний край узла (к центру) от середины «Уклада»: у левой стороны это правый край. */
  inner: number;
  cy: number;
  kids: number;
};
export type Layout = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  items: Placed[];
};

export type Index = { byId: Map<string, MapNode>; kids: Map<string, MapNode[]> };

export function indexMap(map: HubMap): Index {
  const kids = new Map<string, MapNode[]>();
  for (const n of map.nodes) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  for (const list of kids.values()) list.sort(byOrder);
  return { byId: new Map(map.nodes.map((n) => [n.id, n])), kids };
}

/** Подходит ли узел под фильтр: статус и тег «До запуска». */
export type Filter = (n: MapNode) => boolean;

/** Узел виден, если подходит сам или виден кто-то под ним: открытое под готовым не теряется. */
function visibleKids(ix: Index, show: Filter, id: string): MapNode[] {
  const shown = (n: MapNode, depth: number): boolean =>
    show(n) || (depth < DEEP && (ix.kids.get(n.id) ?? []).some((k) => shown(k, depth + 1)));
  return (ix.kids.get(id) ?? []).filter((n) => shown(n, 0));
}

type Row = { n: MapNode; depth: number; row: number; kids: number };
type SideRows = { flat: Row[]; depth: number; min: number; max: number };
/** Поддерево: строки относительно своего верха и занятые им строки по глубинам. */
type Block = { flat: Row[]; from: number[]; to: number[] };

/** Ставит поддеревья друг под другом вплотную: мешают только узлы одной глубины. */
function stack(blocks: Block[]): Block & { at: number[] } {
  const out = { flat: [] as Row[], from: [] as number[], to: [] as number[], at: [] as number[] };
  for (const b of blocks) {
    let y = 0;
    if (out.at.length)
      y = Math.max(
        ...b.from.map((f, d) => (out.to[d] === undefined ? -Infinity : out.to[d] + 1 - f)),
      );
    out.at.push(y);
    for (const r of b.flat) out.flat.push({ ...r, row: r.row + y });
    b.from.forEach((f, d) => {
      out.from[d] = Math.min(out.from[d] ?? Infinity, f + y);
      out.to[d] = Math.max(out.to[d] ?? -Infinity, b.to[d] + y);
    });
  }
  return out;
}

/**
 * Раскрытая ветка не раздвигает соседей: её дети стоят в своей колонке напротив
 * неё, а соседние ветки остаются рядом, пока две раскрытые не столкнутся.
 */
function laySide(ix: Index, show: Filter, open: Set<string>, side: Side): SideRows {
  const block = (n: MapNode, depth: number): Block => {
    const all = visibleKids(ix, show, n.id);
    const self = { n, depth, row: 0, kids: all.length };
    if (!open.has(n.id) || !all.length || depth >= DEEP)
      return { flat: [self], from: [0], to: [0] };
    const s = stack(all.map((k) => block(k, depth + 1)));
    const mid = (s.at[0] + s.at[s.at.length - 1]) / 2;
    return {
      flat: [self, ...s.flat.map((r) => ({ ...r, row: r.row - mid }))],
      from: [0, ...s.from.map((v) => v - mid)],
      to: [0, ...s.to.map((v) => v - mid)],
    };
  };
  const branches = visibleKids(ix, show, "root").filter(
    (b) => (b.side === "dev" ? "dev" : "sense") === side,
  );
  const s = stack(branches.map((b) => block(b, 1)));
  const mid = s.at.length ? (s.at[0] + s.at[s.at.length - 1]) / 2 : 0;
  const flat = s.flat.map((r) => ({ ...r, row: r.row - mid }));
  const rows = flat.map((r) => r.row);
  return {
    flat,
    depth: s.from.length,
    min: Math.min(0, ...rows),
    max: Math.max(0, ...rows),
  };
}

/** Координаты — от центра «Уклада»: раскрытие ветки не сдвигает саму систему отсчёта. */
export function layoutMap(ix: Index, show: Filter, open: Set<string>): Layout {
  const L = laySide(ix, show, open, "dev");
  const R = laySide(ix, show, open, "sense");
  const width = (depth: number) => (depth ? GAP + (depth - 1) * COL_W + NODE_MAX : 0) + PAD;
  const place = (side: Side, s: SideRows): Placed[] =>
    s.flat.map(({ n, depth, row, kids }) => ({
      n,
      side,
      depth,
      kids,
      inner: (side === "dev" ? -1 : 1) * (ROOT_W / 2 + GAP + (depth - 1) * COL_W),
      cy: row * ROW_H,
    }));
  const top = Math.min(L.min, R.min) * ROW_H - NODE_H / 2 - HEAD;
  return {
    left: -ROOT_W / 2 - width(L.depth),
    right: ROOT_W / 2 + width(R.depth),
    top,
    bottom: Math.max(L.max, R.max) * ROW_H + NODE_H / 2 + PAD,
    items: [...place("dev", L), ...place("sense", R)],
  };
}

export type LinkMode = "off" | "sel" | "all";
export type LinkKind = "blocks" | "affects" | "touches";
export type DrawnLink = { key: string; from: string; to: string; kind: LinkKind; dim: boolean };

/** `id` лежит в ветке `anc` (или это она сама): связи ветки — это связи всего, что под ней. */
function within(ix: Index, id: string, anc: string): boolean {
  let cur: string | undefined = id;
  for (let i = 0; cur && i < DEEP; i++) {
    if (cur === anc) return true;
    cur = ix.byId.get(cur)?.parent;
  }
  return false;
}

export const touches = (ix: Index, l: { from: string; to: string }, id: string) =>
  within(ix, l.from, id) !== within(ix, l.to, id);

/**
 * Какие связи рисовать. Без выбранного узла они сведены к веткам — видно, какие
 * направления держат друг друга; с выбранным — только его. Конец, спрятанный в
 * свёрнутой ветке, подтягивается к ближайшему видимому предку.
 */
export function pickLinks(
  map: HubMap,
  ix: Index,
  items: Placed[],
  mode: LinkMode,
  sel: string,
): DrawnLink[] {
  if (mode === "off") return [];
  const hasSel = sel !== "root" && ix.byId.has(sel);
  const overview = mode === "sel" && !hasSel;
  const seen = new Set(items.map((p) => p.n.id));
  const end = (id: string) => {
    const node = ix.byId.get(id);
    if (overview) return node && branchOf(node, ix.byId)?.id;
    let cur: string | undefined = id;
    for (let i = 0; cur && !seen.has(cur) && i < DEEP; i++) cur = ix.byId.get(cur)?.parent;
    return cur;
  };
  const out = new Map<string, DrawnLink>();
  for (const l of map.links) {
    const from = end(l.from);
    const to = end(l.to);
    if (!from || !to || from === to || !seen.has(from) || !seen.has(to)) continue;
    const mine = hasSel && touches(ix, l, sel);
    if (mode === "sel" && !overview && !mine) continue;
    const kind: LinkKind = l.kind === "blocks" || l.kind === "touches" ? l.kind : "affects";
    const key = `${from}|${to}|${kind}`;
    const dim = hasSel && !mine;
    // Из одинаковых линий остаётся яркая.
    if (!out.has(key) || !dim) out.set(key, { key, from, to, kind, dim });
  }
  return [...out.values()];
}
