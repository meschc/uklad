import { useEffect, useRef, useState } from "react";
import { ExternalLink, Link2 } from "lucide-react";
import { NAV_ROW_IDLE } from "./ui";

/**
 * Ссылки продукта — кнопкой внизу меню слева, поэтому доступны с любой вкладки;
 * список раскрывается вверх.
 * Список задаёт сервер пульта (`LINKS` в `vite.hub.config.ts`).
 */
export function LinksMenu({ links }: { links: { title: string; url: string }[] }) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    addEventListener("mousedown", close);
    addEventListener("keydown", close);
    return () => {
      removeEventListener("mousedown", close);
      removeEventListener("keydown", close);
    };
  }, [isOpen]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={isOpen}
        className={NAV_ROW_IDLE}
      >
        <Link2 className="size-[1.15rem] shrink-0" />
        Ссылки
      </button>
      {isOpen && (
        <ul className="absolute bottom-11 left-0 z-20 w-72 rounded-xl border border-border bg-background p-1.5 text-sm shadow-lg">
          {links.map((l) => (
            <li key={l.url}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-muted hover:text-primary"
              >
                <span className="min-w-0 flex-1 truncate">{l.title}</span>
                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
