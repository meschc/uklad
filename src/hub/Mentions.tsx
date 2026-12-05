import { useEffect, useState } from "react";
import { grepDocs, type Doc, type HubMap, type Table } from "./data";

/**
 * Перекрёстные ссылки таблицы наружу: узлы карты и документы, где она
 * упомянута по имени (`products` или `uklad.products`). Клик открывает узел
 * на карте или документ во вкладке «Документы».
 */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function Mentions({
  table,
  map,
  onNode,
  onDoc,
}: {
  table: Table;
  map: HubMap | null;
  onNode: (id: string) => void;
  onDoc: (id: string) => void;
}) {
  const [docs, setDocs] = useState<{ id: string; list: Doc[] } | null>(null);
  useEffect(() => {
    let live = true;
    void grepDocs(table.id).then((list) => live && setDocs({ id: table.id, list }));
    return () => {
      live = false;
    };
  }, [table.id]);

  const word = new RegExp(`\\b(${esc(table.id)}|${esc(table.name)})\\b`);
  const nodes = (map?.nodes ?? []).filter((n) =>
    word.test(`${n.title} ${n.note ?? ""} ${[n.files ?? []].flat().join(" ")}`),
  );
  const found = docs?.id === table.id ? docs.list : null;

  return (
    <div className="mt-6 grid max-w-4xl gap-6 sm:grid-cols-2">
      <section>
        <h3 className="text-sm font-heading">Узлы карты · {nodes.length}</h3>
        <List
          items={nodes.map((n) => ({ key: n.id, label: n.title, hint: n.status }))}
          empty="Не упоминается"
          onClick={onNode}
        />
      </section>
      <section>
        <h3 className="text-sm font-heading">Документы · {found ? found.length : "…"}</h3>
        <List
          items={(found ?? []).map((d) => ({ key: d.id, label: d.title, hint: d.group }))}
          empty={found ? "Не упоминается" : "Ищу…"}
          onClick={onDoc}
        />
      </section>
    </div>
  );
}

function List({
  items,
  empty,
  onClick,
}: {
  items: { key: string; label: string; hint?: string }[];
  empty: string;
  onClick: (key: string) => void;
}) {
  if (!items.length) return <p className="mt-2 text-xs text-muted-foreground">{empty}</p>;
  return (
    <ul className="mt-2 flex flex-col text-sm">
      {items.map((i) => (
        <li key={i.key}>
          <button
            type="button"
            onClick={() => onClick(i.key)}
            className="flex w-full items-baseline gap-2 rounded-md px-1 py-1 text-left hover:bg-[var(--wh-soft)]"
          >
            <span className="min-w-0 flex-1 truncate">{i.label}</span>
            {i.hint && <span className="shrink-0 text-[11px] text-muted-foreground">{i.hint}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
