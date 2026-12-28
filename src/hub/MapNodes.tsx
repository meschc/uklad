import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Flag, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import { STATUS_WORD, type HubMap, type NodeStatus } from "./data";
import { LaunchTag } from "./LaunchTag";
import { Dot } from "./NodeCard";
import { dots, useCanvas } from "./useCanvas";
import "./map.css";
import {
  GAP,
  HEAD,
  NODE_H,
  NODE_MAX,
  ROOT_W,
  indexMap,
  layoutMap,
  pickLinks,
  touches,
  type Filter,
  type LinkKind,
  type LinkMode,
  type Placed,
  type Side,
} from "./mapLayout";

/**
 * «Карта» — в том виде, в каком была артефактом (Кирилл 28.12: «раньше было
 * лучше»): «Уклад» в центре, спокойные узлы по ширине текста, рамка только у
 * веток, холст тянется и масштабируется, связи пунктиром. Числа раскладки —
 * `mapLayout.ts`, холст — `useCanvas.ts`. Клик открывает узел панелью справа.
 */

const STATUSES: NodeStatus[] = ["now", "blocked", "check", "question", "next", "later", "done"];
const SIDES: [Side, string][] = [
  ["dev", "← Разработка"],
  ["sense", "Смысл и маркетинг →"],
];
const GLIDE_MS = 320;
const LINK: Record<LinkKind, { word: string; line: string; dash: string }> = {
  blocks: { word: "блокирует", line: "text-destructive", dash: "6 4" },
  affects: { word: "влияет", line: "text-primary", dash: "2 4" },
  touches: { word: "связано", line: "text-muted-foreground", dash: "1 3" },
};
const KINDS = Object.keys(LINK) as LinkKind[];
const MODES = [
  { value: "off", label: "Без связей" },
  { value: "sel", label: "Главные" },
  { value: "all", label: "Все связи" },
] satisfies { value: LinkMode; label: string }[];

/** Линию рисует атрибут, а плавно ведёт одноимённое свойство CSS (есть в Chrome и Яндексе). */
const line = (d: string) => ({ d, style: { d: `path("${d}")` } as React.CSSProperties });

const flip = <T,>(set: Set<T>, v: T) => {
  const copy = new Set(set);
  if (!copy.delete(v)) copy.add(v);
  return copy;
};

