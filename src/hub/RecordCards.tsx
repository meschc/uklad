import { useState } from "react";
import { ChevronRight, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  backOf,
  fieldsOf,
  JOURNAL,
  lineOf,
  outOf,
  timeOf,
  titleOf,
  when,
  type Graph,
  type Group,
  type Ref,
} from "./recordGraph";
import { typeOf } from "./recordTypes";
import { SearchBox } from "./ui";
import { useDrag } from "./useCanvas";

/** Карточки обхода по данным: сама запись и список записей. */

export const CARD_W = 340;
/** Что открыть и от какой строки карточки вести линию (её середина от верха). */
export type Open = (what: { ref: Ref } | { list: Group; of?: string }, from: HTMLElement) => void;

type Frame = {
  at: [number, number];
  zoom: number;
  isLast: boolean;
  onMove: (to: [number, number]) => void;
  onClose?: () => void;
};

function Shell(
  props: Frame & {
    icon: LucideIcon;
    kind: string;
    title: string;
    children: React.ReactNode;
  },
) {
  const drag = useDrag({ at: props.at, zoom: props.zoom, onMove: props.onMove });
  const Icon = props.icon;
  return (
    <article
      data-grab
      data-card
      aria-label={`${props.kind}: ${props.title}`}
      style={{ left: props.at[0], top: props.at[1], width: CARD_W }}
      className={cn(
        "absolute cursor-auto rounded-xl border bg-card text-sm shadow-sm",
        props.isLast ? "border-primary" : "border-border",
      )}
    >
      <header className="flex items-start gap-2.5 border-b border-border p-3">
        <div
          {...drag.handlers}
          className="flex min-w-0 flex-1 cursor-move touch-none select-none items-start gap-2.5"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-muted-foreground">{props.kind}</span>
            <span className="line-clamp-2 font-semibold leading-snug">{props.title}</span>
          </span>
        </div>
        {props.onClose && (
          <Button size="icon-sm" variant="ghost" aria-label="Убрать" onClick={props.onClose}>
            <X />
          </Button>
        )}
      </header>
      {props.children}
    </article>
  );
}

/** У кого журнал ждут всегда: пустой называем словами, а не прячем строку. */
const ACTORS = new Set(["staff", "products", "boxes"]);

export function RecordCard(props: Frame & { g: Graph; id: string; open: Open }) {
  const { g, id, open } = props;
  const [isFull, setFull] = useState(false);
  const { type, row } = g.byId.get(id)!;
  const t = typeOf(type);
  const fields = fieldsOf(g, type, row);
  const back = backOf(g, row);
  const last = back.find((x) => x.key === JOURNAL)?.refs[0];
  const few = isFull ? fields : fields.slice(0, 5);
  return (
    <Shell {...props} icon={t.icon} kind={t.one} title={titleOf(g, type, row)}>
      {fields.length > 0 && (
        <dl className="px-3 py-2">
          {few.map((f) => (
            <div key={f.key} className="flex justify-between gap-3 py-0.5">
              <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 truncate text-right tabular-nums" title={f.value}>
                {f.value}
              </dd>
            </div>
          ))}
          {fields.length > few.length && (
            <button
              type="button"
              className="mt-0.5 text-xs text-primary"
              onClick={() => setFull(true)}
            >
              Ещё {fields.length - few.length}
            </button>
          )}
        </dl>
      )}
      {last && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Последнее действие: {titleOf(g, last.type, g.byId.get(last.id)!.row).toLowerCase()},{" "}
          {when(timeOf(g.byId.get(last.id)!.row))}
        </p>
      )}
      {!last && ACTORS.has(type) && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Журнал действий пуст
        </p>
      )}
      <Links title="Связано с" groups={outOf(g, row)} g={g} of={id} open={open} />
      <Links title="Где встречается" groups={back} g={g} of={id} open={open} />
    </Shell>
  );
}

function Links(props: { title: string; groups: Group[]; g: Graph; of: string; open: Open }) {
  const { groups, g, of, open } = props;
  if (!groups.length) return null;
  return (
    <section className="border-t border-border p-1.5">
      <h3 className="px-1.5 py-1 text-xs text-muted-foreground">{props.title}</h3>
      {groups.map((x) => {
        // Одна связь открывается сразу, несколько — списком. Журнал — всегда список.
        const one = x.refs.length === 1 && x.key !== JOURNAL ? x.refs[0] : null;
        const target = one && g.byId.get(one.id)!;
        return (
          <button
            key={x.key}
            type="button"
            onClick={(e) => open(one ? { ref: one } : { list: x, of }, e.currentTarget)}
            className="flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-primary/10"
          >
            <span className="shrink-0">{x.label}</span>
            <span className="min-w-0 flex-1 truncate text-right tabular-nums text-muted-foreground">
              {target ? titleOf(g, target.type, target.row) : x.refs.length}
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        );
      })}
    </section>
  );
}

const SHOWN = 100;

export function ListCard(
  props: Frame & {
    g: Graph;
    group: Group;
    /** Чей это список: своё имя в его строках не повторяем. */
    of?: string;
    icon: LucideIcon;
    kind: string;
    open: Open;
  },
) {
  const { g, group, of, open } = props;
  const [q, setQ] = useState("");
  const lines = group.refs.map((ref) => ({ ref, ...lineOf(g, ref, of) }));
  const word = q.trim().toLowerCase();
  const found = word
    ? lines.filter((l) =>
        [l.title, ...l.near.map((n) => n.title)].some((x) => x.toLowerCase().includes(word)),
      )
    : lines;
  return (
    <Shell {...props} title={`${group.label}, ${group.refs.length}`}>
      {lines.length > 8 && (
        <div className="p-2 [&_input]:w-full">
          <SearchBox value={q} onChange={setQ} placeholder="Найти в списке" />
        </div>
      )}
      <ul data-scroll className="max-h-96 overflow-y-auto overscroll-contain p-1.5">
        {found.slice(0, SHOWN).map((l) => (
          <li key={l.ref.id}>
            {l.at ? (
              <div className="rounded-md px-1.5 py-1.5">
                <p className="flex justify-between gap-3">
                  <span>{l.title}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {l.at}
                  </span>
                </p>
                {l.near.map((n) => (
                  <button
                    key={n.ref.id}
                    type="button"
                    onClick={(e) => open({ ref: n.ref }, e.currentTarget)}
                    className="block max-w-full truncate text-left text-xs text-primary hover:underline"
                  >
                    {n.title}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={(e) => open({ ref: l.ref }, e.currentTarget)}
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-primary/10"
              >
                <span className="min-w-0 flex-1 truncate">{l.title}</span>
                {l.qty !== undefined && (
                  <span className="shrink-0 tabular-nums text-muted-foreground">{l.qty} шт.</span>
                )}
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            )}
          </li>
        ))}
        {!found.length && <li className="px-1.5 py-2 text-muted-foreground">Ничего не нашлось</li>}
      </ul>
      {found.length > SHOWN && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Видны первые {SHOWN} из {found.length}, остальное через поиск.
        </p>
      )}
    </Shell>
  );
}
