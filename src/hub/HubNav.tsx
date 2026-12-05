import { Download, Terminal, type LucideIcon } from "lucide-react";
import { UkladLockup } from "@/components/brand/UkladLockup";
import { cn } from "@/lib/utils";
import { LinksMenu } from "./LinksMenu";
import { openTerminal, type HubStatus } from "./data";

type NavItem<T extends string> = { value: T; label: string; icon: LucideIcon };
export type NavGroup<T extends string> = { title: string; items: NavItem<T>[] };

/**
 * Меню пульта слева — как `SideNav` кабинета (Кирилл 05.12): те же токены
 * `menu`, высота строки 36, активный пункт «неоном». Внизу — ссылки, экспорт
 * и терминал, чтобы шапка не понадобилась.
 */
export function HubNav<T extends string>({
  groups,
  value,
  onChange,
  status,
}: {
  groups: NavGroup<T>[];
  value: T;
  onChange: (v: T) => void;
  status: HubStatus | null;
}) {
  return (
    <nav
      aria-label="Разделы пульта"
      className="sticky top-0 flex h-screen w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-menu-border bg-menu px-2 py-3 text-menu-foreground"
    >
      <a href="#nodes/root" className="mb-2 flex min-h-12 items-center gap-2 p-1.5">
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
                "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium transition-colors",
                v === value
                  ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/30"
                  : "text-menu-muted hover:bg-menu-hover hover:text-menu-foreground",
              )}
            >
              <Icon className="size-[1.15rem] shrink-0" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="mt-auto flex flex-col items-start gap-2 pt-2">
        {status && <LinksMenu links={status.links} />}
        <a
          href="/api/export"
          title="Карта, таблицы и список документов одним файлом"
          className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--wh-soft)] px-4 text-sm font-medium hover:text-[var(--wh-blue)]"
        >
          <Download className="size-4" />
          Экспорт
        </a>
        <button
          type="button"
          onClick={() => void openTerminal()}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          <Terminal className="size-4" />
          Терминал
        </button>
        {status && <p className="px-1 text-xs tabular-nums text-menu-muted">v{status.version}</p>}
      </div>
    </nav>
  );
}
