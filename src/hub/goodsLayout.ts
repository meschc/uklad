import { LINKS, STEPS, type Link, type Part } from "./goodsData";

/** Геометрия схемы «Товар»: координаты карточек, линий и дерева. Без DOM. */

export const CARD = { w: 304, h: 232 };
const GAP = { x: 56, y: 64 };
const PAD = { x: 64, top: 136, bottom: 64 };
export const PATH_SIZE = {
  w: PAD.x * 2 + CARD.w * 5 + GAP.x * 4,
  h: PAD.top + CARD.h * 3 + GAP.y * 2 + PAD.bottom,
};
export const place = ([col, row]: [number, number]) => ({
  x: PAD.x + col * (CARD.w + GAP.x),
  y: PAD.top + row * (CARD.h + GAP.y),
});

type P = [number, number];

/** Ломаная со скруглёнными углами. */
export function rounded(points: P[], r = 18): string {
  let d = `M${points[0].join(" ")}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const cut = (from: P): P => {
      const len = Math.hypot(from[0] - b[0], from[1] - b[1]);
      const k = Math.min(r, len / 2) / (len || 1);
      return [b[0] + (from[0] - b[0]) * k, b[1] + (from[1] - b[1]) * k];
    };
    d += ` L${cut(a).join(" ")} Q${b.join(" ")} ${cut(c).join(" ")}`;
  }
  return `${d} L${points[points.length - 1].join(" ")}`;
}

/** Линия между карточками: в ряду — по прямой, между рядами — вниз или через промежуток. */
function route(link: Link): P[] {
  const step = (id: string) => STEPS.find((s) => s.id === id)!;
  const [a, b] = [step(link.from), step(link.to)];
  const [p, q] = [place(a.at), place(b.at)];
  const mid = CARD.h / 2;
  if (a.at[1] === b.at[1]) {
    const right = q.x > p.x;
    return [
      [right ? p.x + CARD.w : p.x, p.y + mid],
      [right ? q.x : q.x + CARD.w, q.y + mid],
    ];
  }
  if (a.at[0] === b.at[0]) {
    return [
      [p.x + CARD.w / 2, p.y + CARD.h],
      [q.x + CARD.w / 2, q.y],
    ];
  }
  // Через один ряд — промежутком между столбцами, мимо карточки посередине.
  if (b.at[1] - a.at[1] > 1) {
    const x = p.x + CARD.w + GAP.x / 2;
    const [out, into] = [p.x + CARD.w - 48, q.x + 48];
    return [
      [out, p.y + CARD.h],
      [out, p.y + CARD.h + GAP.y / 2],
      [x, p.y + CARD.h + GAP.y / 2],
      [x, q.y - GAP.y / 2],
      [into, q.y - GAP.y / 2],
      [into, q.y],
    ];
  }
  return [
    [p.x + CARD.w, p.y + mid],
    [q.x + 64, p.y + mid],
    [q.x + 64, q.y],
  ];
}
export const ROUTES = LINKS.map((link) => ({ link, points: route(link) }));

type Placed = { part: Part; x: number; y: number; depth: number; from?: { x: number; y: number } };
const LEAF = 34;
const GROUP = 14;
/** Дерево слева направо: лист занимает строку, родитель стоит посередине своих. */
export function layoutParts(root: Part, colW: number, pad: number) {
  const out: Placed[] = [];
  let y = pad;
  const walk = (part: Part, depth: number): Placed => {
    const kids = (part.kids ?? []).map((k) => {
      const placed = walk(k, depth + 1);
      if (depth === 0) y += GROUP;
      return placed;
    });
    const own = kids.length ? (kids[0].y + kids[kids.length - 1].y) / 2 : (y += LEAF) - LEAF / 2;
    const me: Placed = { part, depth, x: pad + depth * colW, y: own };
    for (const k of kids) k.from = me;
    out.push(me);
    return me;
  };
  walk(root, 0);
  return { nodes: out, h: y + pad };
}
