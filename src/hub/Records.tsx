import { useEffect, useMemo, useRef, useState } from "react";
import { Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { cn } from "@/lib/utils";
import type { CodeFacts } from "./codeFacts";
import { loadDemo, loadFacts, loadSchema, type DemoData, type Table } from "./data";
import { PROCESSES } from "./flows";
import { TABLES } from "./flows/values";
import { CARD_W, ListCard, RecordCard, type Open } from "./RecordCards";
import { buildGraph, timeOf, type Graph, type Group } from "./recordGraph";
import { FIELDS, HIDDEN, TYPES, typeOf, type RecordType } from "./recordTypes";
import { Crumbs, TILES, Zoom } from "./ui";
import { dots, useCanvas } from "./useCanvas";

/**
 * «Данные» (Кирилл 28.12): начать с любой карточки и идти по связям —
 * сотрудник, его журнал, товар, тара, другой товар. Пройденное остаётся на
 * холсте. Записи — демо-склад (`demoSet.ts`), связи находит `recordGraph.ts`.
 */
export function Records(props: {
  at: string;
  onGo: (n: string) => void;
  onTable: (id: string) => void;
  onStep: (at: string) => void;
}) {
  const { at, onGo } = props;
  const [data, setData] = useState<DemoData | null>(null);
  const [facts, setFacts] = useState<CodeFacts | null>(null);
  const [tables, setTables] = useState<Table[]>([]);
  const [error, setError] = useState("");
  /** «Начать заново»: холст собирается с чистого листа. */
  const [round, setRound] = useState(0);
  const [isAbout, setAbout] = useState(false);
  useEffect(() => {
    loadDemo().then(setData, (e: Error) => setError(e.message));
    loadFacts().then(setFacts, () => {});
    loadSchema().then(setTables, () => {});
  }, []);
  const g = useMemo(() => data && buildGraph(data), [data]);
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        Демо-склад не собрался: {error}
      </p>
    );
  if (!g || !data) return <p className="text-sm text-muted-foreground">Собираю демо-склад…</p>;
  const t = TYPES.find((x) => x.id === at);
  if (!t) return <Start g={g} tables={tables} onGo={onGo} onTable={props.onTable} />;
  return (
    <>
      <Walk key={`${t.id} ${round}`} g={g} type={t} onReset={() => setRound(round + 1)} />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-4">
        <div className="pointer-events-auto rounded-lg bg-background/90 px-2 py-1">
          <Crumbs path={[{ label: "Все данные", to: "root" }]} onGo={onGo} />
          <h1 className="text-xl font-semibold tracking-tight">{t.many}</h1>
        </div>
        <Button
          className="pointer-events-auto"
          size="sm"
          variant="outline"
          onClick={() => setAbout(true)}
        >
          Что хранится и кто записывает
        </Button>
      </div>
      {isAbout && (
        <About
          type={t}
          notes={(data.fields[t.id] ?? []).filter((n) => !HIDDEN.has(n.name))}
          facts={facts}
          onClose={() => setAbout(false)}
          onStep={props.onStep}
          onTable={props.onTable}
        />
      )}
    </>
  );
}

