import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  Brain,
  Columns3,
  Database,
  FileText,
  FolderTree,
  History,
  Languages,
  Link2,
  Network,
  Rocket,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { loadMap, loadStatus, type HubMap, type HubStatus } from "./data";
import { MapBoard } from "./MapBoard";
import { LaunchLeft, MapTree } from "./MapTree";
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
  | "nodes"
  | "tree"
  | "board"
  | "launch"
  | "sessions"
  | "tables"
  | "texts"
  | "docs"
  | "memory"
  | "updates"
  | "links";
/** Меню слева группами, как в кабинете: работа и материалы. */
const GROUPS: NavGroup<Tab>[] = [
  // Две группы (28.12, совет проекта «Я»): чем работаешь каждый день и к чему
  // обращаешься за справкой. «Память» — последней, к ней ходят реже всего.
  {
    title: "Работа",
    items: [
      { value: "nodes", label: "Узлы", icon: Network },
      { value: "tree", label: "Карта", icon: FolderTree },
      { value: "board", label: "Доска", icon: Columns3 },
      { value: "launch", label: "До запуска", icon: Rocket },
      { value: "sessions", label: "Сессии", icon: History },
      { value: "updates", label: "Обновления", icon: Sparkles },
    ],
  },
  {
    title: "Материалы",
    items: [
      { value: "tables", label: "Таблицы", icon: Database },
      { value: "texts", label: "Тексты", icon: Languages },
      { value: "docs", label: "Документы", icon: FileText },
      { value: "links", label: "Ссылки", icon: Link2 },
      { value: "memory", label: "Память", icon: Brain },
    ],
  },
];
const TABS = GROUPS.flatMap((g) => g.items);
/** Вкладки, которые показывают узел карты: при переходе между ними узел сохраняется. */
const MEMORY_HOME = "hub:memory/MEMORY.md";
const MAP_TABS: Tab[] = ["nodes", "tree", "board", "launch"];
/** Вкладки-обзоры: узел открывается панелью справа, а не уводит на «Карту». */
const PANEL_TABS: Tab[] = ["nodes", "board", "launch"];

function readHash(): { tab: Tab; node: string } {
  // Узел может содержать «/» (путь документа), поэтому делим только по первому.
  const raw = location.hash.slice(1);
  const cut = raw.indexOf("/");
  const tab = cut < 0 ? raw : raw.slice(0, cut);
  const node = cut < 0 ? "" : decodeURIComponent(raw.slice(cut + 1));
  return { tab: (TABS.some((t) => t.value === tab) ? tab : "nodes") as Tab, node: node || "root" };
}

function Hub() {
  const [{ tab, node }, setNav] = useState(readHash);
  const [map, setMap] = useState<HubMap | null>(null);
  const [status, setStatus] = useState<HubStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const go = () => setNav(readHash());
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  useEffect(() => {
    const tick = () => {
      loadMap().then(setMap, (e: Error) => setError(e.message));
      loadStatus().then(setStatus, () => {});
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  const nav = (t: Tab, n = node) => (location.hash = `${t}/${encodeURIComponent(n)}`);
  const open = (id: string) => nav("tree", id);
  // На обзорах узел — панелью справа поверх, обзор остаётся на месте.
  const peek = (id: string) => nav(tab, id);
  const isPanel = PANEL_TABS.includes(tab) && node !== "root";
  const openDoc = (id: string) => nav("docs", id);

  return (
    // Оболочка как у кабинета (`App.tsx`): меню на фоне `shell`, экран — окном.
    <div className="flex h-screen bg-shell">
      <HubNav
        groups={GROUPS}
        value={tab}
        onChange={(t) => nav(t, MAP_TABS.includes(t) && !PANEL_TABS.includes(t) ? node : "root")}
        status={status}
      />
      <main className="my-2 mr-2 min-w-0 flex-1 overflow-y-auto rounded-2xl border border-border bg-background px-6 py-5">
        <ScreenTitle tab={tab} />
        {error && <p className="text-sm text-destructive">Карта не загрузилась: {error}</p>}
        {map && tab === "nodes" && <MapNodes map={map} onOpen={peek} />}
        {map && tab === "sessions" && <Sessions map={map} />}
        {map && tab === "tree" && (
          <MapTree map={map} selected={node} onOpen={open} onDoc={openDoc} />
        )}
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
        {tab === "docs" && <Docs at={node} onGo={openDoc} />}
        {tab === "memory" && (
          // Копия памяти Claude по проекту — uklad-hub/memory, только чтение.
          <Docs
            at={node === "root" ? MEMORY_HOME : node}
            onGo={(n) => nav("memory", n)}
            only={["hub:memory/", "mac:"]}
          />
        )}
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
  nodes: "Вся карта продукта одним деревом: слева разработка, справа смысл.",
  tree: "Узел карты с его ветками, документами и связями.",
  board: "Узлы по статусам, как публичная дорожная карта.",
  launch: "Что осталось сделать до запуска.",
  sessions: "Отсечки сессий: что сделано, что дальше, какие вопросы.",
  tables: "Таблицы базы из миграций: поля, связи, пример строк.",
  texts: "Строки интерфейса на русском и английском.",
  docs: "Документы из репозитория и закрытой папки хаба.",
  memory: "Копия памяти проекта, только чтение.",
  updates: "Последние PR и версия продукта.",
  links: "Сайт, админка, дизайн-система и GitHub — открываются в новой вкладке.",
};

function ScreenTitle({ tab }: { tab: Tab }) {
  const label = TABS.find((t) => t.value === tab)?.label ?? "";
  return (
    <header className="mb-5">
      <h1 className="text-xl font-semibold tracking-tight">{label}</h1>
      <p className="mt-0.5 text-sm text-muted-foreground">{HINTS[tab]}</p>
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
