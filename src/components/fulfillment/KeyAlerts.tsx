import { useEffect, useState } from "react";
import { AlertTriangle, KeyRound } from "lucide-react";
import { connectorsRepository } from "@/lib/data/connectorsRepository";
import { daysLeft, keyAlerts, type KeyAlert } from "@/lib/connectorAlerts";
import { selectCan, useEditor } from "@/lib/store";
import { useT, type TFunc } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Перечитываем раз в 10 минут: подкачка ходит раз в 1,5, а срок меряется днями. */
const REFRESH_MS = 10 * 60_000;
/** Больше трёх строк — уже не полоска, а экран; остальное — числом. */
const SHOWN = 3;

/** Название площадки, как его говорят на складе (в справочнике — имя API). */
const PLATFORM: Record<string, string> = {
  wildberries: "Wildberries",
  ozon: "Ozon",
  "yandex-market": "Яндекс Маркета",
};
const platform = (system: string, lang: string) =>
  lang === "en" && system === "yandex-market" ? "Yandex Market" : (PLATFORM[system] ?? system);

function line(a: KeyAlert, t: TFunc, now: number): string {
  const vars = { platform: platform(a.system, t.lang), label: a.label };
  if (a.kind === "expired") return t("integr.key.expired", vars);
  if (a.kind === "rejected") return t("integr.key.rejected", vars);
  const date = new Date(a.expiresAt ?? now).toLocaleDateString(
    t.lang === "en" ? "en-GB" : "ru-RU",
    { day: "numeric", month: "long" },
  );
  return t("integr.key.soon", { ...vars, date, n: daysLeft(a.expiresAt ?? now, now) });
}

/**
 * Полоска над любым экраном кабинета: ключ площадки истёк, отклонён или
 * истекает в ближайшие 14 дней. Видят те, кто может заменить ключ
 * (`integrations.manage`): владелец — все склады, начальник — свой (так
 * отдаёт сервер). Демо ключей не хранит — полоски там нет.
 */
export function KeyAlerts() {
  const t = useT();
  const server = useEditor((s) => s.session.source === "server");
  const can = useEditor(selectCan("integrations.manage"));
  const view = useEditor((s) => s.appView);
  const goToView = useEditor((s) => s.goToView);
  const [alerts, setAlerts] = useState<KeyAlert[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!server || !can) return;
    let alive = true;
    const load = () =>
      void connectorsRepository.list().then((res) => {
        if (!alive || !res.ok) return;
        const at = Date.now();
        setNow(at);
        setAlerts(keyAlerts(res.data, at));
      });
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [server, can]);

  if (!server || !can || alerts.length === 0) return null;
  const broken = alerts.some((a) => a.kind !== "soon");
  const rest = alerts.length - SHOWN;

  return (
    <div
      role={broken ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2",
        broken
          ? "border-destructive/40 bg-destructive/5"
          : "border-warning-fill/70 bg-warning-fill/15",
      )}
    >
      {broken ? (
        <AlertTriangle className="size-4 shrink-0 text-destructive" />
      ) : (
        <KeyRound className="size-4 shrink-0 text-warning-ink" />
      )}
      <div className="min-w-0 flex-1 text-sm">
        {alerts.slice(0, SHOWN).map((a) => (
          <p key={a.id} className="font-medium">
            {line(a, t, now)}
          </p>
        ))}
        {rest > 0 && <p className="font-medium">{t("integr.key.more", { n: rest })}</p>}
        <p className="max-w-[70ch] text-pretty text-xs text-muted-foreground">
          {t("integr.key.todo")}
        </p>
      </div>
      {view !== "integrations" && (
        <Button size="sm" variant="outline" onClick={() => goToView("integrations")}>
          {t("integr.key.open")}
        </Button>
      )}
    </div>
  );
}
