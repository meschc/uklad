import path from "node:path";
import { describe, expect, it } from "vitest";
import { readFacts } from "../codeFacts";
import { PROCESSES } from "../flows";
import { DATA, NOT_A_STEP, TABLES, VALUES } from "../flows/values";
import { boxOf, placesOf, routesOf, type Point } from "../processLayout";
import { codeRow, fill, permOf, whoOf } from "../processText";

const ROOT = path.resolve(__dirname, "../../..");
const facts = readFacts(ROOT, PROCESSES, VALUES, Object.keys(DATA), Object.keys(NOT_A_STEP));
const all = PROCESSES.flatMap((p) => p.steps.map((s) => ({ p, s, at: `${p.id}/${s.id}` })));

describe("схемы процессов отражают код", () => {
  it("каждая операция стола и команда API стоит на схеме (новую — в src/hub/flows)", () => {
    expect(facts.loose).toEqual([]);
  });

  it("всё, на что ссылается схема, в коде есть", () => {
    const gone = Object.entries(facts.steps).flatMap(([at, f]) =>
      f.missing.map((m) => `${at}: ${m}`),
    );
    expect(gone).toEqual([]);
  });

  it("сроки и права находятся в коде", () => {
    expect(Object.entries(facts.values).filter(([, v]) => !v)).toEqual([]);
    expect(facts.roles.length).toBeGreaterThan(3);
    const known = new Set(["org.manage", ...facts.roles.flatMap((r) => r.perms)]);
    for (const { s, at } of all) {
      const perm = permOf(s, facts);
      if (perm) expect(known.has(perm), `${at}: ${perm}`).toBe(true);
      else expect(s.who, `${at}: кто делает`).toBeTruthy();
    }
  });

  it("таблицы на схемах названы по-русски (новую — в TABLES)", () => {
    const used = new Set(Object.values(facts.steps).flatMap((f) => [...f.reads, ...f.writes]));
    expect([...used].filter((t) => !TABLES[t])).toEqual([]);
  });

  it("новая функция внутри шага появляется в его связях сама", () => {
    const pick = facts.steps["goods/pick"];
    expect(pick.calls.map((f) => f.name)).toContain("toteProblem");
    expect(pick.data).toEqual(expect.arrayContaining(["boxes", "requests"]));
    expect(facts.steps["signup/form"].writes).toEqual(
      expect.arrayContaining(["auth.accounts", "uklad.orgs"]),
    );
  });
});

describe("рисунок схемы", () => {
  it("текст помещается в карточку", () => {
    const long = all.flatMap(({ s, at }) => {
      const rows = [["Кто", whoOf(s, facts)], ...s.rows, codeRow(facts.steps[at])];
      return [
        ...rows
          .map(([k, v]) => `${k}${fill(v, facts)}`)
          .filter((t) => t.length > 37)
          .map((t) => `${at}: ${t}`),
        ...(s.sub.length > 33 ? [`${at}: ${s.sub}`] : []),
        ...(s.title.length > (s.n ? 21 : 24) ? [`${at}: ${s.title}`] : []),
        ...(s.rows.length === 3 ? [] : [`${at}: строк ${s.rows.length}`]),
      ];
    });
    expect(long).toEqual([]);
  });

  it("ход идёт слева направо, ссылки на другие схемы и карту не пустые", () => {
    const ids = new Set(PROCESSES.map((p) => p.id));
    for (const { p, s, at } of all) {
      const next = p.steps.find(
        (x) => x.n === (s.n ?? NaN) + 1 && p.links.some((l) => l.from === s.id && l.to === x.id),
      );
      if (next) expect(next.at[0], `${at} → ${next.id}`).toBeGreaterThan(s.at[0]);
      if (s.opens) expect(ids.has(s.opens), `${at}: ${s.opens}`).toBe(true);
      if (s.tone === "todo") expect(s.node, `${at}: узел карты`).toBeTruthy();
    }
  });

  it.each(PROCESSES.map((p) => [p.id, p] as const))("%s: линии не задевают карточки", (_, p) => {
    const at = p.steps.map((s) => s.at.join());
    expect(new Set(at).size).toBe(at.length);
    const places = placesOf(p);
    for (const { link, points } of routesOf(p, places))
      for (const s of p.steps) {
        const b = boxOf(s, places);
        if (s.id === link.from || s.id === link.to) continue;
        const hit = points.slice(1).some(([x2, y2]: Point, i) => {
          const [x1, y1] = points[i];
          return (
            Math.max(x1, x2) > b.x &&
            Math.min(x1, x2) < b.x + b.w &&
            Math.max(y1, y2) > b.y &&
            Math.min(y1, y2) < b.y + b.h
          );
        });
        expect(hit, `${link.from} → ${link.to} через ${s.id}`).toBe(false);
      }
  });
});
