import { useEffect, useState } from "react";
import { loadSchema, type Table } from "./data";
import { demoRows, hasDemo } from "./demoRows";
import { Crumbs, FolderTile, SearchBox, TILES } from "./ui";

/**
 * Таблицы базы — папками: база → схема → таблица → поля. Собирается из
 * миграций `server/db/migrations` на каждый заход, новая таблица появится сама.
 * По ссылке поля (references) проваливаемся в связанную таблицу.
 */

const SCHEMA_TITLE: Record<string, string> = {
  uklad: "Склад и кабинет",
  auth: "Вход, сессии, бейджи",
  meta: "Служебное",
  public: "Общее",
};

/** Человеческие названия главных сущностей; остальные — по имени таблицы. */
const TABLE_TITLE: Record<string, string> = {
  products: "Товары",
  stock: "Остатки",
  stock_moves: "Движения товара",
  stock_log: "Журнал остатков",
  staff: "Персонал",
  members: "Пользователи компании",
  roles: "Роли",
  permissions: "Права ролей",
  orgs: "Компании",
  warehouses: "Склады",
  partners: "Продавцы (партнёры)",
  contracts: "Договоры",
  reservations: "Резервы",
  storage_days: "Дни хранения",
  desk_ops: "Операции рабочих мест",
  desk_badges: "Бейджи сотрудников",
  audit_events: "Журнал действий",
  connector_accounts: "Подключения площадок",
  conversations: "Чаты",
  messages: "Сообщения",
  accounts: "Учётные записи",
  sessions: "Сессии входа",
  consents: "Согласия",
};

const title = (t: Table) => TABLE_TITLE[t.name] ?? t.name;

export function Tables({ at, onGo }: { at: string; onGo: (to: string) => void }) {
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
        <TableView table={table} all={tables} onGo={onGo} />
      ) : schema ? (
        <TableTiles list={tables.filter((t) => t.schema === schema)} onGo={onGo} />
      ) : (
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
}: {
  table: Table;
  all: Table[];
  onGo: (to: string) => void;
}) {
  const incoming = all.filter((t) => t.columns.some((c) => c.ref === table.id));
  const byId = new Map(all.map((t) => [t.id, t]));
  return (
    <div className="mt-4">
      <h2 className="text-2xl font-heading tracking-tight">{title(table)}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {table.id} · заведена в {table.from}
      </p>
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
            const target = c.ref ? byId.get(c.ref) : undefined;
            return (
              <tr key={c.name} className="border-b border-[var(--wh-line)]">
                <td className="py-1.5 pr-4 font-mono text-xs">{c.name}</td>
                <td className="py-1.5 pr-4 text-muted-foreground">{c.type}</td>
                <td className="py-1.5 pr-4">
                  {c.ref && (
                    <button
                      type="button"
                      onClick={() => onGo(c.ref!)}
                      className="text-[var(--wh-blue)] hover:underline"
                    >
                      {target ? title(target) : c.ref}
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
    </div>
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
