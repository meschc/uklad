import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Download, Minus, Plus, Undo2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readLocal, removeLocal, writeLocal } from "@/lib/safeStorage";
import { cn } from "@/lib/utils";
import type { CodeFacts } from "./codeFacts";
import type { Process, Step } from "./flows/types";
import {
  arrowOf,
  boundsOf,
  CARD,
  placesOf,
  rounded,
  routesOf,
  type Places,
  type Point,
  type Route,
} from "./processLayout";
import { codeRow, fill, whoOf } from "./processText";
import { savePng } from "./savePng";
import { dots, useCanvas } from "./useCanvas";

/**
 * Схема процесса на холсте во весь экран (Кирилл 28.12): холст и карточки
 * двигаются, линии идут за карточками, место каждой помнит браузер. Рисуем
 * SVG, а не вёрсткой: схему скачивают картинкой. Цвета — токены.
 */

const c = (token: string, alpha = 1) => `hsl(var(--${token}) / ${alpha})`;
const SANS = '"Medeo Sans", system-ui, sans-serif';
const LINE = {
  bad: "destructive",
  fast: "success",
  main: "primary",
  todo: "warning",
} as const;
const TONE = { bad: "destructive", end: "foreground", todo: "warning" } as const;
const RESULT = "Товар теперь";
/** Мельче подписи не читаются: длинная схема открывается с начала, а не целиком. */
const READABLE = 0.75;
/** Сверху и снизу лежат название и кнопки. */
const BAR = 84;

const keyOf = (id: string) => `hub-process-${id}`;
function readMoved(p: Process): Places {
  try {
    const raw = JSON.parse(readLocal(keyOf(p.id)) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(raw).filter(
        (e): e is [string, Point] =>
          Array.isArray(e[1]) && e[1].length === 2 && e[1].every((n) => Number.isFinite(n)),
      ),
    );
  } catch {
    return {};
  }
}

