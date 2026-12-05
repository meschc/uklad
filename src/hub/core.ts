import type { Table } from "./data";

/**
 * Ядро продукта в базе: несколько главных таблиц, от которых «пляшет» всё
 * остальное. Остальные таблицы — их внутренние моменты: движения товара,
 * остатки, бейджи, роли и т. д.
 *
 * Связь берём из `references` в миграции, а если её нет — по имени поля
 * (`product_ref` → товары). Работа склада хранит ссылки строкой (`*_ref`),
 * без внешнего ключа — такие связи помечаем «по имени»: база их не сторожит.
 * `org_id` есть почти везде (разделение компаний) и связью ядра не считаем.
 */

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
  desk_sessions: "Смены рабочих мест",
  desk_staff_roles: "Роли на рабочих местах",
  desk_switch_requests: "Запросы на смену за столом",
  badges: "Бейджи входа",
  audit_events: "Журнал действий",
  connector_accounts: "Подключения площадок",
  conversations: "Чаты",
  conversation_members: "Участники чатов",
  messages: "Сообщения",
  accounts: "Учётные записи",
  sessions: "Сессии входа",
  consents: "Согласия",
  invitations: "Приглашения",
  receiving_answers: "Ответы по приёмке",
};

export const tableTitle = (t: Table): string => TABLE_TITLE[t.name] ?? t.name;

/** Поле без `references`, но по имени ясно, куда ведёт. */
const BY_NAME: Record<string, string> = {
  product_id: "uklad.products",
  product_ref: "uklad.products",
  staff_ref: "uklad.staff",
  prev_staff_ref: "uklad.staff",
  taken_staff_ref: "uklad.staff",
  member_id: "uklad.members",
  author_member_id: "uklad.members",
  warehouse_id: "uklad.warehouses",
  warehouse_ref: "uklad.warehouses",
  partner_ref: "uklad.partners",
  role_id: "uklad.roles",
  stock_id: "uklad.stock",
  contract_id: "uklad.contracts",
  badge_id: "auth.badges",
  desk_id: "auth.desk_sessions",
};

const SKIP = new Set(["org_id"]);

export type Ref = { target: string; isDeclared: boolean };

export function refOf(col: { name: string; ref?: string }): Ref | null {
  if (SKIP.has(col.name)) return null;
  if (col.ref) return { target: col.ref, isDeclared: true };
  const byName = BY_NAME[col.name];
  return byName ? { target: byName, isDeclared: false } : null;
}

export type Core = {
  id: string;
  title: string;
  about: string;
  /** Главная таблица, затем таблицы, которые описывают ту же сущность. */
  tables: string[];
};

export const CORE: Core[] = [
  {
    id: "product",
    title: "Товар",
    about: "Что лежит на складе: остатки, движения, резервы, приёмка.",
    tables: ["uklad.products"],
  },
  {
    id: "people",
    title: "Люди",
    about: "Персонал склада и пользователи кабинета: вход, роли, бейджи, смены.",
    tables: ["uklad.staff", "uklad.members", "auth.accounts"],
  },
  {
    id: "warehouse",
    title: "Склад",
    about: "Площадка, на которой всё происходит.",
    tables: ["uklad.warehouses"],
  },
  {
    id: "partner",
    title: "Продавец",
    about: "Чей товар: договоры, дни хранения, ответы по приёмке.",
    tables: ["uklad.partners"],
  },
];

export type Dependent = { table: Table; via: string[]; isDeclared: boolean };

/** Таблицы, у которых есть поле со ссылкой на одну из таблиц ядра. */
export function dependents(core: Core, all: Table[]): Dependent[] {
  const own = new Set(core.tables);
  return all.flatMap((t) => {
    if (own.has(t.id)) return [];
    const hits = t.columns.flatMap((c) => {
      const r = refOf(c);
      return r && own.has(r.target) ? [{ name: c.name, isDeclared: r.isDeclared }] : [];
    });
    if (!hits.length) return [];
    return [{ table: t, via: hits.map((h) => h.name), isDeclared: hits.some((h) => h.isDeclared) }];
  });
}

/**
 * Перекрёстные ссылки: к каким ядрам относится таблица. Своя таблица ядра —
 * к своему ядру; зависимая — ко всем ядрам, на которые у неё есть ссылка
 * (движение товара — и к товару, и к людям, и к складу).
 */
export function coresOf(table: Table): Core[] {
  const targets = new Set(table.columns.flatMap((c) => refOf(c)?.target ?? []));
  return CORE.filter(
    (core) => core.tables.includes(table.id) || core.tables.some((id) => targets.has(id)),
  );
}
