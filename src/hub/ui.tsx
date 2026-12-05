import { ChevronRight, Folder } from "lucide-react";
import { cn } from "@/lib/utils";

/** Путь сверху, как в папках: каждый шаг — кнопка назад до него. */
export function Crumbs({
  path,
  onGo,
}: {
  path: { label: string; to: string }[];
  onGo: (to: string) => void;
}) {
  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
      {path.map((p, i) => (
        <span key={p.to} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="size-3.5" />}
          <button
            type="button"
            onClick={() => onGo(p.to)}
            className={cn(
              "hover:text-[var(--wh-blue)]",
              i === path.length - 1 && "font-medium text-[var(--wh-ink)]",
            )}
          >
            {p.label}
          </button>
        </span>
      ))}
    </nav>
  );
}

/** Плитка-папка: название, подпись и счётчик. */
export function FolderTile(props: {
  title: string;
  hint?: string;
  count?: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className="r-window flex w-full items-start gap-3 border border-[var(--wh-line)] bg-[var(--wh-tile)] p-4 text-left transition-colors hover:border-[var(--wh-blue)]"
    >
      <Folder className="mt-0.5 size-4 shrink-0 text-[var(--wh-blue)]" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-heading leading-snug">{props.title}</span>
        {props.hint && (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{props.hint}</span>
        )}
      </span>
      {props.count !== undefined && (
        <span className="text-sm tabular-nums text-muted-foreground">{props.count}</span>
      )}
    </button>
  );
}

export function SearchBox(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <input
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      placeholder={props.placeholder}
      className="h-9 w-64 rounded-full border border-border bg-background px-4 text-sm outline-none focus:border-[var(--wh-blue)]"
    />
  );
}

export const TILES = "mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3";
