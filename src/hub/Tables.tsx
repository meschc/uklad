import { useEffect, useState } from "react";
import { loadSchema, type HubMap, type Table } from "./data";
import { Mentions } from "./Mentions";
import { coresOf, refOf, tableTitle } from "./core";
import { demoRows, hasDemo } from "./demoRows";
import { TablesCore } from "./TablesCore";
import { Crumbs, FolderTile, SearchBox, TILES } from "./ui";

/**
 * Таблицы базы. Вход — от ядра продукта (товар, люди, склад, продавец) и
 * того, что на них ссылается; ниже — папки по схемам: схема → таблица → поля.
 * Собирается из миграций `server/db/migrations` на каждый заход, новая
 * таблица появится сама. По ссылке поля проваливаемся в связанную таблицу.
 */

const SCHEMA_TITLE: Record<string, string> = {
  uklad: "Склад и кабинет",
  auth: "Вход, сессии, бейджи",
  meta: "Служебное",
  public: "Общее",
};

const title = tableTitle;

type Props = {
  at: string;
  onGo: (to: string) => void;
  map: HubMap | null;
  onNode: (id: string) => void;
  onDoc: (id: string) => void;
};

export function Tables({ at, onGo, map, onNode, onDoc }: Props) {
  const [tables, setTables] = useState<Table[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => void loadSchema().then(setTables), [at]);
  if (!tables) return <p className="text-sm text-muted-foreground">Читаю миграции…</p>;

  const table = tables.find((t) => t.id === at);
  const schema = table?.schema ?? (tables.some((t) => t.schema === at) ? at : "");
  const path = [{ label: "База", to: "root" }];
  if (schema) path.push({ label: SCHEMA_TITLE[schema] ?? schema, to: schema });
  if (table) path.push({ label: title(table), to: table.id });

  const s = q.trim().toLowerCase();
  const found = s
    ? tables.filter((t) =>
        `${t.id} ${title(t)} ${t.columns.map((c) => c.name).join(" ")}`.toLowerCase().includes(s),
      )
    : [];

  return (
    <section>
      <div className="flex flex-wrap items-center gap-3">
        <Crumbs path={path} onGo={onGo} />
        <span className="ml-auto" />
        <SearchBox value={q} onChange={setQ} placeholder="Таблица или поле" />
      </div>
      {s ? (
        <TableTiles list={found} onGo={onGo} />
      ) : table ? (
        <TableView table={table} all={tables} onGo={onGo} map={map} onNode={onNode} onDoc={onDoc} />
      ) : schema ? (
        <TableTiles list={tables.filter((t) => t.schema === schema)} onGo={onGo} />
      ) : (
        <>
          <h2 className="mt-4 text-base font-heading">Ядро — от главных таблиц</h2>
          <TablesCore all={tables} onGo={onGo} />
          <h2 className="mt-8 text-base font-heading">Все таблицы по схемам</h2>
          <ul className={TILES}>
            {[...new Set(tables.map((t) => t.schema))].map((sc) => (
              <li key={sc}>
                <FolderTile
                  title={SCHEMA_TITLE[sc] ?? sc}
                  hint={sc}
                  count={tables.filter((t) => t.schema === sc).length}
                  onOpen={() => onGo(sc)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function TableTiles({ list, onGo }: { list: Table[]; onGo: (to: string) => void }) {
  return (
    <ul className={TILES}>
      {list.map((t) => (
        <li key={t.id}>
          <FolderTile
            title={title(t)}
            hint={hasDemo(t.id) ? `${t.id} · есть пример из демо` : t.id}
            count={t.columns.length}
            onOpen={() => onGo(t.id)}
          />
        </li>
      ))}
    </ul>
  );
}

function TableView({
  table,
  all,
  onGo,
  ...xref
}: {
  table: Table;
  all: Table[];
} & Omit<Props, "at">) {
  const incoming = all.filter(
    (t) => t.id !== table.id && t.columns.some((c) => refOf(c)?.target === table.id),
  );
  const byId = new Map(all.map((t) => [t.id, t]));
  return (
    <div className="mt-4">
      <h2 className="text-2xl font-heading tracking-tight">{title(table)}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {table.id} · заведена в {table.from}
      </p>
      <CoreChips table={table} onGo={onGo} />
      {table.note && <p className="mt-3 max-w-3xl whitespace-pre-line text-sm">{table.note}</p>}
      <DemoTable table={table} />
      <h3 className="mt-6 text-sm font-heading">Поля</h3>
      <table className="mt-2 w-full max-w-4xl text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th className="py-2 pr-4 font-normal">Поле</th>
            <th className="py-2 pr-4 font-normal">Тип</th>
            <th className="py-2 pr-4 font-normal">Ссылается на</th>
            <th className="py-2 font-normal">Миграция</th>
          </tr>
        </thead>
        <tbody>
          {table.columns.map((c) => {
            const ref = refOf(c);
            const target = ref ? byId.get(ref.target) : undefined;
            return (
              <tr key={c.name} className="border-b border-[var(--wh-line)]">
                <td className="py-1.5 pr-4 font-mono text-xs">{c.name}</td>
                <td className="py-1.5 pr-4 text-muted-foreground">{c.type}</td>
                <td className="py-1.5 pr-4">
                  {ref && (
                    <button
                      type="button"
                      onClick={() => onGo(ref.target)}
                      className="text-[var(--wh-blue)] hover:underline"
                    >
                      {target ? title(target) : ref.target}
                      {!ref.isDeclared && (
                        <span className="ml-1 text-xs text-muted-foreground">· по имени</span>
                      )}
                    </button>
                  )}
                </td>
                <td className="py-1.5 text-xs text-muted-foreground">{c.from}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!!incoming.length && (
        <>
          <h3 className="mt-6 text-sm font-heading">На неё ссылаются</h3>
          <TableTiles list={incoming} onGo={onGo} />
        </>
      )}
      <Mentions table={table} {...xref} />
    </div>
  );
}

/** Перекрёстные ссылки: к каким ядрам продукта относится таблица. */
function CoreChips({ table, onGo }: { table: Table; onGo: (to: string) => void }) {
  const cores = coresOf(table);
  if (!cores.length) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-xs text-muted-foreground">Ядро:</span>
      {cores.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onGo(c.tables[0])}
          className="inline-flex h-8 items-center rounded-full border border-[var(--wh-blue)] px-3 font-medium text-[var(--wh-blue)]"
        >
          {c.title}
        </button>
      ))}
    </p>
  );
}

/** Строки из посева демо — как таблица выглядела бы с данными. */
function DemoTable({ table }: { table: Table }) {
  const demo = demoRows(table);
  if (!demo?.columns.length) return null;
  return (
    <section className="mt-6">
      <h3 className="text-sm font-heading">
        Пример из демо{" "}
        <span className="font-normal text-muted-foreground">
          · {Math.min(demo.rows.length, demo.total)} из {demo.total}, данные посева, не склада
        </span>
      </h3>
      <div className="r-window mt-2 overflow-x-auto border border-[var(--wh-line)] bg-[var(--wh-tile)]">
        <table className="w-full text-xs">
          <thead className="bg-[var(--wh-soft)] text-left text-muted-foreground">
            <tr>
              {demo.columns.map((c) => (
                <th key={c} className="whitespace-nowrap px-3 py-2 font-mono font-normal">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {demo.rows.map((r, i) => (
              <tr key={i} className="border-t border-[var(--wh-line)]">
                {r.map((v, j) => (
                  <td
                    key={demo.columns[j]}
                    className="max-w-[240px] truncate whitespace-nowrap px-3 py-1.5 tabular-nums"
                    title={v}
                  >
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
