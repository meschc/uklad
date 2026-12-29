import { ExternalLink } from "lucide-react";
import { card } from "@/components/ui/card";

/**
 * Ссылки продукта — своя вкладка (Кирилл 28.12): сайт, админка, ДС, GitHub.
 * Список задаёт сервер пульта (`LINKS` в `vite.hub.config.ts`).
 */
export function Links({ links }: { links: { title: string; url: string; hint?: string }[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {links.map((l) => (
        <li key={l.url}>
          <a
            href={l.url}
            target="_blank"
            rel="noopener noreferrer"
            className={card({
              className:
                "flex items-start gap-3 transition-colors hover:border-primary/40 hover:bg-primary/5",
            })}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{l.title}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {l.hint ?? l.url.replace(/^https?:\/\//, "")}
              </span>
            </span>
            <ExternalLink className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          </a>
        </li>
      ))}
    </ul>
  );
}
