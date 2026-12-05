import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  STATUS_WORD,
  branchOf,
  byOrder,
  sessionUrl,
  type HubMap,
  type MapNode,
  type NodeStatus,
} from "./data";

/** Файл узла — документ репозитория? Тогда его можно открыть во вкладке «Документы». */
function docIdOf(file: string) {
  const m = /(?:^|\/Сервис уклад\/)((?:docs\/.+|CLAUDE|README)\.(?:md|html))$/.exec(file);
  return m ? `repo:${m[1].replace(/^(CLAUDE|README)$/, "$1.md")}` : "";
}

/** Цвет точки статуса — по роли из ДС: блокер красный, проверка жёлтая, готово зелёное. */
const DOT: Record<NodeStatus, string> = {
  now: "bg-primary",
  check: "bg-warning",
  blocked: "bg-destructive",
  question: "bg-warning",
  next: "bg-muted-foreground",
  later: "bg-border",
  done: "bg-success",
};

export function Dot({ s }: { s?: NodeStatus }) {
  return (
    <span className={cn("inline-block size-2 shrink-0 rounded-full", s ? DOT[s] : "bg-border")} />
  );
}

type Tree = {
  kids: Map<string, MapNode[]>;
  hideDone: boolean;
  selected: string;
  onOpen: (id: string) => void;
};

