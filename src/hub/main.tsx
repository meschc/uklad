import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { Download, Terminal } from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import { loadMap, loadStatus, openTerminal, type HubMap, type HubStatus } from "./data";
import { MapBoard } from "./MapBoard";
import { LaunchLeft, MapTree } from "./MapTree";
import { Tables } from "./Tables";
import { Texts } from "./Texts";
import { Docs } from "./Docs";
import "../index.css";
import "../site/site.css";

/**
 * Пульт Уклада — один локальный документ, из которого видно весь продукт:
 * карта, обновления, ссылки. Запуск: `npm run hub` (порт 5178). Стиль — ДС
 * Уклада и витрины (`.wh`), отдельной палитры нет.
 */

type Tab = "tree" | "board" | "launch" | "tables" | "texts" | "docs" | "updates";
const TABS: { value: Tab; label: string }[] = [
  { value: "tree", label: "Карта" },
  { value: "board", label: "Доска" },
  { value: "launch", label: "До запуска" },
  { value: "tables", label: "Таблицы" },
  { value: "texts", label: "Тексты" },
  { value: "docs", label: "Документы" },
  { value: "updates", label: "Обновления" },
];

function readHash(): { tab: Tab; node: string } {
  // Узел может содержать «/» (путь документа), поэтому делим только по первому.
  const raw = location.hash.slice(1);
  const cut = raw.indexOf("/");
  const tab = cut < 0 ? raw : raw.slice(0, cut);
  const node = cut < 0 ? "" : decodeURIComponent(raw.slice(cut + 1));
  return { tab: (TABS.some((t) => t.value === tab) ? tab : "tree") as Tab, node: node || "root" };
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

  return (
    <div className="wh min-h-screen">
      <header className="sticky top-0 z-10 border-b border-[var(--wh-line)] bg-[var(--wh-ground)]">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-4 px-4 py-3">
          <strong className="font-heading text-lg">Пульт Уклада</strong>
          <Segmented
            value={tab}
            options={TABS}
            onChange={(t) => nav(t, ["tree", "board", "launch"].includes(t) ? node : "root")}
            size="md"
            ariaLabel="Раздел"
          />
          <span className="ml-auto text-sm text-muted-foreground tabular-nums">
            {!!status?.stale.length && (
              <span className="text-warning-ink">Не обновилось: {status.stale.join(", ")} · </span>
            )}
            {status?.changed && `Карта изменена ${status.changed} · `}
            {status ? `v${status.version}` : ""}
            {status?.commit && ` · ${status.commit.date} · ${status.commit.subject}`}
          </span>
          <a
            href="/api/export"
            title="Карта, таблицы и список документов одним файлом"
            className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--wh-soft)] px-4 text-sm font-medium hover:text-[var(--wh-blue)]"
          >
            <Download className="size-4" />
            Экспорт
          </a>
          <button
            type="button"
            onClick={() => void openTerminal()}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            <Terminal className="size-4" />
            Терминал
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6">
        {error && <p className="text-sm text-destructive">Карта не загрузилась: {error}</p>}
        {map && tab === "tree" && <MapTree map={map} selected={node} onOpen={open} />}
        {map && tab === "board" && <MapBoard map={map} onOpen={open} />}
        {map && tab === "launch" && <LaunchLeft map={map} onOpen={open} />}
        {tab === "tables" && <Tables at={node} onGo={(n) => nav("tables", n)} />}
        {tab === "texts" && <Texts at={node} onGo={(n) => nav("texts", n)} />}
        {tab === "docs" && <Docs at={node} onGo={(n) => nav("docs", n)} />}
        {tab === "updates" && status && <Updates status={status} />}
      </main>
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
        <h2 className="border-b border-border pb-2 text-base font-heading">Ссылки</h2>
        <ul className="mt-2 flex flex-col gap-2 text-sm">
          {status.links.map((l) => (
            <li key={l.url}>
              <a
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--wh-blue)] hover:underline"
              >
                {l.title}
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-xs text-muted-foreground">Данные карты: {status.dataDir}</p>
      </aside>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Hub />
  </React.StrictMode>,
);
