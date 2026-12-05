import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { sessionUrl, type Checkpoint, type HubMap } from "./data";
import { SearchBox } from "./ui";

/**
 * Сессии — отсечки из `map/checkpoints`: свежие сверху. У каждой виден
 * идентификатор (имя файла) — его можно скопировать и назвать в новом треде,
 * чтобы продолжить с того места. Если сессия записала `sessionId` или `url`,
 * они тоже видны.
 */
export function Sessions({ map }: { map: HubMap }) {
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const list = [...map.checkpoints]
    .sort((a, b) => b.id.localeCompare(a.id))
    .filter(
      (c) =>
        !s ||
        [c.id, c.session, c.sessionId, c.summary, ...asList(c.done), ...asList(c.next)]
          .join(" ")
          .toLowerCase()
          .includes(s),
    );
  return (
    <section>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-heading">Сессии · {map.checkpoints.length}</h2>
        <span className="ml-auto" />
        <SearchBox value={q} onChange={setQ} placeholder="Сессия, номер PR, слово" />
      </div>
      <ul className="mt-4 grid gap-3 lg:grid-cols-2">
        {list.map((c) => (
          <li key={c.id}>
            <SessionCard c={c} />
          </li>
        ))}
      </ul>
      {!list.length && <p className="mt-4 text-sm text-muted-foreground">Ничего не нашлось.</p>}
    </section>
  );
}

function SessionCard({ c }: { c: Checkpoint }) {
  const url = c.url || sessionUrl(c.sessionId ?? "");
  return (
    <article className="r-window h-full border border-[var(--wh-line)] bg-[var(--wh-tile)] p-4 text-sm">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <strong className="font-heading">{c.session ?? c.id}</strong>
        <span className="text-xs tabular-nums text-muted-foreground">{c.date}</span>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--wh-blue)] hover:underline"
          >
            Открыть тред <ExternalLink className="size-3" />
          </a>
        )}
      </header>
      <div className="mt-1 flex flex-wrap gap-2">
        <IdChip label="ID" value={c.id} />
        {c.sessionId && <IdChip label="Сессия" value={c.sessionId} />}
      </div>
      {c.summary && <p className="mt-2">{c.summary}</p>}
      <Points title="Сделано" items={c.done} />
      <Points title="Дальше" items={c.next} />
      <Points title="Вопросы" items={c.questions} />
    </article>
  );
}

function IdChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return (
    <button
      type="button"
      onClick={copy}
      title="Скопировать"
      className="inline-flex h-6 items-center gap-1.5 rounded-full bg-[var(--wh-soft)] px-2.5 font-mono text-xs text-muted-foreground hover:text-[var(--wh-blue)]"
    >
      <span className="font-sans">{label}</span>
      {value}
      {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
    </button>
  );
}

/** Отсечки пишут треды руками: поле может оказаться строкой — читаем мягко. */
function asList(v: unknown): string[] {
  if (typeof v === "string") return v.trim() ? [v] : [];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function Points({ title, items: raw }: { title: string; items?: unknown }) {
  const items = asList(raw);
  if (!items.length) return null;
  return (
    <div className="mt-3">
      <h3 className="text-xs text-muted-foreground">{title}</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}
