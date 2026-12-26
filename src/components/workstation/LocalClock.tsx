import { useT } from "@/lib/i18n";
import { formatTime, useNow } from "./useNow";

/**
 * Время в шапке стола (Кирилл 21.11). Часы устройства: стол стоит на самом
 * складе, его время и есть время склада; так же считаются «вход до …» и
 * отметки смены. На телефоне и ТСД часов нет: время есть в строке телефона.
 */
export function LocalClock() {
  const t = useT();
  const now = useNow(10_000);
  return (
    <span className="text-sm font-medium tabular-nums text-muted-foreground max-md:hidden">
      {formatTime(now, t.lang)}
    </span>
  );
}
