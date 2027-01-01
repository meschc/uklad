import { defineConfig, type BuildOptions, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { groupByDay, parseChangelog, type MergedAt } from "./src/site/lib/changes";

/**
 * Кабинет отдельно — под поддомен app.u-klad.ru (ADR 0008, `npm run build:app`).
 * Один вход и свой каталог, чтобы не затереть сборку витрины. `public/` целиком
 * не копируется: CNAME, robots и фото витрины на поддомене были бы чужими, а
 * нужное кабинету — иконки, шрифты, знаки партнёров — докладывает
 * `scripts/build-app.mjs`.
 */
const CABINET_BUILD: BuildOptions = {
  outDir: "dist-app",
  copyPublicDir: false,
  rollupOptions: {
    input: { app: path.resolve(__dirname, "app/index.html") },
  },
};

/**
 * Когда влили каждую запись `changes/` — для журнала обновлений на витрине
 * (`src/site/lib/changes.ts`). Берётся из истории git при сборке: имя файла
 * пишут при создании ветки, а вливают PR в другом порядке. В образе Docker
 * `.git` нет — тогда тот же вывод `git log` заранее кладёт в
 * `.changes-history.txt` `deploy/deploy.sh`. Нет ни того, ни другого (или клон
 * неполный) — `null`, и журнал обходится датой из имени и без номеров версий.
 */
const HISTORY_ARGS = [
  "log",
  "--reverse",
  "--diff-filter=A",
  "--format=@%ct",
  "--name-only",
  "--",
  "changes/",
];
const HISTORY_FILE = ".changes-history.txt";

function readHistory(): string | null {
  try {
    const git = (...args: string[]) =>
      execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    if (git("rev-parse", "--is-shallow-repository").trim() === "true") return null;
    return git(...HISTORY_ARGS);
  } catch {
    return existsSync(HISTORY_FILE) ? readFileSync(HISTORY_FILE, "utf8") : null;
  }
}

function changesMergedAt(): MergedAt {
  const log = readHistory();
  if (!log) return null;
  const out: Record<string, number> = {};
  let at = 0;
  for (const line of log.split("\n")) {
    if (line.startsWith("@")) at = Number(line.slice(1));
    else if (line.startsWith("changes/")) out[line.slice("changes/".length)] ??= at;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * `virtual:changelog` — журнал обновлений, уже разобранный по дням. Разбор
 * идёт здесь, при сборке, а не в браузере: в бандл уходят только готовые
 * строки, и текст записей «Безопасность» на сайт не попадает вовсе.
 */
function changelogPlugin(): Plugin {
  const id = "virtual:changelog";
  return {
    name: "uklad-changelog",
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(resolved) {
      if (resolved !== `\0${id}`) return null;
      const names = readdirSync("changes").filter((n) => n.endsWith(".md") && n !== "README.md");
      for (const n of names) this.addWatchFile(path.resolve("changes", n));
      this.addWatchFile(path.resolve("CHANGELOG.md"));
      const files = names.map((name) => ({ name, text: readFileSync(`changes/${name}`, "utf8") }));
      const base = JSON.parse(readFileSync("package.json", "utf8")).version as string;
      const legacy = parseChangelog(readFileSync("CHANGELOG.md", "utf8"));
      const days = groupByDay(files, changesMergedAt(), base, legacy);
      return `export default ${JSON.stringify(days)};`;
    },
  };
}

export default defineConfig(({ isSsrBuild, mode }) => ({
  plugins: [react(), changelogPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build:
    mode === "app"
      ? CABINET_BUILD
      : {
          // Две страницы, а не одна: витрина и рабочее место — разная
          // аудитория и разный вес. Селлер приходит на `/` за складом,
          // кладовщик открывает `/app/` и тянет туда редактор плана, three.js
          // и всю доменную логику. Один бандл на двоих означал бы, что лендинг
          // грузит редактор ради первого экрана.
          //
          // У серверной сборки вход один и задаётся флагом `--ssr` — эти два
          // входа ей не нужны и всё сломали бы: Vite попытался бы собрать
          // HTML-страницы как модули Node.
          rollupOptions: isSsrBuild
            ? {}
            : {
                input: {
                  site: path.resolve(__dirname, "index.html"),
                  app: path.resolve(__dirname, "app/index.html"),
                  // Дизайн-система, u-klad.ru/ds: свой вход, а не страница
                  // витрины — в карту сайта и английскую версию ей не нужно.
                  ds: path.resolve(__dirname, "ds/index.html"),
                },
              },
        },
  server: {
    host: true,
    // Закреплён на 5174 (где живёт localStorage реального плана). strictPort —
    // чтобы при занятости порта Vite падал явно, а не «дрейфовал» на другой
    // origin с пустым хранилищем (иначе показался бы демо-сид). См. память.
    port: 5174,
    strictPort: true,
    // Кабинет с сервером локально: `VITE_API_URL=/api` в `.env.local` и
    // `server/api` на 8080 (`ALLOWED_ORIGIN=http://localhost:5174`).
    // `/d/<токен>` — демо-ссылка из письма: тоже к серверу.
    proxy: { "/api": "http://localhost:8080", "^/d/": "http://localhost:8080" },
  },
}));