function Start(props: {
  g: Graph;
  tables: Table[];
  onGo: (n: string) => void;
  onTable: (id: string) => void;
}) {
  const known = new Set(TYPES.map((t) => t.table));
  const rest = props.tables.filter((t) => !known.has(t.id) && t.schema !== "meta");
  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="text-base font-heading">С чего начать</h2>
        <div className={TILES}>
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => props.onGo(t.id)}
              className="rounded-xl flex items-start gap-3 border border-border bg-card p-4 text-left transition-colors hover:border-primary"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <t.icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-heading leading-snug">{t.many}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{t.about}</span>
              </span>
              <span className="text-sm tabular-nums text-muted-foreground">
                {props.g.sets[t.id]?.length ?? 0}
              </span>
            </button>
          ))}
        </div>
      </section>
      {rest.length > 0 && (
        <section>
          <h2 className="text-base font-heading">Ещё в базе</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Входы, счета, чаты и прочее. В демо этих записей нет, видно только устройство таблицы.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {rest.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.id}
                onClick={() => props.onTable(t.id)}
                className="rounded-md bg-muted px-2 py-1 text-xs hover:text-primary"
              >
                {TABLES[t.id] ?? t.name}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

type Node = { key: string; at: [number, number] } & (
  { id: string } | { list: Group; of?: string; typeId: string }
);
/** `dy` — от какой строки карточки идёт линия, считая от её верха. */
type Edge = { from: string; to: string; dy: number };
const STEP = CARD_W + 96;
const GUESS = 420;

function Walk({ g, type, onReset }: { g: Graph; type: RecordType; onReset: () => void }) {
  const { box, view, grabbing, zoomBy, fitBox, bring } = useCanvas();
  const first = (): Node => ({
    key: "start",
    at: [32, 104],
    typeId: type.id,
    list: {
      key: type.id,
      label: type.many,
      refs: [...(g.sets[type.id] ?? [])]
        .sort((a, b) => (type.isEvent ? timeOf(b) - timeOf(a) : 0))
        .map((r) => ({ type: type.id, id: r.id, field: "" })),
    },
  });
  const [nodes, setNodes] = useState<Node[]>(() => [first()]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [last, setLast] = useState("start");
  const world = useRef<HTMLDivElement>(null);
  const heightOf = (key: string) =>
    world.current?.querySelector<HTMLElement>(`[data-node="${key}"] [data-card]`)?.offsetHeight ??
    GUESS;

  const open =
    (from: Node): Open =>
    (what, el) => {
      const card = el.closest<HTMLElement>("[data-card]")!;
      const dy = (el.getBoundingClientRect().top - card.getBoundingClientRect().top) / view.k + 14;
      const key = "ref" in what ? what.ref.id : `${what.of} ${what.list.key}`;
      const known = nodes.find((n) => n.key === key);
      if (!edges.some((e) => e.from === from.key && e.to === key) && key !== from.key)
        setEdges((s) => [...s, { from: from.key, to: key, dy }]);
      setLast(key);
      if (known) return bring({ x: known.at[0], y: known.at[1], w: CARD_W, h: heightOf(key) });
      // Справа от карточки, ниже того, что в этом столбце уже стоит.
      const x = from.at[0] + STEP;
      let y = from.at[1];
      const near = nodes
        .filter((n) => Math.abs(n.at[0] - x) < CARD_W + 24)
        .sort((a, b) => a.at[1] - b.at[1]);
      for (const n of near) {
        const bottom = n.at[1] + heightOf(n.key) + 32;
        if (y < bottom && y + GUESS > n.at[1]) y = bottom;
      }
      const node: Node =
        "ref" in what
          ? { key, at: [x, y], id: what.ref.id }
          : { key, at: [x, y], list: what.list, of: what.of, typeId: what.list.refs[0].type };
      setNodes((s) => [...s, node]);
      bring({ x, y, w: CARD_W, h: GUESS });
    };

  /** Убрать карточку и всё, что открыли только через неё. */
  const close = (key: string) => {
    const left = edges.filter((e) => e.from !== key && e.to !== key);
    const seen = new Set(["start"]);
    for (let grew = true; grew;) {
      grew = false;
      for (const e of left)
        if (seen.has(e.from) && !seen.has(e.to)) {
          seen.add(e.to);
          grew = true;
        }
    }
    setNodes((s) => s.filter((n) => seen.has(n.key)));
    setEdges(left.filter((e) => seen.has(e.from) && seen.has(e.to)));
  };
  const at = new Map(nodes.map((n) => [n.key, n.at]));
  const whole = () => {
    const [x, y] = [0, 1].map((i) => Math.min(...nodes.map((n) => n.at[i])) - 32);
    const right = Math.max(...nodes.map((n) => n.at[0] + CARD_W)) + 32;
    const bottom = Math.max(...nodes.map((n) => n.at[1] + heightOf(n.key))) + 64;
    return { x, y: y - 72, w: right - x, h: bottom - y + 72 };
  };

  return (
    <div
      ref={box}
      style={dots(view)}
      className={cn(
        "absolute inset-0 touch-none overflow-hidden",
        grabbing ? "cursor-grabbing select-none" : "cursor-grab",
      )}
    >
      <div
        ref={world}
        className="absolute left-0 top-0 size-0"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
          transformOrigin: "0 0",
        }}
      >
        <svg width="1" height="1" className="absolute left-0 top-0 overflow-visible" aria-hidden>
          {edges.map((e) => {
            const [a, b] = [at.get(e.from), at.get(e.to)];
            if (!a || !b) return null;
            const isBack = b[0] < a[0] + CARD_W;
            const [x1, y1] = [a[0] + CARD_W, a[1] + e.dy];
            const [x2, y2] = [isBack ? b[0] + CARD_W : b[0], b[1] + 30];
            const bend = isBack ? x2 + 72 : x2 - 48;
            return (
              <g key={`${e.from} ${e.to}`} className="text-primary">
                <path
                  d={`M${x1} ${y1} C${x1 + 48} ${y1} ${bend} ${y2} ${x2} ${y2}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeOpacity={e.to === last ? 1 : 0.35}
                />
                <circle cx={x2} cy={y2} r={4} fill="currentColor" />
              </g>
            );
          })}
        </svg>
        {nodes.map((n) => {
          const frame = {
            at: n.at,
            zoom: view.k,
            isLast: n.key === last,
            onMove: (to: [number, number]) =>
              setNodes((s) => s.map((x) => (x.key === n.key ? { ...x, at: to } : x))),
            onClose: n.key === "start" ? undefined : () => close(n.key),
            open: open(n),
            g,
          };
          return (
            <div key={n.key} data-node={n.key}>
              {"id" in n ? (
                <RecordCard {...frame} id={n.id} />
              ) : (
                <ListCard
                  {...frame}
                  group={n.list}
                  of={n.of}
                  icon={typeOf(n.typeId).icon}
                  kind={n.of ? nameOf(g, n.of) : "Демо-склад"}
                />
              )}
            </div>
          );
        })}
      </div>
      <div data-grab className="absolute bottom-3 right-3 flex cursor-auto items-center gap-1">
        {nodes.length > 1 && (
          <Button size="sm" variant="outline" onClick={onReset}>
            <Undo2 /> Начать заново
          </Button>
        )}
        <Zoom k={view.k} zoomBy={zoomBy} onFit={() => fitBox(whole())} />
      </div>
    </div>
  );
}

const nameOf = (g: Graph, id: string) => {
  const { type, row } = g.byId.get(id)!;
  return `${typeOf(type).one}: ${String(row[typeOf(type).title[0]] ?? "")}`;
};

/** Какие поля у записи и какие шаги процессов её меняют — то и другое из кода. */
function About(props: {
  type: RecordType;
  notes: DemoData["fields"][string];
  facts: CodeFacts | null;
  onClose: () => void;
  onStep: (at: string) => void;
  onTable: (id: string) => void;
}) {
  const { type: t, notes, facts } = props;
  const isOwn = t.table !== RECORDS;
  const stepsWhere = (hit: (f: CodeFacts["steps"][string]) => boolean) =>
    PROCESSES.flatMap((p) =>
      p.steps
        .filter((s) => facts && hit(facts.steps[`${p.id}/${s.id}`]))
        .map((s) => ({ at: `${p.id}/${s.id}`, title: s.title, process: p.title })),
    );
  const writers = stepsWhere((f) => f.data.includes(t.id) || (isOwn && f.writes.includes(t.table)));
  const readers = isOwn ? stepsWhere((f) => f.reads.includes(t.table)) : [];
  return (
    <DialogShell size="lg" scroll onClose={props.onClose}>
      <DialogHeader>
        <h2 className="text-sm font-semibold">{t.many}: что хранится и кто записывает</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Закрыть"
          onClick={props.onClose}
        >
          <X />
        </Button>
      </DialogHeader>
      <div className="flex flex-col gap-6 overflow-y-auto px-5 py-4 text-sm">
        <Steps title="Кто записывает" steps={writers} onStep={props.onStep} />
        {readers.length > 0 && (
          <Steps title="Где используется" steps={readers} onStep={props.onStep} />
        )}
        {notes.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-xs text-muted-foreground">Что хранится, {notes.length}</h3>
            <dl>
              {notes.map((n) => (
                <div key={n.name} className="border-b border-border py-1.5">
                  <dt>
                    {FIELDS[n.name] ?? n.name}{" "}
                    <span className="font-mono text-xs text-muted-foreground">{n.name}</span>
                  </dt>
                  {n.note && <dd className="text-xs text-muted-foreground">{n.note}</dd>}
                </div>
              ))}
            </dl>
          </section>
        )}
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => props.onTable(t.table)}
        >
          Таблица в базе
        </Button>
      </div>
    </DialogShell>
  );
}
/** Общая таблица работы склада: по ней не понять, какой вид записей меняли. */
const RECORDS = "uklad.cabinet_records";

function Steps(props: {
  title: string;
  steps: { at: string; title: string; process: string }[];
  onStep: (at: string) => void;
}) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs text-muted-foreground">
        {props.title}, {props.steps.length}
      </h3>
      {props.steps.map((s) => (
        <button
          key={s.at}
          type="button"
          onClick={() => props.onStep(s.at)}
          className="flex w-full justify-between gap-3 border-b border-border py-1.5 text-left hover:text-primary"
        >
          <span>{s.title}</span>
          <span className="text-muted-foreground">{s.process}</span>
        </button>
      ))}
      {!props.steps.length && <p>На схемах процессов такого шага пока нет.</p>}
    </section>
  );
}
