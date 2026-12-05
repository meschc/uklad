import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { TRACK_COLORS } from "@/site/components/roadmap/roadmapColors";
import { STATUS_WORD, byOrder, type HubMap, type MapNode } from "./data";
import { Dot } from "./NodeCard";

/**
 * Карта узлами — как была в артефакте: корень в центре, слева разработка,
 * справа смысл, ветки расходятся линиями. Клик по стрелке раскрывает ветку,
 * по названию — открывает узел карточкой на вкладке «Карта».
 * Размеры узлов фиксированы, поэтому раскладка считается без замеров DOM.
 */

const NODE_W = 210;
const ROOT_W = 150;
const COL_W = 250;
const ROW_H = 40;
const NODE_H = 30;
const PAD = 24;
const HEAD = 28;

type Side = "dev" | "sense";
type Placed = { n: MapNode; side: Side; depth: number; row: number; kids: number };
type Layout = { items: Placed[]; rows: number; depth: number };

const SIDE_TITLE: Record<Side, string> = { dev: "Разработка", sense: "Смысл" };
const ACCENTS = Object.values(TRACK_COLORS).map((t) => t.dot);

function layoutSide(
  side: Side,
  roots: MapNode[],
  kidsOf: (id: string) => MapNode[],
  open: Set<string>,
): Layout {
  const items: Placed[] = [];
  let next = 0;
  let maxDepth = 0;
  const walk = (n: MapNode, depth: number): number => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = kidsOf(n.id);
    const shown = open.has(n.id) ? kids : [];
    const rows = shown.map((k) => walk(k, depth + 1));
    const row = rows.length ? (rows[0] + rows[rows.length - 1]) / 2 : next++;
    items.push({ n, side, depth, row, kids: kids.length });
    return row;
  };
  roots.forEach((r) => walk(r, 1));
  return { items, rows: next, depth: maxDepth };
}

