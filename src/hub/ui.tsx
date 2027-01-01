import { ChevronRight, Folder, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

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
              "hover:text-primary",
              i === path.length - 1 && "font-medium text-foreground",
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
      className="rounded-xl flex w-full items-start gap-3 border border-border bg-card p-4 text-left transition-colors hover:border-primary"
    >
      <Folder className="mt-0.5 size-4 shrink-0 text-primary" />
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

/** Масштаб холста: одинаковый на «Карте», «Процессах» и «Данных». */
export function Zoom(props: { k: number; zoomBy: (f: number) => void; onFit: () => void }) {
  return (
    <>
      <Button
        size="icon-sm"
        variant="outline"
        aria-label="Уменьшить"
        onClick={() => props.zoomBy(0.8)}
      >
        <Minus />
      </Button>
      <span className="w-10 text-center text-xs tabular-nums text-muted-foreground">
        {Math.round(props.k * 100)}%
      </span>
      <Button
        size="icon-sm"
        variant="outline"
        aria-label="Увеличить"
        onClick={() => props.zoomBy(1.25)}
      >
        <Plus />
      </Button>
      <Button size="sm" variant="outline" onClick={props.onFit}>
        Вместить
      </Button>
    </>
  );
}

export function SearchBox(props: {
  value: string;
  onChange: (v: string) => void;
  onEscape?: () => void;
  placeholder: string;
}) {
  return (
    <Input
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={(e) => e.key === "Escape" && props.onEscape?.()}
      placeholder={props.placeholder}
      aria-label={props.placeholder}
      className="w-64"
    />
  );
}

/** Строка меню пульта — как `NavRow` кабинета: 36 px, иконка 18 px, тихий цвет меню. */
export const NAV_ROW =
  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium transition-colors";
export const NAV_IDLE = "text-menu-muted hover:bg-menu-hover hover:text-menu-foreground";
export const NAV_ROW_IDLE = `${NAV_ROW} ${NAV_IDLE}`;

export const TILES = "mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3";
