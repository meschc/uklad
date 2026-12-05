import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  STATUS_WORD,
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

/**
 * Карточка узла карты: путь, статус, заметка, файлы, связи, дочерние узлы.
 * Одна и та же — справа от дерева на «Карте» и в панели справа на «Узлах»,
 * «Доске» и «До запуска».
 */
export function NodeCard({
  map,
  id,
  onOpen,
  onDoc,
}: {
  map: HubMap;
  id: string;
  onOpen: (id: string) => void;
  onDoc: (id: string) => void;
}) {
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const node = byId.get(id) ?? byId.get("root");
  if (!node) return null;
  const kids = map.nodes.filter((n) => n.parent === node.id).sort(byOrder);
  const path: MapNode[] = [];
  for (
    let cur: MapNode | undefined = node;
    cur && path.length < 20;
    cur = cur.parent ? byId.get(cur.parent) : undefined
  )
    path.unshift(cur);

  return (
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
        {node.launch && <span>{node.launch === "before" ? "до запуска" : "после запуска"}</span>}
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
        <p className="mt-4 max-w-3xl whitespace-pre-line text-sm leading-relaxed">{node.note}</p>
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
      {!!kids.length && (
        <ul className="mt-6 grid gap-2 sm:grid-cols-2">
          {kids.map((k) => (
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
