import { useState } from "react";
import { Smartphone, SquareDot, Workflow } from "lucide-react";
import { searchProcesses, type Hit } from "./findProcess";
import { SearchBox } from "./ui";

const KIND: Record<Hit["kind"], { icon: typeof Workflow; label: string }> = {
  process: { icon: Workflow, label: "Процесс" },
  step: { icon: SquareDot, label: "Этап" },
  screen: { icon: Smartphone, label: "Экран" },
};

/** Строка поиска «Процессов»: найденное — списком под ней, Enter открывает первое. */
export function ProcessSearch({ onGo }: { onGo: (n: string) => void }) {
  const [query, setQuery] = useState("");
  const hits = searchProcesses(query);
  const go = (to: string) => {
    setQuery("");
    onGo(to);
  };
  return (
    <form
      role="search"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        if (hits[0]) go(hits[0].to);
      }}
    >
      <SearchBox
        value={query}
        onChange={setQuery}
        onEscape={() => setQuery("")}
        placeholder="Процесс, этап или экран"
      />
      {query.trim() && (
        <ul className="absolute right-0 top-full z-20 mt-1 max-h-96 w-96 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg">
          {hits.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">Ничего не нашлось</li>
          )}
          {hits.map((h) => {
            const { icon: Icon, label } = KIND[h.kind];
            return (
              <li key={h.to}>
                <button
                  type="button"
                  onClick={() => go(h.to)}
                  className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block">{h.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{h.where}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}
