import { useEditor } from "@/lib/store";
import type { BreakPolicy } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { TimeInput } from "@/components/ui/time-input";
import { LIMITS } from "@/lib/numberLimits";
import { unpaidMinOf } from "@/lib/paidHours";
import { holidayPctOf, nightPctOf } from "@/lib/payExtras";

const DAY = 24 * 60;

/**
 * Расписание перерывов склада фразами, а не сеткой из пяти полей: «Перерыв 15
 * мин каждые 120 мин работы», «Обед с 13:00 до 13:40». Обед задаётся началом и
 * концом; длина считается по кругу суток, поэтому ночная смена с обедом
 * 02:00–02:40 или 23:40–00:20 задаётся так же, как дневная.
 */
export function BreakPolicyCard() {
  const t = useT();
  const policy = useEditor((s) => s.breakPolicy);
  const set = useEditor((s) => s.setBreakPolicy);
  const unpaid = unpaidMinOf(policy);
  // Поля, которых у старой настройки может не быть: значение — с умолчанием.
  const opt = (key: "unpaidMin" | "nightPct" | "holidayPct", value: number, max: number) => (
    <Input
      max={max}
      key={`${key}-${value}`}
      type="number"
      inputMode="numeric"
      min={0}
      defaultValue={value}
      onBlur={(e) => set({ [key]: Math.max(0, Number(e.target.value) || 0) })}
      className="w-16 text-center"
    />
  );

  const num = (key: Exclude<keyof BreakPolicy, "unpaidMin" | "nightPct" | "holidayPct">) => (
    <Input
      max={LIMITS.minutes.max}
      key={`${key}-${policy[key]}`}
      type="number"
      inputMode="numeric"
      min={0}
      defaultValue={policy[key]}
      onBlur={(e) => set({ [key]: Math.max(0, Number(e.target.value) || 0) })}
      className="w-16 text-center"
    />
  );
  const time = (value: number, onSet: (min: number) => void) => (
    <TimeInput value={value} onChange={onSet} invalidText={t("time.invalid")} />
  );
  const row = "flex flex-wrap items-center gap-2 text-sm";

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-sm font-semibold">{t("ws.policy.title")}</h2>
      <p className={row}>
        <span className="w-20 text-muted-foreground">{t("ws.policy.shortRow")}</span>
        {num("shortMin")}
        {t("ws.policy.minEvery")}
        {num("everyMin")}
        {t("ws.policy.minWork")}
      </p>
      <p className={row}>
        <span className="w-20 text-muted-foreground">{t("ws.policy.lunch")}</span>
        {t("ws.policy.from")}
        {time(policy.lunchFrom, (from) => set({ lunchFrom: from }))}
        {t("ws.policy.to")}
        {time(policy.lunchFrom + policy.lunchMin, (to) =>
          set({ lunchMin: (to - policy.lunchFrom + DAY) % DAY }),
        )}
      </p>
      <p className={row}>
        <span className="w-20 text-muted-foreground">{t("ws.policy.unpaidRow")}</span>
        {opt("unpaidMin", unpaid, 240)}
        <span className="text-muted-foreground">{t("ws.policy.unpaidTail")}</span>
      </p>
      <p className={row}>
        <span className="w-20 text-muted-foreground">{t("ws.policy.idleRow")}</span>
        {num("autoIdleMin")}
        <span className="text-muted-foreground">{t("ws.policy.idleTail")}</span>
      </p>
      <h2 className="mt-2 text-sm font-semibold">{t("ws.policy.extraTitle")}</h2>
      <p className={row}>
        <span className="w-20 text-muted-foreground">{t("ws.policy.nightRow")}</span>
        {opt("nightPct", nightPctOf(policy), 200)}
        <span className="text-muted-foreground">{t("ws.policy.nightTail")}</span>
      </p>
      <p className={row}>
        <span className="w-20 text-muted-foreground">{t("ws.policy.holidayRow")}</span>
        {opt("holidayPct", holidayPctOf(policy), 300)}
        <span className="text-muted-foreground">{t("ws.policy.holidayTail")}</span>
      </p>
    </section>
  );
}
