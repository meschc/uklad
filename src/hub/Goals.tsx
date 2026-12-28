import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { STATUS_WORD, type HubMap, type NodeStatus } from "./data";
import { Dot } from "./NodeCard";
import { TaskList } from "./Tasks";
import { isDone, stagesOf } from "./taskRules";

/**
 * «Цели» — путь к запуску по этапам (`map/stages`): что считается сделанным и
 * какие задачи Кирилла туда ведут. Ниже — дальние ориентиры, к ним не спешим.
 */

export function Goals({
  map,
  onTask,
  onNode,
}: {
  map: HubMap;
  onTask: (id: string) => void;
  onNode: (id: string) => void;
}) {
  const far = map.nodes.filter((n) => n.id.startsWith("vision-"));
  return (
    <div className="max-w-4xl">
      <ol>
        {stagesOf(map).map((s, i, all) => {
          const tasks = map.tasks.filter((t) => t.stage === s.id && !isDone(map, t));
          return (
            <li key={s.id} className="flex gap-4">
              <span className="flex flex-col items-center">
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums",
                    s.status === "done" && "border-success bg-success text-white",
                    s.status === "now" && "border-primary text-primary",
                    !["done", "now"].includes(s.status ?? "") && "text-muted-foreground",
                  )}
                >
                  {s.status === "done" ? <Check className="size-4" /> : i + 1}
                </span>
                {i < all.length - 1 && <span className="w-px flex-1 bg-border" />}
              </span>
              <div className="min-w-0 flex-1 pb-8">
                <h2 className="flex items-baseline gap-3 pt-0.5 text-base font-semibold">
                  {s.title}
                  <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                    <Dot s={s.status as NodeStatus} />
                    {STATUS_WORD[s.status as NodeStatus]}
                    {s.when && ` · ${s.when}`}
                  </span>
                </h2>
                {s.criteria && (
                  <p className="mt-1 max-w-[70ch] text-pretty text-sm text-muted-foreground">
                    {s.status === "done" ? "Сделано" : "Готово, когда"}: {s.criteria}
                  </p>
                )}
                {!!tasks.length && (
                  <div className="mt-3">
                    <TaskList map={map} tasks={tasks} onOpen={onTask} short />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {!!far.length && (
        <section>
          <h2 className="mb-1 text-xs text-muted-foreground">Дальние ориентиры, после запуска</h2>
          <ul className="border-t border-border">
            {far.map((n) => (
              <li key={n.id} className="border-b border-border">
                <button
                  type="button"
                  onClick={() => onNode(n.id)}
                  className="w-full py-3 text-left text-sm font-medium hover:text-primary"
                >
                  {n.title.replace(/^Дальний ориентир: /, "")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