export function MapNodes({
  map,
  selected,
  onOpen,
}: {
  map: HubMap;
  selected: string;
  onOpen: (id: string) => void;
}) {
  const [show, setShow] = useState(() => new Set<NodeStatus>(STATUSES.filter((s) => s !== "done")));
  const [before, setBefore] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [mode, setMode] = useState<LinkMode>("sel");
  const { box, view, grabbing, zoomBy, shift, fit, reveal } = useCanvas();
  const ix = useMemo(() => indexMap(map), [map]);

  // Узел, открытый по ссылке, раскрываем вместе с его веткой.
  const [shown, setShown] = useState("root");
  if (shown !== selected) {
    setShown(selected);
    const node = ix.byId.get(selected);
    const up: string[] = [];
    for (let p = node?.parent; p && up.length < 20; p = ix.byId.get(p)?.parent) up.push(p);
    setOpen((s) => new Set([...s, ...up]));
    const status = node?.parent ? node.status : undefined;
    if (status) setShow((s) => new Set([...s, status]));
    if (node?.parent && node.launch !== "before") setBefore(false);
  }

  const filter = useMemo<Filter>(
    () => (n) => (!before || n.launch === "before") && (!n.status || show.has(n.status)),
    [show, before],
  );
  const lay = useMemo(() => layoutMap(ix, filter, open), [ix, filter, open]);
  const links = useMemo(
    () => pickLinks(map, ix, lay.items, mode, selected),
    [map, ix, lay, mode, selected],
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of map.nodes)
      if (n.status && (!before || n.launch === "before"))
        m.set(n.status, (m.get(n.status) ?? 0) + 1);
    return m;
  }, [map, before]);

  // Ширину узла задаёт текст, поэтому концы линий меряем уже в DOM.
  const els = useRef(new Map<string, HTMLElement>());
  const [widths, setWidths] = useState<Map<string, number>>(() => new Map());
  useLayoutEffect(() => {
    const measure = () =>
      setWidths(new Map([...els.current].map(([id, el]) => [id, el.offsetWidth])));
    measure();
    // Шрифт мог доехать после первого замера.
    void document.fonts.ready.then(measure);
  }, [lay]);

  const fitted = useRef(false);
  const revealed = useRef("root");
  useLayoutEffect(() => {
    if (!fitted.current) fit(lay);
    fitted.current = true;
    if (revealed.current === selected) return;
    revealed.current = selected;
    const p = lay.items.find((i) => i.n.id === selected);
    if (p) reveal(p.inner, p.cy);
  }, [fit, reveal, lay, selected]);

  // Раскрытие и свёртывание — движением: оставшиеся узлы и линии едут на новое
  // место, новые выезжают от своей ветки, лишние гаснут. Вне этого холст
  // двигается без задержки — иначе он отставал бы от руки.
  const [gliding, setGliding] = useState<Placed[] | null>(null);
  useEffect(() => {
    if (!gliding) return;
    const t = setTimeout(() => setGliding(null), GLIDE_MS);
    return () => clearTimeout(t);
  }, [gliding]);
  const glide = (next: Set<string>) => {
    const stay = new Set(layoutMap(ix, filter, next).items.map((i) => i.n.id));
    setGliding(lay.items.filter((i) => !stay.has(i.n.id)));
    setOpen(next);
  };
  const move =
    gliding && "motion-safe:transition-all motion-safe:duration-slow motion-safe:ease-out-soft";

  /** Раскрыли ветку — она остаётся под курсором, хотя карта вокруг переложилась. */
  const toggle = (p: Placed) => {
    const next = flip(open, p.n.id);
    // Раскрыта одна ветка на уровне стороны: две больших разъехались бы на экраны.
    if (next.has(p.n.id))
      for (const i of lay.items)
        if (i.side === p.side && i.n.parent === p.n.parent && i !== p) next.delete(i.n.id);
    const after = layoutMap(ix, filter, next).items.find((i) => i.n.id === p.n.id);
    if (after) shift(0, (p.cy - after.cy) * view.k);
    glide(next);
  };

  const at = new Map(lay.items.map((p) => [p.n.id, p]));
  /** Верх первой колонки: подпись стороны стоит над ветками, а не над всей высотой карты. */
  const topOf = (side: Side) =>
    Math.min(0, ...lay.items.filter((p) => p.side === side && p.depth === 1).map((p) => p.cy)) -
    NODE_H / 2;
  const curve = (p: Placed) => {
    const dir = p.side === "dev" ? -1 : 1;
    const parent = p.depth > 1 ? at.get(p.n.parent ?? "") : undefined;
    const x1 = parent
      ? parent.inner + dir * (widths.get(parent.n.id) ?? NODE_MAX)
      : (dir * ROOT_W) / 2;
    const y1 = parent?.cy ?? 0;
    const mx = (x1 + p.inner) / 2;
    return `M${x1} ${y1} C${mx} ${y1} ${mx} ${p.cy} ${p.inner} ${p.cy}`;
  };
  const arc = (from: string, to: string) => {
    const a = at.get(from)!;
    const b = at.get(to)!;
    const k = Math.max(60, Math.abs(b.inner - a.inner) / 3, Math.abs(b.cy - a.cy) * 0.25);
    const out = (p: Placed) => p.inner + (p.side === "dev" ? k : -k);
    return `M${a.inner} ${a.cy} C${out(a)} ${a.cy} ${out(b)} ${b.cy} ${b.inner} ${b.cy}`;
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={show.has(s)}
            title={
              show.has(s) ? "Показаны — нажмите, чтобы скрыть" : "Скрыты — нажмите, чтобы показать"
            }
            onClick={() => setShow((v) => flip(v, s))}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors hover:bg-muted",
              show.has(s) ? "border-border" : "border-transparent text-muted-foreground opacity-60",
            )}
          >
            <Dot s={s} />
            {STATUS_WORD[s]}
            <span className="tabular-nums text-muted-foreground">{counts.get(s) ?? 0}</span>
          </button>
        ))}
        <LaunchTag map={map} on={before} onChange={setBefore} />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented
            value={mode}
            options={MODES}
            onChange={setMode}
            ariaLabel="Какие связи показать"
          />
        </span>
      </div>
      <div
        ref={box}
        style={dots(view)}
        className={cn(
          "relative min-h-[420px] flex-1 touch-none select-none overflow-hidden rounded-xl border border-border bg-card",
          grabbing ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <div
          className={cn("absolute left-0 top-0 size-0", move)}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
        >
          <svg width="1" height="1" className="absolute left-0 top-0 overflow-visible" aria-hidden>
            <defs>
              {KINDS.map((k) => (
                <marker
                  key={k}
                  id={`map-${k}`}
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                  className={LINK[k].line}
                >
                  <path d="M0 0 L8 4 L0 8 z" fill="currentColor" />
                </marker>
              ))}
            </defs>
            <g fill="none" stroke="hsl(var(--border))" strokeWidth={1.5}>
              {lay.items.map((p) => (
                <path key={p.n.id} {...line(curve(p))} className={cn(move, "animate-fade-in")} />
              ))}
            </g>
            {links.map((l) => (
              <path
                key={l.key}
                {...line(arc(l.from, l.to))}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeDasharray={LINK[l.kind].dash}
                markerEnd={`url(#map-${l.kind})`}
                className={cn(LINK[l.kind].line, move, l.dim ? "opacity-10" : "opacity-60")}
              />
            ))}
          </svg>
          {SIDES.map(([side, title]) => (
            <span
              key={side}
              style={{
                top: lay.items.length ? topOf(side) - HEAD : 0,
                [side === "dev" ? "right" : "left"]: ROOT_W / 2 + GAP,
              }}
              className={cn(
                "absolute whitespace-nowrap text-xs font-medium text-muted-foreground",
                move,
              )}
            >
              {title}
            </span>
          ))}
          <button
            type="button"
            onClick={() => onOpen("root")}
            style={{ left: -ROOT_W / 2, top: -20, width: ROOT_W }}
            className="absolute h-10 rounded-full bg-foreground text-base font-semibold text-background"
          >
            {ix.byId.get("root")?.title ?? "Уклад"}
          </button>
          {lay.items.map((p) => (
            <NodeBox
              key={p.n.id}
              ref_={(el) => {
                if (el) els.current.set(p.n.id, el);
                else els.current.delete(p.n.id);
              }}
              p={p}
              isOpen={open.has(p.n.id)}
              isSelected={p.n.id === selected}
              links={map.links.filter((l) => touches(ix, l, p.n.id)).length}
              onToggle={() => toggle(p)}
              onOpen={() => onOpen(p.n.id)}
              move={move}
            />
          ))}
          {gliding?.map((p) => (
            <NodeBox key={`out-${p.n.id}`} p={p} links={0} isGhost />
          ))}
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2 flex h-8 items-center gap-x-4 rounded-md bg-card/90 px-2 max-lg:hidden text-xs text-muted-foreground">
          {mode !== "off" &&
            KINDS.map((k) => (
              <span key={k} className="flex items-center gap-1.5">
                <svg width="26" height="8" className={LINK[k].line} aria-hidden>
                  <path
                    d="M1 4H25"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    strokeDasharray={LINK[k].dash}
                  />
                </svg>
                {LINK[k].word}
              </span>
            ))}
          <span>Тяните холст, ⌘ + колесо — масштаб</span>
        </div>
        <div className="absolute bottom-2 right-2 flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => glide(new Set(ix.kids.keys()))}>
            Раскрыть всё
          </Button>
          <Button size="sm" variant="outline" onClick={() => glide(new Set())}>
            Свернуть
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Уменьшить"
            onClick={() => zoomBy(0.8)}
          >
            <Minus />
          </Button>
          <span className="w-10 text-center text-xs tabular-nums text-muted-foreground">
            {Math.round(view.k * 100)}%
          </span>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Увеличить"
            onClick={() => zoomBy(1.25)}
          >
            <Plus />
          </Button>
          <Button size="sm" variant="outline" onClick={() => fit(lay)}>
            Вместить
          </Button>
        </div>
      </div>
    </section>
  );
}