export function ProcessPoster(props: {
  process: Process;
  facts: CodeFacts;
  /** Подпись несделанного шага: его статус на карте. */
  onMap: (s: Step) => string;
  selected?: string;
  onStep: (id: string) => void;
}) {
  const { process: p, facts, selected, onStep } = props;
  const svg = useRef<SVGSVGElement>(null);
  const { box, view, grabbing, zoomBy, fitBox, reveal } = useCanvas();
  const [moved, setMoved] = useState<Places>(() => readMoved(p));
  const [hot, setHot] = useState("");
  /** Последняя сдвинутая карточка лежит поверх соседних. */
  const [top, setTop] = useState("");
  const at = placesOf(p, moved);
  const routes = routesOf(p, at);
  const bounds = boundsOf(at);
  const framed = { ...bounds, y: bounds.y - BAR / 2, h: bounds.h + BAR };
  const steps = [...p.steps].sort((a, b) => Number(a.id === top) - Number(b.id === top));
  const focus = hot || selected;
  const isDim = (r: Route) => !!focus && r.link.from !== focus && r.link.to !== focus;

  const start = useRef(framed);
  useLayoutEffect(() => fitBox(start.current, READABLE), [fitBox]);
  const [sx, sy] = (selected && at[selected]) || [0, 0];
  useEffect(() => {
    if (selected) reveal(sx + CARD.w / 2, sy + CARD.h / 2);
    // Только при выборе: карточку двигают — холст за ней не бежит.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, reveal]);

  const move = (id: string, to: Point) => setMoved((m) => ({ ...m, [id]: to }));
  const drop = (id: string) => {
    setTop(id);
    writeLocal(keyOf(p.id), JSON.stringify(moved));
  };
  const reset = () => {
    setMoved({});
    removeLocal(keyOf(p.id));
    fitBox(boundsOf(placesOf(p)), READABLE);
  };

  return (
    <div
      ref={box}
      style={dots(view)}
      className={cn(
        "absolute inset-0 touch-none select-none overflow-hidden",
        grabbing ? "cursor-grabbing" : "cursor-grab",
      )}
    >
      <svg
        ref={svg}
        role="group"
        aria-label={`${p.title}. ${p.sub}`}
        className="size-full"
        fontFamily={SANS}
      >
        <g data-world transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {routes.map((r) => (
            <path
              key={`${r.link.from}-${r.link.to}`}
              d={rounded(r.points)}
              fill="none"
              stroke={colorOf(r)}
              strokeWidth={3}
              strokeOpacity={isDim(r) ? 0.18 : 1}
              strokeDasharray={r.link.kind === "fast" || r.link.kind === "todo" ? "9 7" : undefined}
            />
          ))}
          {steps.map((s) => (
            <StepCard
              key={s.id}
              step={s}
              at={at[s.id]}
              zoom={view.k}
              facts={facts}
              foot={
                s.tone === "todo"
                  ? ["На карте", props.onMap(s)]
                  : codeRow(facts.steps[`${p.id}/${s.id}`])
              }
              isSelected={selected === s.id}
              onOpen={() => onStep(s.id)}
              onMove={(to) => move(s.id, to)}
              onDrop={() => drop(s.id)}
              onHover={(on) => setHot(on ? s.id : "")}
            />
          ))}
          {routes.map((r) => (
            <g
              key={`${r.link.from}-${r.link.to}`}
              pointerEvents="none"
              opacity={isDim(r) ? 0.25 : 1}
            >
              <path d={arrowOf(r.points)} fill={colorOf(r)} />
              {r.link.label && (
                <Tag at={r.tag} color={LINE[r.link.kind ?? "main"]} text={r.link.label} />
              )}
            </g>
          ))}
        </g>
      </svg>
      <div data-grab className="absolute bottom-3 right-3 flex cursor-auto items-center gap-1">
        {Object.keys(moved).length > 0 && (
          <Button size="sm" variant="outline" onClick={reset}>
            <Undo2 /> Вернуть как было
          </Button>
        )}
        <SaveButton onSave={() => savePng(svg.current!, `uklad-${p.id}`, bounds)} />
        <Button size="icon-sm" variant="outline" aria-label="Уменьшить" onClick={() => zoomBy(0.8)}>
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
        <Button size="sm" variant="outline" onClick={() => fitBox(framed)}>
          Вместить
        </Button>
      </div>
      <Legend process={p} />
    </div>
  );
}

const colorOf = (r: Route) => c(LINE[r.link.kind ?? "main"]);

const KINDS = [
  ["main", "основной путь"],
  ["fast", "можно пропустить"],
  ["bad", "что-то не так"],
  ["todo", "ещё не сделано"],
] as const;

/** Только те линии, что есть на этой схеме. */
function Legend({ process: p }: { process: Process }) {
  const used = new Set(p.links.map((l) => l.kind ?? "main"));
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex h-8 items-center gap-4 rounded-md bg-background/90 px-2 text-xs text-muted-foreground max-lg:hidden">
      {KINDS.filter(([k]) => used.has(k)).map(([k, word]) => (
        <span key={k} className="flex items-center gap-1.5">
          <svg width="24" height="8" aria-hidden>
            <path
              d="M1 4H23"
              stroke={c(LINE[k])}
              strokeWidth={2.5}
              strokeDasharray={k === "fast" || k === "todo" ? "5 4" : undefined}
            />
          </svg>
          {word}
        </span>
      ))}
    </div>
  );
}

function StepCard(props: {
  step: Step;
  at: Point;
  zoom: number;
  facts: CodeFacts;
  foot: [string, string];
  isSelected: boolean;
  onOpen: () => void;
  onMove: (to: Point) => void;
  onDrop: () => void;
  onHover: (on: boolean) => void;
}) {
  const { step, at, facts, foot, isSelected } = props;
  // Откуда взяли карточку и насколько уже увели: сдвиг меньше 4 px — это клик.
  const grab = useRef<{ x: number; y: number; at: Point; far: boolean } | null>(null);
  const wasMoved = useRef(false);
  const tone = step.tone ? TONE[step.tone] : "primary";
  const isStale = foot[0] === "Схема устарела";
  const rows: [string, string][] = [["Кто", whoOf(step, facts)], ...step.rows];
  const stroke = isSelected
    ? c("primary")
    : step.tone === "bad" || step.tone === "todo"
      ? c(tone, 0.45)
      : c("border");
  return (
    <g
      data-grab
      transform={`translate(${at[0]} ${at[1]})`}
      role="button"
      tabIndex={0}
      aria-label={`${step.title}. ${step.sub}`}
      className="group cursor-pointer outline-none"
      onPointerEnter={() => props.onHover(true)}
      onPointerLeave={() => props.onHover(false)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        grab.current = { x: e.clientX, y: e.clientY, at, far: false };
        wasMoved.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const g = grab.current;
        if (!g) return;
        const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
        if (!g.far && Math.hypot(dx, dy) < 4) return;
        g.far = true;
        const snap = (n: number) => Math.round(n / 8) * 8;
        props.onMove([snap(g.at[0] + dx / props.zoom), snap(g.at[1] + dy / props.zoom)]);
      }}
      onPointerUp={() => {
        wasMoved.current = !!grab.current?.far;
        grab.current = null;
        if (wasMoved.current) props.onDrop();
      }}
      onPointerCancel={() => (grab.current = null)}
      onClick={() => {
        if (!wasMoved.current) props.onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        props.onOpen();
      }}
    >
      <rect y={3} width={CARD.w} height={CARD.h} rx={16} fill={c("foreground", 0.05)} />
      <rect
        width={CARD.w}
        height={CARD.h}
        rx={16}
        fill={c("card")}
        stroke={stroke}
        strokeWidth={isSelected ? 2.5 : 1.5}
        strokeDasharray={step.tone === "todo" ? "7 6" : undefined}
        className="group-hover:stroke-primary group-focus-visible:stroke-primary"
      />
      <Head icon={step.icon} tone={tone} title={step.title} sub={step.sub} />
      {step.n && (
        <text
          x={CARD.w - 18}
          y={35}
          textAnchor="end"
          fontSize={22}
          fontWeight={600}
          fill={c("primary", 0.35)}
        >
          {step.n}
        </text>
      )}
      {rows.map(([k, v], i) => (
        <Row key={k} i={i} name={k} value={fill(v, facts)} isResult={k === RESULT} />
      ))}
      <text x={24} y={247} fontSize={12} fill={isStale ? c("destructive") : c("muted-foreground")}>
        {foot[0]}
      </text>
      <text
        x={CARD.w - 24}
        y={247}
        textAnchor="end"
        fontSize={12}
        fill={isStale ? c("destructive") : c("muted-foreground")}
      >
        {foot[1]}
      </text>
    </g>
  );
}

