import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";
import type { Shot, ShotGroup } from "./screens/shots";

/**
 * «Экраны стола» (Кирилл 1.01.2027): каждый шаг рабочего места — настоящим
 * экраном из кода в рамке ТСД, по порядку, как идёт сотрудник. Не скриншоты:
 * кадр собирается на демо-посеве при открытии (`screens/frame.tsx`), поэтому
 * правка экрана видна здесь сразу, без пересъёмки.
 */

/** Рамка ТСД — та же, что у макетов рабочего места. */
const W = 360;
const H = 640;

/** Все экраны процесса сразу, по столам и по порядку. */
export function Screens({ groups }: { groups: ShotGroup[] }) {
  return (
    <div className="flex flex-col gap-8">
      {groups.map((g) => (
        <section key={g.id}>
          <h2 className="text-base font-heading">{g.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{g.sub}</p>
          <ol className="mt-4 flex flex-wrap gap-6">
            {g.shots.map((s, i) => (
              <ShotCard key={s.id} group={g} shot={s} n={i + 1} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/**
 * Экраны одного этапа в его окне справа (Кирилл 1.01.2027): по одному, дальше
 * — стрелками или из списка. `at` — открытый кадр, без него первый.
 */
export function StepScreens(props: {
  groups: ShotGroup[];
  at?: string;
  onPick: (shot: string) => void;
  /** Все экраны процесса разом. */
  onAll: () => void;
}) {
  const all = props.groups.flatMap((g) => g.shots.map((s) => ({ g, s })));
  const i = Math.max(
    0,
    all.findIndex((x) => x.s.id === props.at),
  );
  const { g, s } = all[i];
  const arrow = (to: number, label: string, Icon: typeof ChevronLeft) => (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label={label}
      disabled={!all[to]}
      onClick={() => props.onPick(all[to].s.id)}
    >
      <Icon />
    </Button>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {arrow(i - 1, "Предыдущий экран", ChevronLeft)}
        {arrow(i + 1, "Следующий экран", ChevronRight)}
        <Select
          className="min-w-0 flex-1"
          aria-label="Экран"
          value={s.id}
          onChange={(e) => props.onPick(e.target.value)}
        >
          {all.map((x, n) => (
            <option key={`${x.g.id}/${x.s.id}`} value={x.s.id}>
              {`${n + 1}. ${x.s.title}`}
            </option>
          ))}
        </Select>
        <Button size="sm" variant="outline" onClick={props.onAll}>
          Все сразу
        </Button>
      </div>
      <ul className="flex justify-center">
        <ShotCard key={`${g.id}/${s.id}`} group={g} shot={s} n={i + 1} />
      </ul>
    </div>
  );
}

function ShotCard(props: { group: ShotGroup; shot: Shot; n: number }) {
  const { group, shot, n } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const [run, setRun] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Кадр сам говорит, дошёл ли до своего состояния (`frame.tsx`).
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.type !== "uklad:shot") return;
      setError(typeof e.data.error === "string" ? e.data.error : null);
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);
  return (
    <li className="flex flex-col gap-2" style={{ width: W }}>
      <div className="flex items-start gap-2">
        <span className={cn(eyebrow({ tone: "muted" }), "pt-0.5 tabular-nums")}>{n}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{shot.title}</h3>
          {/* Всегда две строки: рамки соседних экранов стоят на одном уровне. */}
          <p className="line-clamp-2 h-8 text-xs text-muted-foreground" title={shot.note}>
            {shot.note}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Повторить"
          title="Повторить действия"
          onClick={() => {
            setError(null);
            setRun((r) => r + 1);
          }}
        >
          <RotateCcw />
        </Button>
      </div>
      {error && (
        <p role="alert" className="flex gap-1.5 text-xs text-destructive">
          <TriangleAlert className="size-3.5 shrink-0" />
          Кадр не дошёл до своего шага: {error}
        </p>
      )}
      <iframe
        key={run}
        ref={frame}
        title={shot.title}
        src={`/screen.html?embed&g=${group.id}&s=${shot.id}`}
        loading="lazy"
        className="rounded-2xl border border-border bg-shell"
        style={{ width: W, height: H }}
      />
    </li>
  );
}