function NodeBox({
  p,
  links,
  isOpen,
  isSelected,
  isGhost,
  move,
  ref_,
  onToggle,
  onOpen,
}: {
  p: Placed;
  links: number;
  isOpen?: boolean;
  isSelected?: boolean;
  /** Узел свёрнутой ветки: догорает на прежнем месте и не нажимается. */
  isGhost?: boolean;
  move?: string | null | false;
  ref_?: (el: HTMLDivElement | null) => void;
  onToggle?: () => void;
  onOpen?: () => void;
}) {
  const dev = p.side === "dev";
  return (
    <div
      ref={ref_}
      style={{
        top: p.cy - NODE_H / 2,
        height: NODE_H,
        maxWidth: NODE_MAX,
        ...(dev ? { right: -p.inner } : { left: p.inner }),
      }}
      aria-hidden={isGhost}
      className={cn(
        isGhost ? "map-node-out pointer-events-none" : dev ? "map-node-in-dev" : "map-node-in",
        move,
        "absolute flex items-center whitespace-nowrap rounded-md border bg-card text-[13px] hover:border-border hover:bg-muted",
        dev && "flex-row-reverse",
        p.depth === 1 ? "border-border font-semibold" : "border-transparent",
        isSelected && "border-primary bg-primary/10 hover:border-primary hover:bg-primary/10",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        title={`${p.n.title}${p.n.status ? ` · ${STATUS_WORD[p.n.status]}` : ""}`}
        className={cn("flex h-full min-w-0 items-center gap-1.5 px-1.5", dev && "flex-row-reverse")}
      >
        <Dot s={p.n.status} />
        <span className="truncate">{p.n.title}</span>
        {p.n.launch === "before" && p.n.status !== "done" && (
          <Flag aria-label="До запуска" className="size-3 shrink-0 text-primary" />
        )}
        {p.n.url && <ExternalLink className="size-3 shrink-0 text-muted-foreground" />}
        {links > 0 && (
          <span
            title={`Связей: ${links}`}
            className="shrink-0 text-2xs font-normal tabular-nums text-primary"
          >
            ↔{links}
          </span>
        )}
      </button>
      {p.kids > 0 && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-label={isOpen ? "Свернуть ветку" : `Раскрыть ветку, внутри ${p.kids}`}
          className="h-full shrink-0 rounded-md px-1.5 text-xs font-normal tabular-nums text-muted-foreground hover:text-primary"
        >
          {isOpen ? "−" : `+${p.kids}`}
        </button>
      )}
    </div>
  );
}