function Row(props: { i: number; name: string; value: string; isResult: boolean }) {
  return (
    <g transform={`translate(12 ${72 + props.i * 37})`}>
      <rect
        width={CARD.w - 24}
        height={32}
        rx={8}
        fill={props.isResult ? c("primary", 0.09) : c("muted")}
      />
      <text x={12} y={21} fontSize={13} fill={c("muted-foreground")}>
        {props.name}
      </text>
      <text
        x={CARD.w - 36}
        y={21}
        textAnchor="end"
        fontSize={13}
        fontWeight={550}
        fill={props.isResult ? c("primary-text") : c("foreground")}
      >
        {props.value}
      </text>
    </g>
  );
}

function Head(props: { icon: LucideIcon; tone: string; title: string; sub: string }) {
  const Icon = props.icon;
  return (
    <>
      <rect x={12} y={14} width={44} height={44} rx={11} fill={c(props.tone, 0.1)} />
      <Icon x={23} y={25} width={22} height={22} color={c(props.tone)} strokeWidth={2} />
      <text x={68} y={33} fontSize={17} fontWeight={650} fill={c("foreground")}>
        {props.title}
      </text>
      <text x={68} y={52} fontSize={13} fill={c("muted-foreground")}>
        {props.sub}
      </text>
    </>
  );
}

function Tag({ at: [x, y], color, text }: { at: Point; color: string; text: string }) {
  const w = text.length * 7 + 22;
  return (
    <g transform={`translate(${x - w / 2} ${y - 13})`}>
      <rect width={w} height={26} rx={13} fill={c("card")} stroke={c(color, 0.5)} />
      <text
        x={w / 2}
        y={17.5}
        textAnchor="middle"
        fontSize={13}
        fill={c(color === "warning" ? "warning-ink" : color)}
      >
        {text}
      </text>
    </g>
  );
}

function SaveButton({ onSave }: { onSave: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const save = () => {
    setState("busy");
    onSave().then(
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  return (
    <>
      {state === "failed" && (
        <span role="alert" className="rounded-md bg-card px-2 text-xs text-destructive">
          Картинка не собралась, попробуй ещё раз
        </span>
      )}
      <Button size="sm" variant="outline" onClick={save} disabled={state === "busy"}>
        <Download /> Картинкой
      </Button>
    </>
  );
}
