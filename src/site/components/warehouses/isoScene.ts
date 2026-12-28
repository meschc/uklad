/**
 * Маленький склад в изометрии для плашки «Хранение и учёт товара».
 *
 * Чистая геометрия: из высот коробок получаются контуры граней, цвет им даёт
 * CSS (`.wh-iso` в `site.css`), поэтому рисунок живёт в обеих темах.
 */
type Point = readonly [number, number];

export interface IsoBox {
  key: string;
  top: string;
  left: string;
  right: string;
  /** Светлое ребро между верхом и боками. */
  edge: string;
}

const COS = Math.cos(Math.PI / 6);

function project(x: number, y: number, z = 0): Point {
  return [(x - y) * COS, (x + y) / 2 - z];
}

const at = (p: Point) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** Многоугольник со скруглёнными углами. */
function rounded(points: Point[], radius: number): string {
  const steps = points.map((corner, i) => {
    const toward = (next: Point): Point => {
      const length = Math.hypot(next[0] - corner[0], next[1] - corner[1]);
      const k = Math.min(radius / length, 0.45);
      return [corner[0] + (next[0] - corner[0]) * k, corner[1] + (next[1] - corner[1]) * k];
    };
    const start = toward(points[(i + points.length - 1) % points.length]);
    const end = toward(points[(i + 1) % points.length]);
    return `${i ? "L" : "M"}${at(start)}Q${at(corner)} ${at(end)}`;
  });
  return `${steps.join("")}Z`;
}

const flat = (x: number, y: number, z: number, size: number): Point[] => [
  project(x, y, z),
  project(x + size, y, z),
  project(x + size, y + size, z),
  project(x, y + size, z),
];

function box(key: string, x: number, y: number, z: number, size: number, height: number): IsoBox {
  const roof = z + height;
  const [, east, south, west] = flat(x, y, roof, size);
  const [, eastLow, southLow, westLow] = flat(x, y, z, size);
  return {
    key,
    top: rounded(flat(x, y, roof, size), 2.5),
    left: rounded([west, south, southLow, westLow], 1.5),
    right: rounded([south, east, eastLow, southLow], 1.5),
    edge: `M${at(west)}L${at(south)}L${at(east)}`,
  };
}

const SIZE = 42;
const GAP = 6;
const AISLE = 20;
const COUNT = 7;
/** Ячейка, над которой поднята синяя коробка. */
const HERO = { col: 2, row: 2 };
const LIFT = 24;
/** Где коробка выше соседних и где ячейка пустая — остальные ровные. */
const TALL = new Set(["1-1", "5-2", "2-4"]);
const EMPTY = new Set(["3-1", "0-3", "4-4"]);

function place(col: number, row: number) {
  return { x: col * (SIZE + GAP), y: row * (SIZE + GAP) + Math.floor(row / 2) * AISLE };
}

/** Порядок от дальних к ближним: ближняя коробка закрывает дальнюю. */
const spots = Array.from({ length: COUNT * COUNT }, (_, i) => ({
  col: Math.floor(i / COUNT),
  row: i % COUNT,
})).sort((a, b) => a.col + a.row - b.col - b.row);

const heroAt = place(HERO.col, HERO.row);
const heroHeight = SIZE * 0.72;
const isHero = (col: number, row: number) => col === HERO.col && row === HERO.row;

export const isoBoxes: IsoBox[] = spots
  .filter(({ col, row }) => !isHero(col, row) && !EMPTY.has(`${col}-${row}`))
  .map(({ col, row }) => {
    const { x, y } = place(col, row);
    const key = `${col}-${row}`;
    return box(key, x, y, 0, SIZE, SIZE * (TALL.has(key) ? 0.62 : 0.3));
  });

export const isoEmpty: string[] = spots
  .filter(({ col, row }) => EMPTY.has(`${col}-${row}`))
  .map(({ col, row }) => {
    const { x, y } = place(col, row);
    return rounded(flat(x, y, 0, SIZE), 3);
  });

const mid = heroAt.x + SIZE / 2;
const tape = SIZE * 0.07;
const roof = LIFT + heroHeight;
const front = heroAt.y + SIZE;

export const isoHero = {
  ...box("hero", heroAt.x, heroAt.y, LIFT, SIZE, heroHeight),
  pad: rounded(flat(heroAt.x, heroAt.y, 0, SIZE), 3),
  shadow: project(mid, heroAt.y + SIZE / 2),
  tape: `M${[
    project(mid - tape, heroAt.y, roof),
    project(mid + tape, heroAt.y, roof),
    project(mid + tape, front, roof),
    project(mid + tape, front, LIFT + heroHeight * 0.72),
    project(mid - tape, front, LIFT + heroHeight * 0.72),
    project(mid - tape, front, roof),
  ]
    .map(at)
    .join("L")}Z`,
};
