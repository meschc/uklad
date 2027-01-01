import { useEffect, useRef, useState } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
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

/** `at` — кадр, к которому прокрутить: из поиска или из шага схемы. */
export function Screens({ groups, at }: { groups: ShotGroup[]; at?: string }) {
  return (
    <div className="flex flex-col gap-8">
      {groups.map((g) => (
        <section key={g.id}>
          <h2 className="text-base font-heading">{g.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{g.sub}</p>
          <ol className="mt-4 flex flex-wrap gap-6">
            {g.shots.map((s, i) => (
              <ShotCard key={s.id} group={g} shot={s} n={i + 1} current={s.id === at} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function ShotCard(props: { group: ShotGroup; shot: Shot; n: number; current: boolean }) {
  const { group, shot, n, current } = props;
  const card = useRef<HTMLLIElement>(null);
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
  useEffect(() => {
    if (current) card.current?.scrollIntoView({ block: "start" });
  }, [current]);
  return (
    // Отступ прокрутки — под липкую шапку процесса.
    <li ref={card} className="flex scroll-mt-36 flex-col gap-2" style={{ width: W }}>
      <div className="flex items-start gap-2">
        <span className={cn(eyebrow({ tone: "muted" }), "pt-0.5 tabular-nums")}>{n}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{shot.title}</h3>
          <p className="text-xs text-muted-foreground">{shot.note}</p>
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
        className={cn(
          "rounded-2xl border bg-shell",
          current ? "border-primary ring-2 ring-primary/30" : "border-border",
        )}
        style={{ width: W, height: H }}
      />
    </li>
  );
}
