import { ChevronRight, Package, Store, Users, Warehouse } from "lucide-react";
import type { Table } from "./data";
import { CORE, dependents, tableTitle, type Core } from "./core";
import { hasDemo } from "./demoRows";

/**
 * Вход в таблицы — от ядра: главная таблица сущности и всё, что на неё
 * ссылается. Схемы базы (uklad / auth / meta) — ниже, для тех, кто ищет по ним.
 */

const ICON: Record<string, typeof Package> = {
  product: Package,
  people: Users,
  warehouse: Warehouse,
  partner: Store,
};

export function TablesCore({ all, onGo }: { all: Table[]; onGo: (to: string) => void }) {
  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-2">
      {CORE.map((c) => (
        <CoreCard key={c.id} core={c} all={all} onGo={onGo} />
      ))}
    </div>
  );
}

function CoreCard({ core, all, onGo }: { core: Core; all: Table[]; onGo: (to: string) => void }) {
  const Icon = ICON[core.id] ?? Package;
  const byId = new Map(all.map((t) => [t.id, t]));
  const own = core.tables.flatMap((id) => byId.get(id) ?? []);
  const deps = dependents(core, all).sort((a, b) =>
    tableTitle(a.table).localeCompare(tableTitle(b.table), "ru"),
  );
  return (
    <article className="r-window border border-[var(--wh-line)] bg-[var(--wh-tile)] p-4 text-sm">
      <header className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className="font-heading text-base">{core.title}</h3>
          <p className="text-xs text-muted-foreground">{core.about}</p>
        </div>
      </header>
      <ul className="mt-3 flex flex-wrap gap-2">
        {own.map((t, i) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onGo(t.id)}
              className={
                i === 0
                  ? "inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 font-medium text-primary-foreground"
                  : "inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--wh-blue)] px-3 font-medium text-[var(--wh-blue)]"
              }
            >
              {tableTitle(t)}
              {hasDemo(t.id) && <span className="text-xs opacity-75">· демо</span>}
            </button>
          </li>
        ))}
      </ul>
      <h4 className="mt-4 text-xs text-muted-foreground">Внутри · {deps.length}</h4>
      <ul className="mt-1 divide-y divide-[var(--wh-line)]">
        {deps.map((d) => (
          <li key={d.table.id}>
            <button
              type="button"
              onClick={() => onGo(d.table.id)}
              className="flex w-full items-center gap-2 py-1.5 text-left hover:text-[var(--wh-blue)]"
            >
              <span className="min-w-0 flex-1 truncate">{tableTitle(d.table)}</span>
              <span
                title={
                  d.isDeclared
                    ? "Связь в базе (references)"
                    : "Связь по имени поля — база её не проверяет"
                }
                className="truncate font-mono text-xs text-muted-foreground"
              >
                {d.via.join(", ")}
                {!d.isDeclared && " · по имени"}
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </article>
  );
}
