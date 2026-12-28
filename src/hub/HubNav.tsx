import { useState } from "react";
import { Download, RefreshCw, Terminal, type LucideIcon } from "lucide-react";
import { UkladLockup } from "@/components/brand/UkladLockup";
import { cn } from "@/lib/utils";
import { NAV_IDLE, NAV_ROW, NAV_ROW_IDLE } from "./ui";
import { openTerminal, updateHub, type HubStatus } from "./data";

type NavItem<T extends string> = { value: T; label: string; icon: LucideIcon };
export type NavGroup<T extends string> = { title: string; items: NavItem<T>[] };

/**
 * Меню пульта слева — как `SideNav` кабинета (Кирилл 05.12): те же токены
 * `menu`, высота строки 36, активный пункт «неоном». Внизу — экспорт
 * и терминал такими же строками, как «Настройки» и «Выйти» у кабинета.
 */

export function HubNav<T extends string>({
  groups,
  value,
  onChange,
  status,
  onUpdated,
}: {
  groups: NavGroup<T>[];
  value: T;
  onChange: (v: T) => void;
  status: HubStatus | null;
  onUpdated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = async () => {
    setBusy(true);
    setNote(await updateHub());
    setBusy(false);
    onUpdated();
  };
  // После нажатия — его итог, иначе — как идёт сверка, которая раз в минуту сама.
  const isBad = note ? !note.ok : !!status?.stale.length;
  const line = isBad
    ? (note?.text ?? "Свежее не приходит, нажми «Обновить»")
    : [note?.text, status?.fresh && `Сверено в ${status.fresh}`].filter(Boolean).join(". ");

  return (
    <nav
      aria-label="Разделы пульта"
      className="flex h-screen w-56 shrink-0 flex-col gap-0.5 overflow-y-auto bg-menu px-2 py-3 text-menu-foreground"
    >
      <a
        href="#home/root"
        title="На главную"
        className="mb-2 flex min-h-12 items-center gap-2 p-1.5"
      >
        <UkladLockup onMenu label="Пульт" />
      </a>
      {groups.map((g) => (
        <div key={g.title} className="mb-2 flex flex-col gap-0.5">
          <p className="px-2.5 pb-1 pt-2 text-xs text-menu-muted">{g.title}</p>
          {g.items.map(({ value: v, label, icon: Icon }) => (
            <button
              key={v}
              type="button"
              onClick={() => onChange(v)}
              aria-current={v === value ? "page" : undefined}
              className={cn(
                NAV_ROW,
                v === value
                  ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/30"
                  : NAV_IDLE,
              )}
            >
              <Icon className="size-[1.15rem] shrink-0" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-menu-border pt-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void refresh()}
          title="Забрать с GitHub свежие данные и новую версию хаба"
          className={NAV_ROW_IDLE}
        >
          <RefreshCw
            className={cn("size-[1.15rem] shrink-0", busy && "motion-safe:animate-spin")}
          />
          {busy ? "Обновляю…" : "Обновить"}
        </button>
        <p
          role="status"
          className={cn(
            "text-pretty px-3 text-xs empty:hidden",
            isBad ? "text-destructive" : "text-menu-muted",
          )}
        >
          {!busy && line}
        </p>
        <a
          href="/api/export"
          title="Все данные одним архивом. Внутри финансы и договоры, целиком не пересылай"
          className={NAV_ROW_IDLE}
        >
          <Download className="size-[1.15rem] shrink-0" />
          Экспорт
        </a>
        <button type="button" onClick={() => void openTerminal()} className={NAV_ROW_IDLE}>
          <Terminal className="size-[1.15rem] shrink-0" />
          Терминал
        </button>
        {status && (
          <a
            href="#updates/root"
            title="Что нового"
            className="w-fit rounded px-3 pt-1 text-xs tabular-nums text-menu-muted hover:text-menu-foreground"
          >
            v{status.version}
          </a>
        )}
      </div>
    </nav>
  );
}
