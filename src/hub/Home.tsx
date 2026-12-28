import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavGroup } from "./HubNav";
import { Dot } from "./NodeCard";
import { TaskList } from "./Tasks";
import { openTasks, stagesOf } from "./tasks";
import type { HubMap, HubStatus, MapNode } from "./data";

/**
 * Главная «Пульт» (Кирилл 28.12): где мы на пути к запуску, что делать Кириллу,
 * что идёт без него — и вход в каждый раздел. Своих данных здесь нет, только
 * первые строки остальных вкладок.
 */

const TOP = 5;
const fresh = (a: MapNode, b: MapNode) => (b.updated ?? "").localeCompare(a.updated ?? "");

export function Home<T extends string>({
  map,
  status,
  groups,
  hints,
  onTab,
  onTask,
  onNode,
}: {
  map: HubMap;
  status: HubStatus | null;
  groups: NavGroup<T>[];
  hints: Record<T, string>;
  onTab: (t: string) => void;
  onTask: (id: string) => void;
  onNode: (id: string) => void;
}) {
  const mine = openTasks(map);
  const by = (...s: string[]) => map.nodes.filter((n) => s.includes(n.status ?? "")).sort(fresh);
  const stuck = by("blocked", "question");
  const now = by("now").filter((n) => n.id !== "launch");
  const check = map.nodes.filter((n) => n.status === "check" && n.launch === "before").length;
  const left = map.nodes.filter(
    (n) => n.launch === "before" && n.status && n.status !== "done" && n.id !== "launch",
  ).length;
  const last = [...map.checkpoints]
    .filter((c) => (c.date ?? "") <= new Date().toISOString().slice(0, 10))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];

  return (
    <div className="flex flex-col gap-8">
      <button type="button" onClick={() => onTab("goals")} className="group text-left">
        <ol className="grid auto-cols-fr grid-flow-col gap-1.5">
          {stagesOf(map).map((s) => (
            <li key={s.id} className="min-w-0">
              <span
                className={cn(
                  "block h-1.5 rounded-full",
                  s.status === "done"
                    ? "bg-success"
                    : s.status === "now"
                      ? "bg-primary"
                      : "bg-muted",
                )}
              />
              <span
                className={cn(
                  "mt-2 block text-pretty text-xs leading-snug group-hover:text-foreground",
                  s.status === "now" ? "font-medium" : "text-muted-foreground",
                )}
              >
                {s.title}
              </span>
            </li>
          ))}
        </ol>
      </button>

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[3fr_2fr]">
        <Block title="Сделать мне" count={mine.length} onAll={() => onTab("tasks")}>
          <TaskList map={map} tasks={mine.slice(0, TOP)} onOpen={onTask} short />
        </Block>
        <div className="flex flex-col gap-8">
          {!!stuck.length && (
            <Block title="Стоит и ждёт" count={stuck.length} onAll={() => onTab("board")}>
              <Nodes list={stuck.slice(0, TOP)} onOpen={onNode} />
            </Block>
          )}
          <Block title="Осталось до запуска" count={left} onAll={() => onTab("launch")}>
            <p className="border-t border-border pt-3 text-sm text-muted-foreground">
              {check} из них сделаны и ждут проверки глазами.
            </p>
          </Block>
        </div>
        <Block title="В работе" count={now.length} onAll={() => onTab("board")}>
          <Nodes list={now.slice(0, TOP)} onOpen={onNode} />
        </Block>
        <Block title="Последнее" onAll={() => onTab("updates")}>
          <ul className="border-t border-border text-sm">
            {last?.summary && (
              <li className="border-b border-border py-2.5 text-muted-foreground">
                {last.summary}
              </li>
            )}
            {status?.pulls.slice(0, 3).map((p) => (
              <li key={p.number} className="truncate border-b border-border py-2.5">
                <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-primary">
                  {p.title}
                </a>
              </li>
            ))}
          </ul>
        </Block>
      </div>

      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="mb-2 text-xs text-muted-foreground">{g.title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {g.items.map(({ value, label, icon: Icon }) => (
              <li key={value}>
                <button
                  type="button"
                  onClick={() => onTab(value)}
                  className="flex h-full w-full items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="mt-0.5 block text-pretty text-xs text-muted-foreground">
                      {hints[value]}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Block(props: { title: string; count?: number; onAll: () => void; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <button
        type="button"
        onClick={props.onAll}
        className="group mb-2 flex items-center gap-2 text-base font-semibold hover:text-primary"
      >
        {props.title}
        {props.count !== undefined && (
          <span className="font-normal tabular-nums text-muted-foreground">{props.count}</span>
        )}
        <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </button>
      {props.children}
    </section>
  );
}

function Nodes({ list, onOpen }: { list: MapNode[]; onOpen: (id: string) => void }) {
  return (
    <ul className="border-t border-border">
      {list.map((n) => (
        <li key={n.id} className="border-b border-border">
          <button
            type="button"
            onClick={() => onOpen(n.id)}
            className="flex w-full items-center gap-2.5 py-2.5 text-left text-sm hover:text-primary"
          >
            <Dot s={n.status} />
            <span className="truncate">{n.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
