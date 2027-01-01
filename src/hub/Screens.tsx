import { useEffect, useRef, useState } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";
import { GROUPS, type Shot, type ShotGroup } from "./screens/shots";

/**
 * «Экраны стола» (Кирилл 1.01.2027): каждый шаг рабочего места — настоящим
 * экраном из кода в рамке ТСД, по порядку, как идёт сотрудник. Не скриншоты:
 * кадр собирается на демо-посеве при открытии (`screens/frame.tsx`), поэтому
 * правка экрана видна здесь сразу, без пересъёмки.
 */

/** Рамки: ТСД с экраном 4–5" и обычный телефон. */
const DEVICES = {
  tsd: { label: "ТСД 360×640", w: 360, h: 640 },
  phone: { label: "Телефон 390×844", w: 390, h: 844 },
} as const;
type Device = keyof typeof DEVICES;

export function Screens({ at, onGo }: { at: string; onGo: (n: string) => void }) {
  const group = GROUPS.find((g) => g.id === at) ?? GROUPS[0];
  const [device, setDevice] = useState<Device>("tsd");
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        {GROUPS.length > 1 && (
          <Segmented
            value={group.id}
            options={GROUPS.map((g) => ({ value: g.id, label: g.title }))}
            onChange={onGo}
            ariaLabel="Стол"
          />
        )}
        <Segmented
          value={device}
          options={(Object.keys(DEVICES) as Device[]).map((d) => ({
            value: d,
            label: DEVICES[d].label,
          }))}
          onChange={setDevice}
          ariaLabel="Рамка"
        />
        <p className="text-sm text-muted-foreground">
          {group.title}: {group.sub}
        </p>
      </div>
      <ol className="flex flex-wrap gap-6">
        {group.shots.map((s, i) => (
          <ShotCard key={`${s.id}-${device}`} group={group} shot={s} n={i + 1} device={device} />
        ))}
      </ol>
    </div>
  );
}

function ShotCard(props: { group: ShotGroup; shot: Shot; n: number; device: Device }) {
  const { group, shot, n } = props;
  const { w, h } = DEVICES[props.device];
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
    <li className="flex flex-col gap-2" style={{ width: w }}>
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
        className="rounded-2xl border border-border bg-shell"
        style={{ width: w, height: h }}
      />
    </li>
  );
}
