import { useEffect, useState } from "react";
import { readSheetMatrix } from "@/lib/sheets";

/**
 * Предпросмотр файла, который не текст: PDF — встроенным просмотрщиком
 * браузера, таблица — первым листом (до 200 строк), csv и txt — как есть.
 * Сам файл отдаёт `/api/raw`, ссылка «Скачать» — его же.
 */

const MAX_ROWS = 200;

export function FilePreview({ id, title }: { id: string; title: string }) {
  const src = `/api/raw?id=${encodeURIComponent(id)}`;
  const ext = id.split(".").pop()?.toLowerCase();
  return (
    <div className="mt-4">
      <a href={src} download className="text-sm text-[var(--wh-blue)] hover:underline">
        Скачать
      </a>
      {ext === "pdf" && (
        <iframe
          title={title}
          src={src}
          className="mt-3 h-[75vh] w-full rounded-lg border border-[var(--wh-line)]"
        />
      )}
      {ext === "xlsx" && <Sheet src={src} />}
      {(ext === "csv" || ext === "txt") && <Plain src={src} />}
    </div>
  );
}

function Sheet({ src }: { src: string }) {
  const [rows, setRows] = useState<{ src: string; m: string[][] | null } | null>(null);
  useEffect(() => {
    let live = true;
    void fetch(src)
      .then((r) => r.arrayBuffer())
      .then(readSheetMatrix)
      .then(
        (m) => live && setRows({ src, m }),
        () => live && setRows({ src, m: null }),
      );
    return () => {
      live = false;
    };
  }, [src]);
  if (rows?.src !== src) return <p className="mt-3 text-sm text-muted-foreground">Открываю…</p>;
  if (!rows.m?.length)
    return <p className="mt-3 text-sm text-muted-foreground">Таблица пустая или не читается.</p>;
  const [head, ...body] = rows.m;
  return (
    <div className="r-window mt-3 max-h-[75vh] overflow-auto border border-[var(--wh-line)] bg-[var(--wh-tile)]">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-[var(--wh-tile)] text-left text-muted-foreground">
          <tr className="border-b border-border">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.slice(0, MAX_ROWS).map((r, i) => (
            <tr key={i} className="border-b border-[var(--wh-line)] align-top">
              {head.map((_, j) => (
                <td key={j} className="px-3 py-1.5">
                  {r[j] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > MAX_ROWS && (
        <p className="p-3 text-xs text-muted-foreground">
          Показаны {MAX_ROWS} строк из {body.length}. Весь файл — «Скачать».
        </p>
      )}
    </div>
  );
}

function Plain({ src }: { src: string }) {
  const [text, setText] = useState<{ src: string; t: string } | null>(null);
  useEffect(() => {
    let live = true;
    void fetch(src)
      .then((r) => r.text())
      .then((t) => live && setText({ src, t }));
    return () => {
      live = false;
    };
  }, [src]);
  return (
    <pre className="mt-3 max-h-[75vh] overflow-auto rounded-lg bg-[var(--wh-soft)] p-3 text-xs">
      {text?.src === src ? text.t : "Открываю…"}
    </pre>
  );
}
