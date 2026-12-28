import { describe, expect, it } from "vitest";
import { LINKS, PARTS, STEPS } from "../goodsData";
import { CARD, layoutParts, PATH_SIZE, place, ROUTES } from "../goodsLayout";

describe("схема товара", () => {
  it("каждая линия ведёт к существующим шагам, а от продавца можно дойти до площадки", () => {
    const ids = new Set(STEPS.map((s) => s.id));
    for (const l of LINKS) expect([ids.has(l.from), ids.has(l.to)]).toEqual([true, true]);
    const seen = new Set(["seller"]);
    for (let i = 0; i < STEPS.length; i++)
      for (const l of LINKS) if (seen.has(l.from)) seen.add(l.to);
    expect(seen.has("market")).toBe(true);
  });

  it("линии не проходят сквозь чужие карточки", () => {
    for (const { link, points } of ROUTES)
      for (const s of STEPS) {
        if (s.id === link.from || s.id === link.to) continue;
        const { x, y } = place(s.at);
        for (let i = 1; i < points.length; i++) {
          const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
          const hit =
            Math.max(ax, bx) > x &&
            Math.min(ax, bx) < x + CARD.w &&
            Math.max(ay, by) > y &&
            Math.min(ay, by) < y + CARD.h;
          expect(hit, `${link.from} → ${link.to} через ${s.id}`).toBe(false);
        }
      }
    expect(place([4, 2]).x + CARD.w).toBeLessThan(PATH_SIZE.w);
  });

  it("части склада стоят не ближе строки друг к другу", () => {
    const { nodes } = layoutParts(PARTS, 200, 0);
    for (const a of nodes)
      for (const b of nodes)
        if (a !== b && a.depth === b.depth) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(30);
  });
});