export function MapNodes({ map, onOpen }: { map: HubMap; onOpen: (id: string) => void }) {
  const [hideDone, setHideDone] = useState(true);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const byParent = useMemo(() => {
    const m = new Map<string, MapNode[]>();
    for (const n of map.nodes) if (n.parent) m.set(n.parent, [...(m.get(n.parent) ?? []), n]);
    for (const list of m.values()) list.sort(byOrder);
    return m;
  }, [map]);
  const kidsOf = (id: string) =>
    (byParent.get(id) ?? []).filter((n) => !hideDone || n.status !== "done");
  const branches = kidsOf("root");
  const accent = new Map(branches.map((b, i) => [b.id, ACCENTS[i % ACCENTS.length]]));
  const root = map.nodes.find((n) => n.id === "root");

  const L = layoutSide(
    "dev",
    branches.filter((b) => b.side === "dev"),
    kidsOf,
    open,
  );
  const R = layoutSide(
    "sense",
    branches.filter((b) => b.side !== "dev"),
    kidsOf,
    open,
  );
  const rows = Math.max(L.rows, R.rows, 1);
  const cx = PAD + L.depth * COL_W + ROOT_W / 2;
  const W = cx + ROOT_W / 2 + R.depth * COL_W + PAD;
  const H = HEAD + PAD * 2 + rows * ROW_H;
  const offset = (lay: Layout) => (rows - lay.rows) / 2;
  const cy = HEAD + PAD + ((rows - 1) / 2) * ROW_H + NODE_H / 2;

  /** Левый край узла по глубине: слева узлы идут от центра влево. */
  const nodeX = (p: Placed) =>
    p.side === "dev"
      ? cx - ROOT_W / 2 - (p.depth - 1) * COL_W - (COL_W - NODE_W) - NODE_W
      : cx + ROOT_W / 2 + (p.depth - 1) * COL_W + (COL_W - NODE_W);
  const nodeY = (p: Placed) => HEAD + PAD + (p.row + offset(p.side === "dev" ? L : R)) * ROW_H;
  const all = [...L.items, ...R.items];
  const geo = new Map(all.map((p) => [p.n.id, { x: nodeX(p), y: nodeY(p) + NODE_H / 2, p }]));

  const toggle = (id: string) =>
    setOpen((s) => {
      const copy = new Set(s);
      if (copy.has(id)) copy.delete(id);
      else copy.add(id);
      return copy;
    });
  const expandAll = () =>
    setOpen(new Set(map.nodes.filter((n) => byParent.has(n.id)).map((n) => n.id)));

  const edge = (p: Placed) => {
    const g = geo.get(p.n.id)!;
    const parent = p.depth === 1 ? null : geo.get(p.n.parent ?? "");
    const dev = p.side === "dev";
    const x1 = parent
      ? dev
        ? parent.x
        : parent.x + NODE_W
      : dev
        ? cx - ROOT_W / 2
        : cx + ROOT_W / 2;
    const y1 = parent ? parent.y : cy;
    const x2 = dev ? g.x + NODE_W : g.x;
    const mid = (x1 + x2) / 2;
    return `M${x1},${y1} C${mid},${y1} ${mid},${g.y} ${x2},${g.y}`;
  };
  const branchOfPlaced = (p: Placed) => {
    let cur: MapNode | undefined = p.n;
    for (let i = 0; cur && cur.parent !== "root" && i < 20; i++)
      cur = map.nodes.find((n) => n.id === cur!.parent);
    return cur?.id ?? "";
  };

  return (
    <section>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2 text-muted-foreground">
          <input
            type="checkbox"
            checked={hideDone}
            onChange={(e) => setHideDone(e.target.checked)}
          />
          Скрыть готовое
        </label>
        <button type="button" onClick={expandAll} className="text-[var(--wh-blue)] hover:underline">
          Раскрыть всё
        </button>
        <button
          type="button"
          onClick={() => setOpen(new Set())}
          className="text-[var(--wh-blue)] hover:underline"
        >
          Свернуть
        </button>
        <Legend />
      </div>
      <div className="r-window mt-3 overflow-auto border border-[var(--wh-line)] bg-[var(--wh-tile)]">
        <div className="relative" style={{ width: W, height: H }}>
          <svg width={W} height={H} className="absolute inset-0" aria-hidden>
            {all.map((p) => (
              <path
                key={p.n.id}
                d={edge(p)}
                fill="none"
                className="stroke-[hsl(var(--border))]"
                strokeWidth={1.5}
              />
            ))}
          </svg>
          {L.depth > 0 && <SideHead side="dev" x={cx - ROOT_W / 2 - COL_W} />}
          {R.depth > 0 && <SideHead side="sense" x={cx + ROOT_W / 2 + (COL_W - NODE_W)} />}
          {root && (
            <button
              type="button"
              onClick={() => onOpen("root")}
              style={{ left: cx - ROOT_W / 2, top: cy - 20, width: ROOT_W, height: 40 }}
              className="absolute grid place-items-center rounded-xl bg-primary font-heading text-primary-foreground shadow-sm"
            >
              {root.title}
            </button>
          )}
          {all.map((p) => (
            <NodeBox
              key={p.n.id}
              p={p}
              x={nodeX(p)}
              y={nodeY(p)}
              accent={accent.get(branchOfPlaced(p)) ?? "bg-border"}
              isOpen={open.has(p.n.id)}
              onToggle={() => toggle(p.n.id)}
              onOpen={() => onOpen(p.n.id)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function SideHead({ side, x }: { side: Side; x: number }) {
  return (
    <span
      style={{ left: x, top: PAD / 2, width: NODE_W }}
      className={cn(
        "absolute text-xs uppercase tracking-wide text-muted-foreground",
        side === "dev" && "text-right",
      )}
    >
      {side === "dev" ? `← ${SIDE_TITLE.dev}` : `${SIDE_TITLE.sense} →`}
    </span>
  );
}

function NodeBox(props: {
  p: Placed;
  x: number;
  y: number;
  accent: string;
  isOpen: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const { p, accent } = props;
  const dev = p.side === "dev";
  const Arrow = dev === props.isOpen ? ChevronRight : ChevronLeft;
  const toggle = p.kids > 0 && (
    <button
      type="button"
      onClick={props.onToggle}
      title={props.isOpen ? "Свернуть" : `Раскрыть · ${p.kids}`}
      className="flex h-full shrink-0 items-center gap-0.5 px-1.5 text-xs tabular-nums text-muted-foreground hover:text-[var(--wh-blue)]"
    >
      {!dev && !props.isOpen && p.kids}
      <Arrow className="size-3.5" />
      {dev && !props.isOpen && p.kids}
    </button>
  );
  return (
    <div
      style={{ left: props.x, top: props.y, width: NODE_W, height: NODE_H }}
      className={cn(
        "absolute flex items-center overflow-hidden rounded-lg border bg-background text-xs shadow-sm",
        p.depth === 1 ? "border-[var(--wh-blue)] font-semibold" : "border-[var(--wh-line)]",
        dev && "flex-row-reverse",
      )}
    >
      <span className={cn("h-full w-1 shrink-0", accent)} />
      <button
        type="button"
        onClick={props.onOpen}
        title={`${p.n.title}${p.n.status ? ` · ${STATUS_WORD[p.n.status]}` : ""}`}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1.5 px-2 hover:text-[var(--wh-blue)]",
          dev && "flex-row-reverse text-right",
        )}
      >
        <Dot s={p.n.status} />
        <span className="truncate">{p.n.title}</span>
        {p.n.url && <ExternalLink className="size-3 shrink-0 text-muted-foreground" />}
      </button>
      {toggle}
    </div>
  );
}

function Legend() {
  const items = ["now", "check", "blocked", "next", "later", "done"] as const;
  return (
    <span className="ml-auto flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      {items.map((s) => (
        <span key={s} className="flex items-center gap-1">
          <Dot s={s} />
          {STATUS_WORD[s]}
        </span>
      ))}
    </span>
  );
}
