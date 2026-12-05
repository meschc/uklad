import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { STATUS_TONE, TRACK_TONE } from "@/site/components/roadmap/roadmapColors";
import {
  COLUMN_OF,
  STATUS_WORD,
  branchOf,
  byOrder,
  type Column,
  type HubMap,
  type MapNode,
} from "./data";

/**
 * Карта видом доски — один в один как /roadmap на сайте: те же колонки,
 * карточки, метки и цвета (классы взяты из `RoadmapBoard.tsx`). Тема карточки —
 * ветка карты верхнего уровня, её цвет — из палитры меток сайта по кругу.
 */

const COLUMNS: { id: Column; title: string; hint: string }[] = [
  { id: "idea", title: "Обсуждаем", hint: "Потом, после запуска или без срока" },
  { id: "planned", title: "Запланировали", hint: "Следующее по очереди" },
  { id: "progress", title: "Делаем", hint: "В работе, на проверке, вопросы и блокеры" },
  { id: "done", title: "Готово", hint: "Проверено вживую" },
];

const TONES = Object.values(TRACK_TONE);
const DONE_PREVIEW = 8;

export function MapBoard({ map, onOpen }: { map: HubMap; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [branch, setBranch] = useState<string | null>(null);
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const branches = useMemo(() => map.nodes.filter((n) => n.parent === "root").sort(byOrder), [map]);
  const tone = (id?: string) =>
    TONES[
      Math.max(
        0,
        branches.findIndex((b) => b.id === id),
      ) % TONES.length
    ];

  const leaves = map.nodes.filter((n) => {
    if (!n.status || n.id === "root" || n.parent === "root") return false;
    if (branch && branchOf(n, byId)?.id !== branch) return false;
    const s = q.trim().toLowerCase();
    return !s || `${n.title} ${n.note ?? ""}`.toLowerCase().includes(s);
  });

  return (
    <section>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip on={!branch} onClick={() => setBranch(null)} label="Все" />
        {branches.map((b) => (
          <Chip
            key={b.id}
            on={branch === b.id}
            onClick={() => setBranch(b.id)}
            label={b.title}
            tone={tone(b.id)}
          />
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Поиск по карте"
          className="ml-auto h-9 w-64 rounded-full border border-border bg-background px-4 text-sm outline-none focus:border-[var(--wh-blue)]"
        />
      </div>
      <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => (
          <BoardColumn
            key={col.id}
            col={col}
            items={leaves.filter((n) => COLUMN_OF[n.status!] === col.id).sort(byUpdated)}
            render={(n) => (
              <Card
                node={n}
                branch={branchOf(n, byId)}
                tone={tone(branchOf(n, byId)?.id)}
                onOpen={onOpen}
              />
            )}
          />
        ))}
      </div>
    </section>
  );
}

const byUpdated = (a: MapNode, b: MapNode) => (b.updated ?? "").localeCompare(a.updated ?? "");

function BoardColumn({
  col,
  items,
  render,
}: {
  col: (typeof COLUMNS)[number];
  items: MapNode[];
  render: (n: MapNode) => React.ReactNode;
}) {
  const [all, setAll] = useState(false);
  const cut = col.id === "done" && !all && items.length > DONE_PREVIEW;
  const shown = cut ? items.slice(0, DONE_PREVIEW) : items;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-baseline gap-2 border-b border-border pb-2">
        <span className={cn("size-2.5 shrink-0 self-center rounded-full", STATUS_TONE[col.id])} />
        <h3 className="text-base font-heading tracking-tight">{col.title}</h3>
        <span className="text-sm tabular-nums text-muted-foreground">{items.length}</span>
      </div>
      <p className="mt-2 text-xs leading-snug text-muted-foreground">{col.hint}</p>
      <ul className="mt-3 flex flex-col gap-3">
        {shown.map((n) => (
          <li key={n.id}>{render(n)}</li>
        ))}
      </ul>
      {cut && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-3 h-9 rounded-full bg-[var(--wh-soft)] text-sm font-medium transition-colors hover:text-[var(--wh-blue)]"
        >
          Показать все {items.length}
        </button>
      )}
    </div>
  );
}

function Card({
  node,
  branch,
  tone,
  onOpen,
}: {
  node: MapNode;
  branch?: MapNode;
  tone: string;
  onOpen: (id: string) => void;
}) {
  return (
    <article className="r-window relative h-full border border-[var(--wh-line)] bg-[var(--wh-tile)] p-4 transition-colors hover:border-[var(--wh-blue)]">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{STATUS_WORD[node.status!]}</span>
        {node.launch === "before" && <span>· до запуска</span>}
        {node.updated && <span className="ml-auto tabular-nums">{node.updated}</span>}
      </div>
      <h4 className="mt-2 text-sm font-heading leading-snug">
        <button
          type="button"
          onClick={() => onOpen(node.id)}
          className="text-left after:absolute after:inset-0 hover:text-[var(--wh-blue)] focus-visible:outline-none"
        >
          {node.title}
        </button>
      </h4>
      {node.note && (
        <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
          {node.note}
        </p>
      )}
      {branch && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className={tone}>{branch.title}</span>
        </div>
      )}
    </article>
  );
}

function Chip({
  label,
  on,
  onClick,
  tone,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  tone?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "inline-flex h-8 items-center rounded-full px-3 text-sm font-medium transition-colors",
        on
          ? (tone ?? "bg-[var(--wh-ink)] text-[var(--wh-ground)]")
          : "text-[var(--wh-ink)] hover:bg-[var(--wh-soft)]",
      )}
    >
      {label}
    </button>
  );
}
