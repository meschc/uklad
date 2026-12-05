import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { loadDoc, loadDocs, type Doc } from "./data";
import { FilePreview } from "./FilePreview";
import { mdToHtml } from "./md";
import { SearchBox } from "./ui";

/**
 * Документы с предпросмотром: открытые — из репозитория (CLAUDE.md, docs/),
 * закрытые — из uklad-hub. Список собирается из файлов на каждый заход.
 * HTML-документ показываем в изолированной рамке без скриптов.
 */

const PROSE =
  "max-w-3xl text-sm leading-relaxed [&_a]:text-[var(--wh-blue)] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-[var(--wh-soft)] [&_code]:px-1 [&_code]:text-xs [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-heading [&_h2]:mb-2 [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-heading [&_h3]:mb-1 [&_h3]:mt-4 [&_h3]:font-heading [&_li]:my-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-[var(--wh-soft)] [&_pre]:p-3 [&_table]:my-3 [&_td]:border-b [&_td]:border-[var(--wh-line)] [&_td]:py-1 [&_td]:pr-3 [&_th]:border-b [&_th]:border-border [&_th]:py-1 [&_th]:pr-3 [&_th]:text-left [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5";

/** Где лежит файл — для подписи над документом. */
const pathOf = (id: string) =>
  id.startsWith("hub:")
    ? `uklad-hub/${id.slice(4)}`
    : id.startsWith("mac:")
      ? `~/.claude/projects/${id.slice(4)}`
      : id.slice(5);

/** md и html читаем текстом; PDF, таблицы и прочее показывает FilePreview. */
const isText = (id: string) => /\.(md|html)$/.test(id);

export function Docs({
  at,
  onGo,
  only,
}: {
  at: string;
  onGo: (to: string) => void;
  /** Показать только документы, чей id начинается так (вкладка «Память»). */
  only?: string[];
}) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [loaded, setLoaded] = useState<{ id: string; text: string } | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => void loadDocs().then(setDocs), []);
  useEffect(() => {
    if (at === "root" || !isText(at)) return;
    loadDoc(at).then(
      (d) => setLoaded({ id: at, text: d.text }),
      () => setLoaded({ id: at, text: "" }),
    );
  }, [at]);
  // Текст прошлого документа не показываем, пока грузится новый.
  const text = loaded?.id === at ? loaded.text : null;
  const doc = docs?.find((d) => d.id === at);
  const html = useMemo(() => (doc?.kind === "md" && text ? mdToHtml(text) : ""), [doc, text]);

  if (!docs) return <p className="text-sm text-muted-foreground">Собираю документы…</p>;
  const s = q.trim().toLowerCase();
  const groups = new Map<string, Doc[]>();
  const mine = docs.filter((d) => !only || only.some((o) => d.id.startsWith(o)));
  for (const d of mine.filter((d) => !s || `${d.title} ${d.id}`.toLowerCase().includes(s)))
    groups.set(d.group, [...(groups.get(d.group) ?? []), d]);

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(260px,340px)_1fr]">
      <aside className="r-window self-start border border-[var(--wh-line)] bg-[var(--wh-tile)] p-3 text-sm">
        <SearchBox value={q} onChange={setQ} placeholder="Найти документ" />
        {[...groups].map(([g, list]) => (
          <div key={g} className="mt-3">
            <p className="px-1 text-xs text-muted-foreground">{g}</p>
            <ul>
              {list.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => onGo(d.id)}
                    className={cn(
                      "w-full truncate rounded-md px-1 py-1 text-left",
                      d.id === at
                        ? "bg-[var(--wh-soft)] text-[var(--wh-blue)]"
                        : "hover:bg-[var(--wh-soft)]",
                    )}
                  >
                    {d.title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </aside>
      <article>
        {!doc && (
          <p className="text-sm text-muted-foreground">
            Выберите документ слева: {mine.length} всего.
          </p>
        )}
        {doc && (
          <>
            <p className="text-xs text-muted-foreground">
              {pathOf(doc.id)} · правка {doc.changed}
            </p>
            {doc.kind === "file" && <FilePreview id={doc.id} title={doc.title} />}
            {doc.kind !== "file" && text === null && (
              <p className="mt-4 text-sm text-muted-foreground">Открываю…</p>
            )}
            {doc.kind === "html" && text && (
              <iframe
                title={doc.title}
                sandbox=""
                srcDoc={text}
                className="mt-4 h-[75vh] w-full rounded-lg border border-[var(--wh-line)] bg-background"
              />
            )}
            {/* Текст экранирован в mdToHtml до разметки — HTML документа не исполняется. */}
            {html && (
              <div className={cn("mt-4", PROSE)} dangerouslySetInnerHTML={{ __html: html }} />
            )}
          </>
        )}
      </article>
    </div>
  );
}
