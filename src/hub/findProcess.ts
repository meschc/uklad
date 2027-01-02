import { PROCESSES } from "./flows";
import type { Process } from "./flows/types";
import { groupsForOps } from "./screens/shots";
import type { ShotGroup } from "./screens/types";

/**
 * Поиск по «Процессам» (Кирилл 1.01.2027): процесс, этап или экран — одной
 * строкой. Ищем по названиям, пояснениям, рискам и операциям кода.
 */
export type Hit = { kind: "process" | "step" | "screen"; title: string; where: string; to: string };

/** Все экраны процесса — адрес `<схема>/screens`. Шага с таким id нет. */
export const SCREENS = "screens";
/** `<схема>/screens/all` — все сразу; без него экраны идут по одному. */
export const ALL = "all";

/** Экраны стола, которые встречаются в процессе, — по операциям его шагов. */
export const screensOf = (p: Process): ShotGroup[] => [
  ...new Set(p.steps.flatMap((s) => groupsForOps(s.ops))),
];

const plain = (s: string) => s.toLowerCase().replace(/ё/g, "е");
/** «упаковка» находит и «упаковки», и «упаковку»: у длинных слов срезаем окончание. */
const stem = (w: string) => (w.length > 5 ? w.slice(0, -2) : w.length > 4 ? w.slice(0, -1) : w);

/** Этап, в окне которого открываются экраны этого стола. */
const stepWith = (p: Process, g: ShotGroup) =>
  p.steps.find((s) => groupsForOps(s.ops).includes(g))?.id;

type Entry = Hit & { name: string; text: string };

/** Один стол бывает в нескольких процессах: в поиске его кадры — один раз. */
const firstWith = (g: ShotGroup) => PROCESSES.find((p) => screensOf(p).includes(g));

const ENTRIES: Entry[] = PROCESSES.flatMap((p) => {
  const entry = (hit: Hit, more: string[]): Entry => ({
    ...hit,
    // Экран находится и по названию стола: «упаковка» — это все её кадры.
    name: plain(hit.kind === "screen" ? `${hit.title} ${hit.where}` : hit.title),
    text: plain([hit.title, hit.where, ...more].join(" ")),
  });
  return [
    entry({ kind: "process", title: p.title, where: p.group, to: p.id }, [p.sub]),
    ...p.steps.map((s) =>
      entry({ kind: "step", title: s.title, where: p.title, to: `${p.id}/${s.id}` }, [
        s.sub,
        s.more,
        s.who ?? "",
        ...s.rows.flat(),
        ...(s.risks ?? []),
        ...(s.ops ?? []),
        ...(s.api ?? []),
      ]),
    ),
    ...screensOf(p)
      .filter((g) => firstWith(g) === p)
      .flatMap((g) =>
        g.shots.map((x) =>
          entry(
            {
              kind: "screen",
              title: x.title,
              where: `${p.title} · ${g.title}`,
              to: `${p.id}/${stepWith(p, g)}/${x.id}`,
            },
            [x.note, "экран"],
          ),
        ),
      ),
  ];
});

/** Сначала совпавшие названием, потом остальные; внутри — порядок схем. */
export function searchProcesses(query: string, limit = 30): Hit[] {
  const words = plain(query).split(/\s+/).filter(Boolean).map(stem);
  if (!words.length) return [];
  const found = ENTRIES.filter((e) => words.every((w) => e.text.includes(w)));
  const named = (e: Entry) => words.every((w) => e.name.includes(w));
  return [...found.filter(named), ...found.filter((e) => !named(e))].slice(0, limit);
}
