import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Download, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LINKS, PARTS, PEOPLE, STEPS, type Step } from "./goodsData";
import { CARD, layoutParts, PATH_SIZE, place, rounded, ROUTES } from "./goodsLayout";
import { savePng } from "./savePng";

/**
 * «Товар» — две схемы одним SVG каждая: путь от продавца до площадки и из чего
 * состоит склад (Кирилл 28.12). SVG, а не вёрстка: её скачивают картинкой,
 * чтобы выложить. Цвета — токены, при скачивании подставляются внутрь файла.
 */

const c = (token: string, alpha = 1) => `hsl(var(--${token}) / ${alpha})`;
const SANS = '"Medeo Sans", system-ui, sans-serif';
const MONO = '"Medeo Mono", ui-monospace, monospace';
const LINE = { bad: "destructive", fast: "success", main: "primary" } as const;

export function GoodsPath() {
  return (
    <Poster
      file="uklad-put-tovara"
      size={PATH_SIZE}
      label="Путь товара: от продавца через приёмку, полку, сборку и упаковку до площадки"
    >
      <Title
        title="Путь товара через склад"
        sub="Восемь шагов от машины продавца до машины площадки. На каждом остаётся запись: где товар, кто его держал и когда."
      />
      {ROUTES.map(({ link, points }) => {
        const color = c(LINE[link.kind ?? "main"]);
        return (
          <g key={`${link.from}-${link.to}`}>
            <path
              d={rounded(points)}
              fill="none"
              stroke={color}
              strokeWidth={3}
              strokeDasharray={link.kind === "fast" ? "9 7" : undefined}
            />
          </g>
        );
      })}
      {STEPS.map((s) => (
        <StepCard key={s.id} step={s} />
      ))}
      <People />
      {ROUTES.map(({ link, points }) => {
        const color = c(LINE[link.kind ?? "main"]);
        const [x, y] = points[points.length - 1];
        return (
          <g key={`${link.from}-${link.to}`}>
            <circle cx={points[0][0]} cy={points[0][1]} r={5} fill={color} />
            <circle cx={x} cy={y} r={7} fill={c("card")} stroke={color} strokeWidth={3} />
          </g>
        );
      })}
      {LINKS.filter((l) => l.label).map((l) => {
        const [x, y] = ROUTES.find((r) => r.link === l)!.points[l.kind === "fast" ? 2 : 0];
        return l.kind === "fast" ? (
          <Tag key={l.to} x={x + 92} y={y} color="success" text={l.label!} />
        ) : (
          <Tag key={l.to} x={x - 64} y={y + 32} color="destructive" text={l.label!} />
        );
      })}
    </Poster>
  );
}

function Title({ title, sub }: { title: string; sub: string }) {
  return (
    <>
      <text x={64} y={62} fontSize={34} fontWeight={650} fill={c("foreground")}>
        {title}
      </text>
      <text x={64} y={96} fontSize={17} fill={c("muted-foreground")}>
        {sub}
      </text>
    </>
  );
}

function StepCard({ step }: { step: Step }) {
  const { x, y } = place(step.at);
  const tone = step.tone === "bad" ? "destructive" : step.tone === "end" ? "foreground" : "primary";
  return (
    <g transform={`translate(${x} ${y})`}>
      <Card
        w={CARD.w}
        h={CARD.h}
        stroke={step.tone === "bad" ? c("destructive", 0.45) : undefined}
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
      {step.rows.map(([k, v], i) => (
        <g key={k} transform={`translate(12 ${72 + i * 37})`}>
          <rect
            width={CARD.w - 24}
            height={32}
            rx={8}
            fill={k === "Товар теперь" ? c("primary", 0.09) : c("muted")}
          />
          <text x={12} y={21} fontSize={13} fill={c("muted-foreground")}>
            {k}
          </text>
          <text
            x={CARD.w - 36}
            y={21}
            textAnchor="end"
            fontSize={13}
            fontWeight={550}
            fill={k === "Товар теперь" ? c("primary-text") : c("foreground")}
          >
            {v}
          </text>
        </g>
      ))}
    </g>
  );
}

