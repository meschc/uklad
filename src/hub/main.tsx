import React, { useCallback, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  Columns3,
  Database,
  FileText,
  History,
  Languages,
  Link2,
  Network,
  Smartphone,
  ListChecks,
  Target,
  Waypoints,
  Workflow,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { loadMap, loadStatus, type HubMap, type HubStatus } from "./data";
import { Segmented } from "@/components/ui/segmented";
import { Goals } from "./Goals";
import { Home } from "./Home";
import { isFlow } from "./flows";
import { Records } from "./Records";
import { TYPES } from "./recordTypes";
import { Processes } from "./Processes";
import { Screens } from "./Screens";
import { Tasks } from "./Tasks";
import { MapBoard } from "./MapBoard";
import { LaunchLeft } from "./LaunchLeft";
import { Tables } from "./Tables";
import { Texts } from "./Texts";
import { Docs } from "./Docs";
import { MapNodes } from "./MapNodes";
import { Sessions } from "./Sessions";
import { HubNav, type NavGroup } from "./HubNav";
import { NodeCard } from "./NodeCard";
import { Links } from "./Links";
import "../index.css";

/**
 * Пульт Уклада — один локальный документ, из которого видно весь продукт:
 * карта, обновления, ссылки. Запуск: `npm run hub` (порт 5178). Стиль — ДС
 * кабинета (Кирилл 28.12: хаб, админка и кабинет — одна семья): та же оболочка
 * (меню на сером, экран белым окном), токены `src/index.css`, примитивы `ui/`.
 */

type Tab =
  | "home"
  | "goals"
  | "tasks"
  | "launch"
  | "board"
  | "nodes"
  | "processes"
  | "screens"
  | "data"
  | "docs"
  | "memory"
  | "trash"
  | "links"
  | "tables"
  | "texts"
  | "sessions"
  | "updates";
/**
 * Меню слева: «Работа» — то, что нужно Кириллу каждый день; «Материалы» —
 * справки, к которым больше обращается Claude (Кирилл 28.12).
 */
const GROUPS: NavGroup<Tab>[] = [
  {
    title: "Работа",
    items: [
      { value: "goals", label: "Цели", icon: Target },
      { value: "tasks", label: "Задачи", icon: ListChecks },
      { value: "board", label: "Доска", icon: Columns3 },
      { value: "nodes", label: "Карта", icon: Network },
      { value: "processes", label: "Процессы", icon: Workflow },
      { value: "screens", label: "Экраны", icon: Smartphone },
      { value: "data", label: "Данные", icon: Waypoints },
    ],
  },
  {
    title: "Материалы",
    items: [
      { value: "docs", label: "Документы", icon: FileText },
      { value: "links", label: "Ссылки", icon: Link2 },
      { value: "tables", label: "Таблицы", icon: Database },
      { value: "texts", label: "Тексты", icon: Languages },
      { value: "sessions", label: "Сессии", icon: History },
    ],
  },
];
/** Вкладки внутри пункта меню: у каждой свой адрес, в меню подсвечен сам пункт. */
const INNER: Partial<Record<Tab, { value: Tab; label: string }[]>> = {
  tasks: [
    { value: "tasks", label: "Мои" },
    { value: "launch", label: "До запуска" },
  ],
  docs: [
    { value: "docs", label: "Документы" },
    { value: "memory", label: "Память" },
    { value: "trash", label: "Корзина" },
  ],
};
const menuOf = (tab: Tab): Tab =>
  (Object.keys(INNER) as Tab[]).find((m) => INNER[m]!.some((i) => i.value === tab)) ?? tab;
const TITLES: Partial<Record<Tab, string>> = { home: "Пульт", updates: "Обновления" };
const MEMORY_HOME = "hub:memory/MEMORY.md";
const MEMORY = ["hub:memory/", "mac:"];
/** Отложенное: устаревшие документы с причиной, почему убраны. */
const TRASH = "hub:trash/";
/** Вкладки, где узел открывается панелью справа поверх обзора. */
const PANEL_TABS: Tab[] = ["home", "goals", "nodes", "board", "launch"];

/** Прежние адреса вкладок: старая ссылка открывает то, что её заменило. */
const OLD: Record<string, Tab> = { tree: "nodes", goods: "processes", parts: "processes" };

function readHash(): { tab: Tab; node: string } {
  // Узел может содержать «/» (путь документа), поэтому делим только по первому.
  const raw = location.hash.slice(1);
  const cut = raw.indexOf("/");
  const tab = cut < 0 ? raw : raw.slice(0, cut);
  const node = cut < 0 ? "" : decodeURIComponent(raw.slice(cut + 1));
  return {
    tab: (OLD[tab] ?? (tab in HINTS ? tab : "home")) as Tab,
    node: node || "root",
  };
}

function Hub() {
  const [{ tab, node }, setNav] = useState(readHash);
  const [map, setMap] = useState<HubMap | null>(null);
  const [status, setStatus] = useState<HubStatus | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    loadMap().then(setMap, (e: Error) => setError(e.message));
    loadStatus().then(setStatus, () => {});
  }, []);
  useEffect(() => {
    const go = () => setNav(readHash());
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 60_000);
    return () => clearInterval(t);
  }, [refresh]);

  const nav = (t: Tab, n = node) => (location.hash = `${t}/${encodeURIComponent(n)}`);
  const open = (id: string) => nav("nodes", id);
  // На обзорах узел — панелью справа поверх, обзор остаётся на месте.
  const peek = (id: string) => nav(tab, id);
  const isPanel = PANEL_TABS.includes(tab) && node !== "root";
  const openTask = (id: string) => nav("tasks", id);
  /** Схема занимает весь экран: ни полей, ни заголовка вкладки. */
  const isWide =
    (tab === "processes" && isFlow(node)) || (tab === "data" && TYPES.some((t) => t.id === node));
  const openDoc = (id: string) => nav("docs", id);

  return (
    // Оболочка как у кабинета (`App.tsx`): меню на фоне `shell`, экран — окном.
    <div className="flex h-screen bg-shell">
      <HubNav
        groups={GROUPS}
        value={menuOf(tab)}
        onChange={(t) => nav(t, "root")}
        status={status}
        onUpdated={refresh}
      />
      <main
        className={cn(
          "relative my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-border bg-background",
          !isWide && "px-6 py-5",
        )}
      >
        {!isWide && <ScreenTitle tab={tab} onTab={(t) => nav(t, "root")} />}
        {error && <p className="text-sm text-destructive">Карта не загрузилась: {error}</p>}
        {map && tab === "home" && (
          <Home
            map={map}
            status={status}
            groups={GROUPS}
            hints={HINTS}
            onTab={(t) => nav(t as Tab, "root")}
            onTask={openTask}
            onNode={peek}
          />
        )}
        {map && tab === "goals" && <Goals map={map} onTask={openTask} onNode={peek} />}
        {map && tab === "tasks" && <Tasks map={map} at={node} onGo={openTask} />}
        {tab === "processes" && (
          <Processes
            map={map}
            onNode={open}
            at={node}
            onGo={(n) => nav("processes", n)}
            onTable={(t) => nav("tables", t)}
            onScreens={(g) => nav("screens", g)}
          />
        )}
        {tab === "screens" && <Screens at={node} onGo={(g) => nav("screens", g)} />}
        {tab === "data" && (
          <Records
            at={node}
            onGo={(n) => nav("data", n)}
            onTable={(t) => nav("tables", t)}
            onStep={(s) => nav("processes", s)}
          />
        )}
        {map && tab === "nodes" && <MapNodes map={map} selected={node} onOpen={peek} />}
        {map && tab === "sessions" && <Sessions map={map} />}
        {map && tab === "board" && <MapBoard map={map} onOpen={peek} />}
        {map && tab === "launch" && <LaunchLeft map={map} onOpen={peek} />}
        {tab === "tables" && (
          <Tables
            at={node}
            onGo={(n) => nav("tables", n)}
            map={map}
            onNode={open}
            onDoc={openDoc}
          />
        )}
        {tab === "texts" && <Texts at={node} onGo={(n) => nav("texts", n)} />}
        {tab === "docs" && <Docs at={node} onGo={openDoc} skip={[...MEMORY, TRASH]} />}
        {tab === "memory" && (
          // Копия памяти Claude по проекту — uklad-hub/memory, только чтение.
          <Docs
            at={node === "root" ? MEMORY_HOME : node}
            onGo={(n) => nav("memory", n)}
            only={MEMORY}
          />
        )}
        {tab === "trash" && <Docs at={node} onGo={(n) => nav("trash", n)} only={[TRASH]} />}
        {tab === "updates" && status && <Updates status={status} />}
        {tab === "links" && status && <Links links={status.links} />}
      </main>
      {map && isPanel && (
        <DialogShell size="xl" scroll onClose={() => nav(tab, "root")}>
          <DialogHeader>
            <h2 className="text-sm font-semibold">Узел карты</h2>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Закрыть"
              onClick={() => nav(tab, "root")}
            >
              <X />
            </Button>
          </DialogHeader>
          <div className="overflow-y-auto px-5 py-4">
            <NodeCard map={map} id={node} onOpen={peek} onDoc={openDoc} />
          </div>
        </DialogShell>
      )}
    </div>
  );
}

