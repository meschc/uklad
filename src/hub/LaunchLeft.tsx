import { cn } from "@/lib/utils";
import { STATUS_WORD, branchOf, byOrder, type HubMap, type MapNode } from "./data";
import { Dot } from "./NodeCard";

/** «Осталось до запуска» — карточки по веткам, без сплошного текста; этапы — одной строкой. */
export function LaunchLeft({ map, onOpen }: { map: HubMap; onOpen: (id: string) => void }) {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const left = map.nodes.filter(
    (n) => n.launch === "before" && n.status && n.status !== "done" && n.id !== "launch",
  );
  const groups = new Map<string, MapNode[]>();
  for (const n of left) {
    const b = branchOf(n, byId)?.title ?? "Прочее";
    groups.set(b, [...(groups.get(b) ?? []), n]);
  }
  const stages = [...map.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return (
    <div>
      <ol className="flex flex-wrap gap-2">
        {stages.map((s) => (
          <li
            key={s.id}
            title={s.criteria}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              s.status === "done"
                ? "border-transparent bg-muted text-muted-foreground"
                : "border-border",
              s.status === "now" && "border-primary text-primary",
            )}
          >
            {s.title}
            {s.when && <span className="ml-1 text-muted-foreground">· {s.when}</span>}
          </li>
        ))}
      </ol>
      <p className="mt-6 text-sm text-muted-foreground">Осталось до запуска: {left.length}</p>
      <div className="mt-3 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {[...groups].map(([title, list]) => (
          <section key={title}>
            <h3 className="border-b border-border pb-2 text-base font-heading">
              {title} <span className="text-sm text-muted-foreground">{list.length}</span>
            </h3>
            <ul className="mt-2 flex flex-col gap-1">
              {list.sort(byOrder).map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(n.id)}
                    className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
                  >
                    <Dot s={n.status} />
                    <span className="min-w-0 flex-1">{n.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {STATUS_WORD[n.status!]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
