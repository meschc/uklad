import type { Link, Process, Step } from "./flows/types";

/** Геометрия схемы: места карточек и ломаные между ними. Без DOM. */

export const CARD = { w: 304, h: 268 };
const GAP = { x: 72, y: 104 };
/** Полоса обхода идёт вплотную над карточками, обычная — посередине промежутка. */
const OVER = 28;
/** Ходы назад — под карточками: у каждой глубины своя полоса. */
const UNDER = { 1: 26, 2: 58, 3: 90 };
export type Point = [number, number];
export type Places = Record<string, Point>;

const place = ([col, row]: Point): Point => [col * (CARD.w + GAP.x), row * (CARD.h + GAP.y)];
/** Где стоят карточки: сдвинутые рукой — на своём месте, остальные — по схеме. */
export const placesOf = (p: Process, moved: Places = {}): Places =>
  Object.fromEntries(p.steps.map((s) => [s.id, moved[s.id] ?? place(s.at)]));

export type Box = { x: number; y: number; w: number; h: number };
export function boundsOf(at: Places, pad = 60, under = 0): Box {
  const xs = Object.values(at).map((p) => p[0]);
  const ys = Object.values(at).map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return {
    x: x - pad,
    y: y - pad,
    w: Math.max(...xs) - x + CARD.w + pad * 2,
    h: Math.max(...ys) - y + CARD.h + pad * 2 + under,
  };
}

/** Сколько места снизу занимают ходы назад: иначе «Картинкой» их обрежет. */
export const underOf = (p: Process) =>
  Math.max(0, ...p.links.map((l) => (l.under ? UNDER[l.under] - 26 : 0)));

export type Route = { link: Link; points: Point[]; tag: Point };

/** Ломаная со скруглёнными углами. */
export function rounded(points: Point[], r = 16): string {
  let d = `M${points[0].join(" ")}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const cut = (from: Point): Point => {
      const len = Math.hypot(from[0] - b[0], from[1] - b[1]);
      const k = Math.min(r, len / 2) / (len || 1);
      return [b[0] + (from[0] - b[0]) * k, b[1] + (from[1] - b[1]) * k];
    };
    d += ` L${cut(a).join(" ")} Q${b.join(" ")} ${cut(c).join(" ")}`;
  }
  return `${d} L${points[points.length - 1].join(" ")}`;
}

type Side = "left" | "right" | "top" | "bottom";

/** С какой стороны линия выходит и куда входит: рядом — сбоку, выше и ниже — через край. */
function sidesOf(link: Link, a: Point, b: Point): [Side, Side] {
  if (link.over) return ["top", "top"];
  if (link.under) return ["bottom", "bottom"];
  if (Math.abs(b[1] - a[1]) < CARD.h + 40)
    return b[0] >= a[0] ? ["right", "left"] : ["left", "right"];
  return b[1] > a[1] ? ["bottom", "top"] : ["top", "bottom"];
}

/**
 * Линии схемы. Место на кромке у каждой своё: если с одной стороны карточки
 * сходятся несколько, они разведены в порядке соседей и не сливаются.
 */
export function routesOf(p: Process, at: Places): Route[] {
  const ends = new Map<string, { link: Link; other: Point }[]>();
  const sides = new Map<Link, [Side, Side]>();
  for (const link of p.links) {
    const [a, b] = [at[link.from], at[link.to]];
    const s = sidesOf(link, a, b);
    sides.set(link, s);
    const put = (id: string, side: Side, other: Point) => {
      const key = `${id} ${side}`;
      ends.set(key, [...(ends.get(key) ?? []), { link, other }]);
    };
    put(link.from, s[0], b);
    put(link.to, s[1], a);
  }
  const port = (id: string, side: Side, link: Link): Point => {
    const [x, y] = at[id];
    const flat = side === "top" || side === "bottom";
    const axis = flat ? 0 : 1;
    const all = [...ends.get(`${id} ${side}`)!].sort((m, n) => m.other[axis] - n.other[axis]);
    // Пять линий с одной стороны тоже выходят из карточки, а не из пустоты рядом.
    const gap = Math.min(flat ? 88 : 48, (flat ? CARD.w - 64 : CARD.h - 64) / all.length);
    const shift = (all.findIndex((e) => e.link === link) - (all.length - 1) / 2) * gap;
    if (flat) return [x + CARD.w / 2 + shift, side === "top" ? y : y + CARD.h];
    return [side === "left" ? x : x + CARD.w, y + CARD.h / 2 + shift];
  };
  return p.links.map((link) => {
    const [out, into] = sides.get(link)!;
    const a = port(link.from, out, link);
    const b = port(link.to, into, link);
    if (link.over) {
      const y = Math.min(a[1], b[1]) - OVER;
      return { link, points: [a, [a[0], y], [b[0], y], b], tag: [(a[0] + b[0]) / 2, y] };
    }
    if (link.under) {
      const y = Math.max(a[1], b[1]) + UNDER[link.under];
      return { link, points: [a, [a[0], y], [b[0], y], b], tag: [(a[0] + b[0]) / 2, y] };
    }
    if (out === "left" || out === "right") {
      const x = (a[0] + b[0]) / 2;
      if (Math.abs(a[1] - b[1]) < 2) return { link, points: [a, b], tag: [x, a[1] - 24] };
      return { link, points: [a, [x, a[1]], [x, b[1]], b], tag: [x, (a[1] + b[1]) / 2] };
    }
    const y = (a[1] + b[1]) / 2;
    // Почти друг над другом — прямо, без ступеньки: сдвигается конец, где линия одна.
    if (Math.abs(a[0] - b[0]) < CARD.w / 2 - 20) {
      if (ends.get(`${link.to} ${into}`)!.length === 1) b[0] = a[0];
      else if (ends.get(`${link.from} ${out}`)!.length === 1) a[0] = b[0];
    }
    if (Math.abs(a[0] - b[0]) < 2) return { link, points: [a, b], tag: [a[0], y] };
    return { link, points: [a, [a[0], y], [b[0], y], b], tag: [b[0], y] };
  });
}

/** Стрелка на конце линии: куда она смотрит по последнему отрезку. */
export function arrowOf(points: Point[]): string {
  const [[px, py], [x, y]] = points.slice(-2);
  const [dx, dy] = [Math.sign(x - px), Math.sign(y - py)];
  const back: Point = [x - dx * 13, y - dy * 13];
  return `M${x} ${y} L${back[0] - dy * 8} ${back[1] - dx * 8} L${back[0] + dy * 8} ${back[1] + dx * 8} Z`;
}

/** Рамка шага: проверке, что линии не идут сквозь карточки. */
export const boxOf = (s: Step, at: Places): Box => ({
  x: at[s.id][0],
  y: at[s.id][1],
  w: CARD.w,
  h: CARD.h,
});