/** Заголовок экрана — название пункта меню и строка «что здесь», как у экранов кабинета. */
const HINTS: Record<Tab, string> = {
  home: "Где мы, что сделать и что идёт само.",
  goals: "Путь к запуску по этапам и что считается сделанным.",
  tasks: "Что сделать руками, по шагам.",
  launch: "Всё, что осталось закрыть до запуска.",
  board: "Узлы по статусам, как публичная дорожная карта.",
  nodes: "Весь продукт одной схемой: слева разработка, справа смысл.",
  processes: "Как всё устроено на самом деле: связи, права и сроки читаются из кода.",
  screens: "Экраны рабочего места по шагам, прямо из кода, в рамке ТСД.",
  data: "Пройди по связям демо-склада: сотрудник, журнал, товар, тара и дальше.",
  docs: "Документы из репозитория и закрытой папки хаба.",
  memory: "Копия памяти проекта, только чтение.",
  trash: "Устаревшее, у каждого написано, почему убрано.",
  links: "Сайт, админка и GitHub.",
  tables: "Таблицы базы из миграций: поля, связи, пример строк.",
  texts: "Строки интерфейса на русском и английском.",
  sessions: "Отсечки сессий: что сделано, что дальше, какие вопросы.",
  updates: "Последние PR и версия продукта.",
};

