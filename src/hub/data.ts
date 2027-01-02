/**
 * Данные пульта: карта продукта (узлы, связи, этапы, версия). Лежат не в этом
 * публичном репозитории, а в закрытой папке рядом (`UKLAD_HUB_DATA`, по
 * умолчанию `../uklad-hub`): там внутренние планы. Пульт берёт их у своего
 * локального сервера (`vite.hub.config.ts`), в сборку сайта они не попадают.
 */

export type NodeStatus = "now" | "blocked" | "check" | "question" | "next" | "later" | "done";

export type MapNode = {
  id: string;
  title: string;
  parent?: string;
  status?: NodeStatus;
  note?: string;
  order?: number;
  launch?: "before" | "after";
  updated?: string;
  url?: string;
  files?: string[];
  refs?: string;
  /** Сессия, которая последней правила узел (`session_…`). */
  session?: string;
  /** Половина карты: слева разработка, справа смысл (рынок, продукт). */
  side?: "dev" | "sense";
};

type MapLink = { id: string; from: string; to: string; kind?: string; note?: string };

type Stage = {
  id: string;
  title: string;
  status?: string;
  when?: string;
  criteria?: string;
  order?: number;
};

/**
 * Отсечка сессии (`map/checkpoints/<id>.json`): что сделано и что дальше.
 * `id` — имя файла, по нему отсечку находят; `sessionId` и `url` — ссылка на
 * сам тред, если сессия её записала.
 */
export type Checkpoint = {
  id: string;
  date?: string;
  session?: string;
  sessionId?: string;
  url?: string;
  summary?: string;
  done?: string[];
  next?: string[];
  questions?: string[];
};

/** Шаг задачи: что сделать, где открыть и что скопировать — чтобы хватило без вопросов. */
type TaskStep = {
  id: string;
  title: string;
  d?: string;
  /** Ссылка наружу или документ хаба (`hub:…`), подпись кнопки — `open`. */
  href?: string;
  doc?: string;
  open?: string;
  /** Готовый текст: копируется нажатием. */
  copy?: string;
};

/** Задача, которую руками делает Кирилл: `map/tasks/<id>.json`, пишет её Claude. */
export type Task = {
  id: string;
  title: string;
  note?: string;
  order?: number;
  /** Этап (`map/stages`) и узел карты, к которым она относится. */
  stage?: string;
  node?: string;
  due?: string;
  /** Раньше этого дня не выйдет: до него задача стоит в «Потом». */
  from?: string;
  /** Отложена: когда вернуться, словами. */
  later?: string;
  steps: TaskStep[];
};

/** Отметки, `map/marks/<задача>.json`: шаг или `_closed` → день. Пишет хаб, не Claude. */
type Marks = { id: string } & Record<string, string>;

export type HubMap = {
  tasks: Task[];
  marks: Marks[];
  nodes: MapNode[];
  links: MapLink[];
  stages: Stage[];
  checkpoints: Checkpoint[];
  meta: { version?: string; launchVersion?: string; updated?: string };
};

export type HubStatus = {
  version: string;
  commit: { sha: string; subject: string; date: string } | null;
  pulls: { number: number; title: string; merged: boolean; url: string; at: string }[];
  links: { title: string; url: string; hint?: string }[];
  dataDir: string;
  /** Когда последний раз менялись файлы карты, до минуты. */
  changed: string;
  /** Папки, которые при запуске не подтянули main. */
  stale: string[];
  /** Время последней удачной сверки данных с GitHub; пусто — ещё не удавалось. */
  fresh: string;
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

export const loadMap = () => getJson<HubMap>("/api/map");
export const loadStatus = () => getJson<HubStatus>("/api/status");
export type { Doc, Table, TextRow } from "./api";
export const loadSchema = () => getJson<import("./api").Table[]>("/api/schema");
export const loadTexts = () => getJson<import("./api").TextRow[]>("/api/texts");
export const loadFacts = () => getJson<import("./codeFacts").CodeFacts>("/api/processes");
export type DemoData = {
  sets: import("./recordGraph").RecordSet;
  /** Что хранится у каждого вида записей: поле и пояснение из кода. */
  fields: Record<string, import("./codeFacts").FieldNote[]>;
};
export const loadDemo = () => getJson<DemoData>("/api/demo");
export const grepDocs = (q: string) =>
  getJson<import("./api").Doc[]>(`/api/grep?q=${encodeURIComponent(q)}`);
/** Ссылка на тред по id сессии (`session_…`) или уже готовая ссылка. */
export const sessionUrl = (s: string) =>
  s.startsWith("http") ? s : /^session_\w+$/.test(s) ? `https://claude.ai/code/${s}` : "";
export const loadDocs = () => getJson<import("./api").Doc[]>("/api/docs");
export const loadDoc = (id: string) =>
  getJson<{ text: string }>(`/api/doc?id=${encodeURIComponent(id)}`);
export const markStep = (task: string, step: string, on: boolean) =>
  fetch("/api/mark", { method: "POST", body: JSON.stringify({ task, step, on }) });
export const updateHub = async () => {
  try {
    const res = await fetch("/api/update", { method: "POST" });
    return (await res.json()) as { ok: boolean; text: string };
  } catch {
    // Пришёл новый конфиг: сервер хаба перезапускается и обрывает ответ.
    return { ok: true, text: "Хаб обновился и перезапускается" };
  }
};
/** Локальные адреса, которые хаб сначала поднимает сам (`src/hub/open.ts`). */
export const openable = (url: string) => url.replace(/^http:\/\/localhost:8081\/?$/, "/open/admin");
export const openTerminal = () => fetch("/api/terminal", { method: "POST" });

/** Колонки — те же, что на /roadmap сайта: статус узла → колонка доски. */
export type Column = "idea" | "planned" | "progress" | "done";

export const COLUMN_OF: Record<NodeStatus, Column> = {
  later: "idea",
  next: "planned",
  now: "progress",
  check: "progress",
  blocked: "progress",
  question: "progress",
  done: "done",
};

export const STATUS_WORD: Record<NodeStatus, string> = {
  now: "делаем",
  check: "проверить",
  blocked: "блокер",
  question: "вопрос",
  next: "следующее",
  later: "потом",
  done: "готово",
};

/** Ветка верхнего уровня (ребёнок `root`) — она же «тема» карточки. */
export function branchOf(node: MapNode, byId: Map<string, MapNode>): MapNode | undefined {
  let cur: MapNode | undefined = node;
  for (let i = 0; cur && i < 20; i++) {
    const up: MapNode | undefined = cur.parent ? byId.get(cur.parent) : undefined;
    if (!up || up.id === "root") return cur;
    cur = up;
  }
  return cur;
}

/** Что осталось закрыть до запуска: по тегу узла, из любой ветки карты. */
export const leftBefore = (map: HubMap) =>
  map.nodes.filter((n) => n.launch === "before" && n.status && n.status !== "done");

export const byOrder = (a: MapNode, b: MapNode) =>
  (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, "ru");