function Card({ w, h, stroke = c("border") }: { w: number; h: number; stroke?: string }) {
  return (
    <>
      <rect y={3} width={w} height={h} rx={16} fill={c("foreground", 0.05)} />
      <rect width={w} height={h} rx={16} fill={c("card")} stroke={stroke} strokeWidth={1.5} />
    </>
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

/** Две свободные клетки слева в среднем ряду: кто есть кто. */
function People() {
  const { x, y } = place([0, 1]);
  const w = place([1, 1]).x + CARD.w - x;
  return (
    <g transform={`translate(${x} ${y})`}>
      <Card w={w} h={CARD.h} />
      <Head icon={PEOPLE.icon} tone="foreground" title={PEOPLE.title} sub="И что им можно" />
      {PEOPLE.rows.map(([who, what], i) => (
        <g key={who} transform={`translate(12 ${72 + i * 37})`}>
          <rect width={w - 24} height={32} rx={8} fill={c("muted")} />
          <text x={12} y={21} fontSize={13} fontWeight={600} fill={c("foreground")}>
            {who}
          </text>
          <text x={156} y={21} fontSize={13} fill={c("muted-foreground")}>
            {what}
          </text>
        </g>
      ))}
    </g>
  );
}

function Tag({ x, y, color, text }: { x: number; y: number; color: string; text: string }) {
  const w = text.length * 7 + 22;
  return (
    <g transform={`translate(${x - w / 2} ${y - 13})`}>
      <rect width={w} height={26} rx={13} fill={c("card")} stroke={c(color, 0.5)} />
      <text x={w / 2} y={17.5} textAnchor="middle" fontSize={13} fill={c(color)}>
        {text}
      </text>
    </g>
  );
}

const COL = 216;
const tree = layoutParts(PARTS, COL, 0);
const TREE_TOP = 150;

export function GoodsParts() {
  return (
    <Poster
      file="uklad-iz-chego-sostoit"
      size={{ w: 1640, h: tree.h + TREE_TOP + 24 }}
      label="Из чего состоит склад: где лежит, что лежит, в чём, кто работает и за что платят"
    >
      <Title
        title="Из чего состоит склад"
        sub="Слева целое, справа его части. Серым написано, за что часть отвечает."
      />
      <g transform={`translate(64 ${TREE_TOP})`}>
        {tree.nodes.map(({ part, x, y, depth, from }, i) => {
          const w = part.name.length * 9.2;
          return (
            <g key={i}>
              {from && (
                <path
                  d={`M${x - 14} ${y} H${x - 30} V${from.y} H${from.x + nameWidth(tree.nodes, from)}`}
                  fill="none"
                  stroke={c("muted-foreground")}
                  strokeWidth={1.5}
                />
              )}
              <text
                x={x}
                y={y + 5}
                fontFamily={MONO}
                fontSize={15}
                fontWeight={depth < 2 ? 650 : 500}
                fill={depth === 1 ? c("primary-text") : c("foreground")}
              >
                {part.name}
              </text>
              {part.note && (
                <text x={x + w + 14} y={y + 5} fontSize={14} fill={c("muted-foreground")}>
                  {part.note}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </Poster>
  );
}

/** Откуда начать линию у родителя: сразу за его названием. */
const nameWidth = (nodes: typeof tree.nodes, at: { x: number; y: number }) =>
  nodes.find((n) => n.x === at.x && n.y === at.y)!.part.name.length * 9.2 + 12;

function Poster(props: {
  file: string;
  size: { w: number; h: number };
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const { w, h } = props.size;
  return (
    <>
      <SaveButton svg={ref} file={props.file} />
      <div className="overflow-x-auto rounded-xl border border-border">
        <svg
          ref={ref}
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={props.label}
          className="block w-full min-w-[1100px]"
          fontFamily={SANS}
        >
          <defs>
            <pattern id="goods-dots" width={24} height={24} patternUnits="userSpaceOnUse">
              <circle cx={2} cy={2} r={1.2} fill={c("foreground", 0.1)} />
            </pattern>
          </defs>
          <rect width={w} height={h} fill={c("background")} />
          <rect width={w} height={h} fill="url(#goods-dots)" />
          {props.children}
        </svg>
      </div>
    </>
  );
}

function SaveButton({ svg, file }: { svg: RefObject<SVGSVGElement>; file: string }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const save = () => {
    if (!svg.current) return;
    setState("busy");
    savePng(svg.current, file).then(
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  return (
    <div className="mb-3 flex items-center gap-3">
      <Button size="sm" variant="outline" onClick={save} disabled={state === "busy"}>
        <Download /> Скачать картинкой
      </Button>
      {state === "failed" && (
        <span role="alert" className="text-sm text-destructive">
          Не получилось собрать картинку. Обновите страницу и попробуйте ещё раз.
        </span>
      )}
    </div>
  );
}
