import { Flag } from "lucide-react";
import { cn } from "@/lib/utils";
import { leftBefore, type HubMap } from "./data";

/**
 * «До запуска» — тег узла, а не ветка: такое есть в каждом направлении
 * (Кирилл 28.12). Включён — на экране только то, что закрываем до запуска.
 */
export function LaunchTag({
  map,
  on,
  onChange,
}: {
  map: HubMap;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={on ? "Показано только нужное до запуска" : "Оставить только нужное до запуска"}
      onClick={() => onChange(!on)}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors",
        on ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted",
      )}
    >
      <Flag className="size-3" />
      До запуска
      <span className={cn("tabular-nums", !on && "text-muted-foreground")}>
        {leftBefore(map).length}
      </span>
    </button>
  );
}
