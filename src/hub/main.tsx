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
import "../index.css";
import "../site/site.css";

/**
 * Пульт Уклада — один локальный документ, из которого видно весь продукт:
 * карта, обновления, ссылки. Запуск: `npm run hub` (порт 5178). Стиль — ДС
 * Уклада и витрины (`.wh`), отдельной палитры нет.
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
  | "updates";
/** Меню слева группами, как в кабинете: карта продукта, данные, прочее. */
const GROUPS: NavGroup<Tab>[] = [
  {
    title: "Карта",
    items: [
      { value: "nodes", label: "Узлы", icon: Network },
      { value: "tree", label: "Карта", icon: FolderTree },
      { value: "board", label: "Доска", icon: Columns3 },
      { value: "launch", label: "До запуска", icon: Rocket },
      { value: "sessions", label: "Сессии", icon: History },
    ],
  },
  {
    title: "Данные",
    items: [
      { value: "tables", label: "Таблицы", icon: Database },
      { value: "texts", label: "Тексты", icon: Languages },
      { value: "docs", label: "Документы", icon: FileText },
      { value: "memory", label: "Память", icon: Brain },
    ],
  },
  { title: "Продукт", items: [{ value: "updates", label: "Обновления", icon: Sparkles }] },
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
    <div className="wh flex min-h-screen">
      <HubNav
        groups={GROUPS}
        value={tab}
        onChange={(t) => nav(t, MAP_TABS.includes(t) && !PANEL_TABS.includes(t) ? node : "root")}
        status={status}
      />
      <main className="min-w-0 flex-1 px-6 py-6">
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

function Updates({ status }: { status: HubStatus }) {
  return (
    <div className="grid gap-8 md:grid-cols-[1fr_320px]">
      <section>
        <h2 className="border-b border-border pb-2 text-base font-heading">Последние PR</h2>
        <ul className="mt-2 flex flex-col">
          {status.pulls.map((p) => (
            <li
              key={p.number}
              className="flex items-baseline gap-3 border-b border-[var(--wh-line)] py-2 text-sm"
            >
              <span className="w-14 shrink-0 tabular-nums text-muted-foreground">#{p.number}</span>
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 hover:text-[var(--wh-blue)]"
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
        <p className="text-xs text-muted-foreground">
          Ссылки — кнопкой «Ссылки» внизу меню слева, с любой вкладки.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">Данные карты: {status.dataDir}</p>
      </aside>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Hub />
  </React.StrictMode>,
);
