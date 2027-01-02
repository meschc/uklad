import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { eyebrow } from "@/components/ui/eyebrow";
import { cn } from "@/lib/utils";
import type { Shot, ShotGroup } from "./screens/types";

/**
 * «Экраны стола» (Кирилл 1.01.2027): каждый шаг рабочего места — настоящим
 * экраном из кода в рамке ТСД или компьютера, по порядку, как идёт сотрудник. Не скриншоты:
 * кадр собирается на демо-посеве при открытии (`screens/frame.tsx`), поэтому
 * правка экрана видна здесь сразу, без пересъёмки.
 */

/** На чём смотрим: ТСД в руке или компьютер за столом. */
export type Device = "tsd" | "desktop";

/**
 * Рамка ТСД — та же, что у макетов рабочего места. Компьютер — обычный экран
 * ноутбука, уменьшенный до ширины окна: стол внутри думает, что он 1280×800, и
 * раскладывается как на настоящем.
 */
const FRAMES: Record<Device, { w: number; h: number; scale: number; small: number; page: number }> =
  {
    tsd: { w: 360, h: 640, scale: 1, small: 1, page: 1 },
    // small — для «Все сразу»: на ноутбуке встают по два в ряд; page — один на всю страницу.
    desktop: { w: 1280, h: 800, scale: 0.5625, small: 0.43, page: 0.75 },
  };

export function DeviceSwitch(props: { value: Device; onChange: (d: Device) => void }) {
  return (
    <Segmented
      ariaLabel="На каком экране"
      value={props.value}
      options={[
        { value: "tsd", label: "ТСД" },
        { value: "desktop", label: "Компьютер" },
      ]}
      onChange={props.onChange}
    />
  );
}

/** Все экраны процесса сразу, по столам и по порядку. */
export function Screens({ groups, device }: { groups: ShotGroup[]; device: Device }) {
  return (
    <div className="flex flex-col gap-8">
      {groups.map((g) => (
        <section key={g.id}>
          <h2 className="text-base font-heading">{g.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{g.sub}</p>
          <ol className="mt-4 flex flex-wrap gap-6">
            {g.shots.map((s, i) => (
              <ShotCard key={s.id} group={g} shot={s} n={i + 1} device={device} size="small" />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/**
 * Экраны по одному (Кирилл 1.01.2027): в окне этапа справа и на вкладке «Экраны», дальше
 * — стрелками или из списка. `at` — открытый кадр, без него первый.
 */
export function StepScreens(props: {
  groups: ShotGroup[];
  device: Device;
  onDevice: (d: Device) => void;
  at?: string;
  onPick: (shot: string) => void;
  /** Все экраны процесса разом. */
  onAll: () => void;
  /** На всю страницу, а не в окне этапа: компьютер крупнее. */
  page?: boolean;
}) {
  const all = props.groups.flatMap((g) => g.shots.map((s) => ({ g, s, id: `${g.id}.${s.id}` })));
  // «Не тот товар» есть у разных столов: адрес — стол и кадр; один кадр — из поиска.
  const i = Math.max(
    0,
    all.findIndex((x) => x.id === props.at || x.s.id === props.at),
  );
  const { g, s } = all[i];
  const arrow = (to: number, label: string, Icon: typeof ChevronLeft) => (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label={label}
      disabled={!all[to]}
      onClick={() => props.onPick(all[to].id)}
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
          value={all[i].id}
          onChange={(e) => props.onPick(e.target.value)}
        >
          {all.map((x, n) => (
            <option key={x.id} value={x.id}>
              {`${n + 1}. ${props.groups.length > 1 ? `${x.g.title}: ` : ""}${x.s.title}`}
            </option>
          ))}
        </Select>
        {props.page && <DeviceSwitch value={props.device} onChange={props.onDevice} />}
        <Button size="sm" variant="outline" onClick={props.onAll}>
          Все сразу
        </Button>
      </div>
      {!props.page && (
        <div className="flex justify-center">
          <DeviceSwitch value={props.device} onChange={props.onDevice} />
        </div>
      )}
      <ul className="flex justify-center">
        <ShotCard
          key={all[i].id}
          group={g}
          shot={s}
          n={i + 1}
          device={props.device}
          size={props.page ? "page" : "scale"}
        />
      </ul>
    </div>
  );
}

function ShotCard(props: {
  group: ShotGroup;
  shot: Shot;
  n: number;
  device: Device;
  size: "scale" | "small" | "page";
}) {
  const { w, h, ...f } = FRAMES[props.device];
  // На своей странице кадр виден целиком: над ним шапка и строка выбора.
  const scale =
    props.size === "page"
      ? Math.max(0.5, Math.min(f.page, (innerHeight - 315) / h, (innerWidth - 300) / w))
      : f[props.size];
  const size = { width: w * scale, height: h * scale };
  const { group, shot, n } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const [run, setRun] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Кадр проходит шаги сотрудника сам: показываем его, когда он уже готов.
  const [ready, setReady] = useState(false);
  // Кадр сам говорит, дошёл ли до своего состояния (`frame.tsx`).
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.type !== "uklad:shot") return;
      setReady(true);
      setError(typeof e.data.error === "string" ? e.data.error : null);
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);
  return (
    <li className="flex flex-col gap-2" style={{ width: size.width }}>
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
            setReady(false);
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
      <div
        className="relative overflow-hidden rounded-2xl border border-border bg-shell"
        style={{ ...size, boxSizing: "content-box" }}
      >
        <iframe
          key={`${props.device}/${run}`}
          ref={frame}
          title={shot.title}
          src={`/screen.html?embed&g=${group.id}&s=${shot.id}`}
          loading="lazy"
          // Вход по бейджу открывает стол на весь экран: в хабе кадр закрывал
          // собой всё, стоило перед этим нажать на этап.
          allow="fullscreen 'none'"
          className={cn("origin-top-left", !ready && "opacity-0")}
          style={{ width: w, height: h, transform: `scale(${scale})` }}
        />
        {!ready && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            Готовлю экран…
          </p>
        )}
      </div>
    </li>
  );
}
