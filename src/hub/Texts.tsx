import { useEffect, useMemo, useState } from "react";
import { loadTexts, type TextRow } from "./data";
import { Crumbs, FolderTile, SearchBox, TILES } from "./ui";

/**
 * Тексты сайта и кабинета — папками: лист → раздел → подраздел → строки.
 * Источник — тот же сборщик, что у таблицы текстов (`scripts/texts`), так что
 * новая строка в словаре появляется сама. Править — в редакторе текстов
 * (`npm run texts:edit`, localhost:5177): он пишет в код и отправляет PR.
 */

const SEP = "›";
const EDITOR = "http://localhost:5177";

/** Путь строки: лист и части раздела («Общее · Навигация / верх» → три папки). */
const partsOf = (r: TextRow) => [r.sheet, ...r.section.split(/ · | \/ /).map((s) => s.trim())];

export function Texts({ at, onGo }: { at: string; onGo: (to: string) => void }) {
  const [rows, setRows] = useState<TextRow[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => void loadTexts().then(setRows), []);

  const { here, folders, leaves } = useMemo(() => {
    const here = at === "root" ? [] : at.split(SEP);
    const folders = new Map<string, number>();
    const leaves: TextRow[] = [];
    for (const r of rows ?? []) {
      const p = partsOf(r);
      if (!here.every((h, i) => p[i] === h)) continue;
      if (p.length > here.length)
        folders.set(p[here.length], (folders.get(p[here.length]) ?? 0) + 1);
      else leaves.push(r);
    }
    return { here, folders, leaves };
  }, [rows, at]);

  if (!rows) return <p className="text-sm text-muted-foreground">Собираю тексты…</p>;
  const s = q.trim().toLowerCase();
  const found = s
    ? rows.filter((r) => `${r.ru} ${r.en} ${r.id}`.toLowerCase().includes(s)).slice(0, 200)
    : [];
  const path = [
    { label: "Тексты", to: "root" },
    ...here.map((h, i) => ({ label: h, to: here.slice(0, i + 1).join(SEP) })),
  ];

  return (
    <section>
      <div className="flex flex-wrap items-center gap-3">
        <Crumbs path={path} onGo={onGo} />
        <span className="ml-auto text-xs text-muted-foreground">{rows.length} строк</span>
        <SearchBox value={q} onChange={setQ} placeholder="Текст по-русски или по-английски" />
        <a
          href={EDITOR}
          target="_blank"
          rel="noreferrer"
          title="Сначала npm run texts:edit"
          className="inline-flex h-9 items-center rounded-full bg-[var(--wh-soft)] px-4 text-sm font-medium hover:text-[var(--wh-blue)]"
        >
          Править тексты
        </a>
      </div>
      {s ? (
        <Rows list={found} showPath />
      ) : (
        <>
          {!!folders.size && (
            <ul className={TILES}>
              {[...folders].map(([name, count]) => (
                <li key={name}>
                  <FolderTile
                    title={name}
                    count={count}
                    onOpen={() => onGo([...here, name].join(SEP))}
                  />
                </li>
              ))}
            </ul>
          )}
          {!!leaves.length && <Rows list={leaves} />}
        </>
      )}
    </section>
  );
}

function Rows({ list, showPath }: { list: TextRow[]; showPath?: boolean }) {
  return (
    <table className="mt-4 w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground">
        <tr className="border-b border-border">
          <th className="w-[42%] py-2 pr-4 font-normal">По-русски</th>
          <th className="w-[38%] py-2 pr-4 font-normal">По-английски</th>
          <th className="py-2 font-normal">Где</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => (
          <tr key={`${r.where}:${r.id}`} className="border-b border-[var(--wh-line)] align-top">
            <td className="py-1.5 pr-4">{r.ru}</td>
            <td className="py-1.5 pr-4 text-muted-foreground">{r.en || "—"}</td>
            <td className="py-1.5 font-mono text-[11px] text-muted-foreground">
              {showPath && <div className="font-sans">{partsOf(r).join(" › ")}</div>}
              {r.id}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