/** Дерево узлов слева, карточка выбранного справа — как папки. */
export function MapTree({
  map,
  selected,
  onOpen,
  onDoc,
}: {
  map: HubMap;
  selected: string;
  onOpen: (id: string) => void;
  onDoc: (id: string) => void;
}) {
  const kids = useMemo(() => {
    const m = new Map<string, MapNode[]>();
    for (const n of map.nodes) if (n.parent) m.set(n.parent, [...(m.get(n.parent) ?? []), n]);
    for (const list of m.values()) list.sort(byOrder);
    return m;
  }, [map]);
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const [hideDone, setHideDone] = useState(true);
  const node = byId.get(selected) ?? byId.get("root");
  const tree: Tree = { kids, hideDone, selected, onOpen };

  const path: MapNode[] = [];
  for (let cur = node; cur && path.length < 20; cur = cur.parent ? byId.get(cur.parent) : undefined)
    path.unshift(cur);

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(260px,340px)_1fr]">
      <aside className="r-window self-start border border-[var(--wh-line)] bg-[var(--wh-tile)] p-3 text-sm">
        <label className="mb-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={hideDone}
            onChange={(e) => setHideDone(e.target.checked)}
          />
          Скрыть готовое
        </label>
        <List parent="root" tree={tree} />
      </aside>
      {node && (
        <article>
          <nav className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {path.map((p, i) => (
              <span key={p.id} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-3" />}
                <button
                  type="button"
                  onClick={() => onOpen(p.id)}
                  className="hover:text-[var(--wh-blue)]"
                >
                  {p.title}
                </button>
              </span>
            ))}
          </nav>
          <h2 className="mt-2 text-2xl font-heading tracking-tight">{node.title}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {node.status && (
              <span className="flex items-center gap-1.5">
                <Dot s={node.status} />
                {STATUS_WORD[node.status]}
              </span>
            )}
            {node.launch && (
              <span>{node.launch === "before" ? "до запуска" : "после запуска"}</span>
            )}
            {node.updated && <span className="tabular-nums">правка {node.updated}</span>}
            {node.session && (
              <a
                href={sessionUrl(node.session) || undefined}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                сессия
              </a>
            )}
            {node.url && (
              <a
                href={node.url}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--wh-blue)] hover:underline"
              >
                ссылка
              </a>
            )}
          </div>
          {node.note && (
            <p className="mt-4 max-w-3xl whitespace-pre-line text-sm leading-relaxed">
              {node.note}
            </p>
          )}
          {!!node.files?.length && (
            <ul className="mt-4">
              {[node.files].flat().map((f) => {
                const doc = docIdOf(f);
                return (
                  <li key={f} className="font-mono text-xs text-muted-foreground">
                    {doc ? (
                      <button
                        type="button"
                        onClick={() => onDoc(doc)}
                        className="text-primary hover:underline"
                      >
                        {f}
                      </button>
                    ) : (
                      f
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <Links map={map} id={node.id} byId={byId} onOpen={onOpen} />
          {!!kids.get(node.id)?.length && (
            <ul className="mt-6 grid gap-2 sm:grid-cols-2">
              {kids.get(node.id)!.map((k) => (
                <li key={k.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(k.id)}
                    className="flex w-full items-center gap-2 rounded-lg border border-[var(--wh-line)] px-3 py-2 text-left text-sm hover:border-[var(--wh-blue)]"
                  >
                    <Dot s={k.status} />
                    <span className="truncate">{k.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>
      )}
    </div>
  );
}

function List({ parent, tree, nested }: { parent: string; tree: Tree; nested?: boolean }) {
  const list = (tree.kids.get(parent) ?? []).filter((n) => !tree.hideDone || n.status !== "done");
  return (
    <ul className={cn(nested && "ml-3 border-l border-[var(--wh-line)] pl-2")}>
      {list.map((n) => (
        <Leaf key={n.id} n={n} tree={tree} />
      ))}
    </ul>
  );
}

function Leaf({ n, tree }: { n: MapNode; tree: Tree }) {
  const [open, setOpen] = useState(false);
  const has = !!tree.kids.get(n.id)?.length;
  return (
    <li>
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-md px-1 py-1",
          tree.selected === n.id
            ? "bg-[var(--wh-soft)] text-[var(--wh-blue)]"
            : "hover:bg-[var(--wh-soft)]",
        )}
      >
        <button
          type="button"
          aria-label="Раскрыть"
          onClick={() => setOpen(!open)}
          className={cn("text-muted-foreground", !has && "invisible")}
        >
          <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
        </button>
        <Dot s={n.status} />
        <button type="button" onClick={() => tree.onOpen(n.id)} className="truncate text-left">
          {n.title}
        </button>
      </div>
      {open && has && <List parent={n.id} tree={tree} nested />}
    </li>
  );
}

function Links(props: {
  map: HubMap;
  id: string;
  byId: Map<string, MapNode>;
  onOpen: (id: string) => void;
}) {
  const { map, id, byId, onOpen } = props;
  const rel = map.links.filter((l) => l.from === id || l.to === id);
  if (!rel.length) return null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-heading">Связи</h3>
      <ul className="mt-2 flex flex-col gap-1 text-sm">
        {rel.map((l) => {
          const other = byId.get(l.from === id ? l.to : l.from);
          if (!other) return null;
          return (
            <li key={l.id} className="text-muted-foreground">
              {l.from === id ? "→" : "←"} {l.kind ?? "связь"}{" "}
              <button
                type="button"
                onClick={() => onOpen(other.id)}
                className="text-[var(--wh-ink)] hover:text-[var(--wh-blue)]"
              >
                {other.title}
              </button>
              {l.note && <span> — {l.note}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** «Осталось до запуска» — карточки по веткам, без сплошного текста; этапы — одной строкой. */
export function LaunchLeft({ map, onOpen }: { map: HubMap; onOpen: (id: string) => void }) {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const left = map.nodes.filter(
    (n) => n.launch === "before" && n.status && n.status !== "done" && n.id !== "launch",
  );
  const groups = new Map<string, MapNode[]>();
  for (const n of left) {
    const b = branchOf(n, byId)?.title ?? "Прочее";
    groups.set(b, [...(groups.get(b) ?? []), n]);
  }
  const stages = [...map.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return (
    <div>
      <ol className="flex flex-wrap gap-2">
        {stages.map((s) => (
          <li
            key={s.id}
            title={s.criteria}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              s.status === "done"
                ? "border-transparent bg-[var(--wh-soft)] text-muted-foreground"
                : "border-[var(--wh-line)]",
              s.status === "now" && "border-[var(--wh-blue)] text-[var(--wh-blue)]",
            )}
          >
            {s.title}
            {s.when && <span className="ml-1 text-muted-foreground">· {s.when}</span>}
          </li>
        ))}
      </ol>
      <p className="mt-6 text-sm text-muted-foreground">Осталось до запуска: {left.length}</p>
      <div className="mt-3 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {[...groups].map(([title, list]) => (
          <section key={title}>
            <h3 className="border-b border-border pb-2 text-base font-heading">
              {title} <span className="text-sm text-muted-foreground">{list.length}</span>
            </h3>
            <ul className="mt-2 flex flex-col gap-1">
              {list.sort(byOrder).map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(n.id)}
                    className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[var(--wh-soft)]"
                  >
                    <Dot s={n.status} />
                    <span className="min-w-0 flex-1">{n.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {STATUS_WORD[n.status!]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
