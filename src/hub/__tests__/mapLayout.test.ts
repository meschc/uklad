import { describe, expect, it } from "vitest";
import type { HubMap, MapNode } from "../data";
import { indexMap, layoutMap, pickLinks } from "../mapLayout";

const map: HubMap = {
  nodes: [
    { id: "root", title: "Уклад" },
    { id: "a", title: "А", parent: "root", side: "dev", status: "now" },
    { id: "b", title: "Б", parent: "root", side: "sense", status: "later" },
    { id: "a1", title: "А1", parent: "a", status: "done" },
    { id: "a2", title: "А2", parent: "a1", status: "next" },
    { id: "b1", title: "Б1", parent: "b", status: "done" },
  ],
  links: [{ id: "l", from: "a2", to: "b", kind: "blocks" }],
  stages: [],
  tasks: [],
  marks: [],
  checkpoints: [],
  meta: {},
};
const ix = indexMap(map);
const show = (n: MapNode) => ["now", "later", "next"].includes(n.status ?? "");
const ids = (open: string[]) =>
  layoutMap(ix, show, new Set(open))
    .items.map((p) => p.n.id)
    .sort();

describe("раскладка карты", () => {
  it("разработка слева от центра, смысл справа", () => {
    const l = layoutMap(ix, show, new Set());
    const x = (id: string) => l.items.find((p) => p.n.id === id)!.inner;
    expect(x("a")).toBeLessThan(0);
    expect(x("b")).toBeGreaterThan(0);
  });

  it("готовый узел виден, пока под ним есть незакрытое, а пустой готовый скрыт", () => {
    expect(ids(["a", "a1", "b"])).toEqual(["a", "a1", "a2", "b"]);
  });

  it("тег «До запуска» оставляет помеченное вместе с его направлением", () => {
    const tagged = layoutMap(ix, (n) => n.id === "a2", new Set(["a", "a1", "b"]));
    expect(tagged.items.map((p) => p.n.id).sort()).toEqual(["a", "a1", "a2"]);
  });

  it("раскрытая ветка не раздвигает соседние, а две раскрытые не наезжают", () => {
    const nodes: HubMap["nodes"] = [{ id: "root", title: "Уклад" }];
    for (const b of ["p", "q", "r"]) {
      nodes.push({ id: b, title: b, parent: "root", status: "now" });
      for (let i = 0; i < 9; i++) nodes.push({ id: b + i, title: b + i, parent: b, status: "now" });
    }
    const big = indexMap({ ...map, nodes });
    const at = (open: string[]) => {
      const { items } = layoutMap(big, show, new Set(open));
      const y = (id: string) => items.find((p) => p.n.id === id)!.cy;
      return { items, step: y("q") - y("p") };
    };
    expect(at(["q"]).step).toBe(at([]).step);
    const both = at(["p", "q"]).items.map((p) => `${p.inner}:${p.cy}`);
    expect(new Set(both).size).toBe(both.length);
    const kids = at(["p", "q"])
      .items.filter((p) => p.depth === 2)
      .map((p) => p.cy);
    const gaps = kids
      .sort((a, b) => a - b)
      .slice(1)
      .map((v, i) => v - kids[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(34);
  });

  it("связь из свёрнутой ветки идёт от самой ветки", () => {
    const l = layoutMap(ix, show, new Set());
    expect(pickLinks(map, ix, l.items, "all", "root")).toMatchObject([
      { from: "a", to: "b", kind: "blocks", dim: false },
    ]);
    expect(pickLinks(map, ix, l.items, "off", "root")).toEqual([]);
  });

  it("петля в файлах карты не вешает раскладку", () => {
    const loop = indexMap({
      ...map,
      nodes: [
        { id: "root", title: "Уклад" },
        { id: "a", title: "А", parent: "root", status: "done" },
        { id: "x", title: "X", parent: "y", status: "done" },
        { id: "y", title: "Y", parent: "x", status: "done" },
      ],
    });
    expect(layoutMap(loop, show, new Set(["x", "y"])).items).toEqual([]);
  });
});