function ScreenTitle({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const menu = menuOf(tab);
  const label = GROUPS.flatMap((g) => g.items).find((t) => t.value === menu)?.label;
  const inner = INNER[menu];
  return (
    <header className="mb-5">
      <h1 className="text-xl font-semibold tracking-tight">{label ?? TITLES[tab]}</h1>
      <p className="mt-0.5 text-sm text-muted-foreground">{HINTS[tab]}</p>
      {inner && (
        <Segmented
          className="mt-3 w-fit"
          size="md"
          value={tab}
          options={inner}
          onChange={onTab}
          ariaLabel={label}
        />
      )}
    </header>
  );
}

function Updates({ status }: { status: HubStatus }) {
  return (
    <div className="grid gap-8 md:grid-cols-[1fr_320px]">
      <section>
        <h2 className="border-b border-border pb-2 text-base font-heading">Последние PR</h2>
        <ul className="mt-2 flex flex-col">
          {status.pulls.map((p) => (
            <li
              key={p.number}
              className="flex items-baseline gap-3 border-b border-border py-2 text-sm"
            >
              <span className="w-14 shrink-0 tabular-nums text-muted-foreground">#{p.number}</span>
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 hover:text-primary"
              >
                {p.title}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground">
                {p.merged ? "влит" : "открыт"}
              </span>
              <span className="w-32 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                {p.at}
              </span>
            </li>
          ))}
        </ul>
        {!status.pulls.length && (
          <p className="mt-2 text-sm text-muted-foreground">GitHub не ответил.</p>
        )}
      </section>
      <aside>
        <p className="text-xs text-muted-foreground">Данные карты: {status.dataDir}</p>
      </aside>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Hub />
  </React.StrictMode>,
);
