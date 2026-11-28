import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Бейдж статуса — один на весь кабинет (Кирилл 28.11: «почему новое выделено
 * жёлтым… давай не использовать такой жёлтый фон»). Цвет — тоном роли
 * (10–25%), а не сплошной заливкой: сплошная читается как «срочно сделай»,
 * а статус — это справка. По README ДС: `warning` — только тоном. Статус
 * всегда словом, не одним цветом.
 *
 * - `neutral` — обычное состояние, в работе, отменено;
 * - `primary` — новое, ждёт своей очереди;
 * - `success` — готово, принято;
 * - `warning` — расхождение, внимание (тот же вид, что `warn-chip`);
 * - `destructive` — брак, ошибка.
 */
type Tone = "neutral" | "primary" | "success" | "warning" | "destructive";

const TONE: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  success: "bg-success/15 text-success",
  warning: "bg-warning/25 text-warning-ink",
  destructive: "bg-destructive/10 text-destructive",
};

export function Badge({
  tone = "neutral",
  size = "md",
  children,
}: {
  tone?: Tone;
  /** `sm` — в плотной строке (карточка заявки), 10 px. */
  size?: "sm" | "md";
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full font-medium",
        size === "sm" ? "px-1.5 py-0.5 text-2xs" : "px-2 py-0.5 text-xs",
        TONE[tone],
      )}
    >
      {children}
    </span>
  );
}
