import path from "node:path";
import { describe, expect, it } from "vitest";
import { fieldNotes } from "../codeFacts";
import { demoSet } from "../demoSet";
import { backOf, buildGraph, fieldsOf, outOf } from "../recordGraph";
import { FIELDS, HIDDEN, TYPES, WORDS } from "../recordTypes";

const g = buildGraph(demoSet());
const rows = Object.entries(g.sets).flatMap(([type, list]) => list.map((row) => ({ type, row })));

describe("обход по данным", () => {
  it("каждый вид записей назван и есть в демо", () => {
    expect(Object.keys(g.sets).sort()).toEqual(TYPES.map((t) => t.id).sort());
    for (const t of TYPES) expect(g.sets[t.id].length, t.id).toBeGreaterThan(0);
  });

  it("поля и значения названы по-русски (новое — в recordTypes.ts)", () => {
    const root = path.resolve(__dirname, "../../..");
    const notes = TYPES.map((t) => (t.type ? fieldNotes(root, t.type) : null));
    expect(notes.filter((n) => n && !n.length)).toEqual([]);
    const keys = new Set([
      ...rows.flatMap(({ row }) => Object.keys(row)),
      ...notes.flatMap((n) => n ?? []).map((n) => n.name),
    ]);
    expect([...keys].filter((k) => !FIELDS[k] && !HIDDEN.has(k))).toEqual([]);
    const words = new Set(
      rows.flatMap(({ row }) =>
        ["type", "kind", "status", "station", "source", "discrepancy", "resolution"]
          .map((k) => row[k])
          .filter((v): v is string => typeof v === "string"),
      ),
    );
    expect([...words].filter((w) => !WORDS[w])).toEqual([]);
  });

  it("номера записей на карточке текстом не показываются", () => {
    const raw = rows.flatMap(({ type, row }) =>
      fieldsOf(g, type, row).filter((f) => /[0-9a-f]{8}-[0-9a-f]{4}/.test(f.value)),
    );
    expect(raw).toEqual([]);
  });

  it("сотрудник → журнал → товар → тара → другой товар → кто с ним работал", () => {
    const journal = (id: string) =>
      backOf(g, g.byId.get(id)!.row).find((x) => x.key === "journal")?.refs ?? [];
    const next = (id: string, type: string) =>
      outOf(g, g.byId.get(id)!.row)
        .flatMap((x) => x.refs)
        .filter((r) => r.type === type);
    const walk = g.sets.staff.some((s) =>
      journal(s.id)
        .flatMap((e) => next(e.id, "products"))
        .some((p) =>
          (backOf(g, g.byId.get(p.id)!.row).find((x) => x.key === "boxes")?.refs ?? [])
            .flatMap((b) => next(b.id, "products"))
            .filter((other) => other.id !== p.id)
            .some((other) => journal(other.id).some((e) => next(e.id, "staff").length > 0)),
        ),
    );
    expect(walk).toBe(true);
  });
});
