import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import {
  buildExport,
  grepDocs,
  listDocs,
  readDoc,
  readRaw,
  readSchema,
  readTexts,
} from "./src/hub/api";
import { fieldNotes, readFacts } from "./src/hub/codeFacts";
import { PROCESSES } from "./src/hub/flows";
import { DATA as DOMAINS, NOT_A_STEP, VALUES } from "./src/hub/flows/values";
import { TYPES as RECORD_TYPES } from "./src/hub/recordTypes";
import { openLocal, problemPage } from "./src/hub/open";
import { setMark, sync, update } from "./src/hub/sync";
import { buildArchive } from "./src/hub/zip";

/**
 * Пульт Уклада — локальная страница для Кирилла (`npm run hub`, порт 5178).
 * Только дев-сервер: в сборку сайта и кабинета не входит. Данные карты лежат
 * не здесь (репозиторий открытый), а в закрытой папке `UKLAD_HUB_DATA`
 * (по умолчанию `../uklad-hub`): `map/nodes/<id>.json`, `map/links/<id>.json`,
 * `map/stages/<id>.json`, `map/tasks/<id>.json`, `map/checkpoints/<id>.json`, `map/meta.json`,
 * отметки задач — `map/marks/<id>.json` (их пишет сам хаб, `src/hub/sync.ts`). При запуске обе папки
 * подтягивают свежий main, карта — ещё и раз в минуту, поэтому пульт всегда показывает то, что в GitHub.
 */

const ROOT = __dirname;
const DATA = path.resolve(process.env.UKLAD_HUB_DATA ?? path.join(ROOT, "..", "uklad-hub"));
const REPO = "meschc/uklad";

const LINKS = [
  { title: "Сайт u-klad.ru", url: "https://u-klad.ru" },
  {
    title: "Дизайн-система",
    url: "https://u-klad.ru/ds",
    hint: "Цвета, шрифт, размеры, компоненты",
  },
  { title: "Админка", url: "/open/admin", hint: "Туннель к серверу поднимется сам" },
  { title: "Репозиторий", url: `https://github.com/${REPO}` },
  { title: "Все PR", url: `https://github.com/${REPO}/pulls?q=is%3Apr` },
  { title: "Релизы", url: `https://github.com/${REPO}/releases` },
];

function readDir(dir: string) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({
      id: f.slice(0, -5),
      ...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
    }));
}

function readMap() {
  const dir = path.join(DATA, "map");
  const metaFile = path.join(dir, "meta.json");
  return {
    nodes: readDir(path.join(dir, "nodes")),
    links: readDir(path.join(dir, "links")),
    tasks: readDir(path.join(dir, "tasks")),
    marks: readDir(path.join(dir, "marks")),
    stages: readDir(path.join(dir, "stages")),
    checkpoints: readDir(path.join(dir, "checkpoints")),
    meta: fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, "utf8")) : {},
  };
}

/** Время последней правки файлов карты — самый свежий mtime в папке данных. */
function lastChange(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let max = 0;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    max = Math.max(max, f.isDirectory() ? lastChange(p) : fs.statSync(p).mtimeMs);
  }
  return max;
}

const minute = (ms: number) => {
  if (!ms) return "";
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}.${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

const git = (cwd: string, ...args: string[]) => {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};

type Pull = {
  number: number;
  title: string;
  html_url: string;
  merged_at: string | null;
  updated_at: string;
};
let pulls: { at: number; list: unknown[] } = { at: 0, list: [] };

/** PR с GitHub — не чаще раза в две минуты: без ключа GitHub даёт 60 запросов в час. */
async function recentPulls() {
  if (Date.now() - pulls.at < 120_000) return pulls.list;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${REPO}/pulls?state=all&per_page=30&sort=updated&direction=desc`,
    );
    if (res.ok) {
      const list = ((await res.json()) as Pull[]).map((p) => ({
        number: p.number,
        title: p.title,
        url: p.html_url,
        merged: !!p.merged_at,
        at: (p.merged_at ?? p.updated_at).slice(0, 16).replace("T", " "),
      }));
      pulls = { at: Date.now(), list };
    }
  } catch {
    // Нет сети — показываем прошлый список.
  }
  return pulls.list;
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

let stale: string[] = [];
/** Когда данные карты последний раз удачно сверены с GitHub. */
let fresh = "";
const clock = () => new Date().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });

function productVersion() {
  try {
    return execFileSync("node", ["scripts/release.mjs", "version"], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim();
  } catch {
    return JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version as string;
  }
}

function hubApi(): Plugin {
  return {
    name: "uklad-hub-api",
    configureServer(server) {
      // git() отдаёт "" при ошибке: свои правки в папке или нет сети — пульт покажет это в шапке.
      stale = [ROOT, DATA]
        .filter((dir) => !git(dir, "pull", "--ff-only"))
        .map((dir) => path.basename(dir));
      // Карту треды правят в uklad-hub на GitHub — подтягиваем её раз в минуту
      // в фоне, чтобы пульт не надо было перезапускать.
      const name = path.basename(DATA);
      if (!stale.includes(name)) fresh = clock();
      const exchange = () =>
        sync(DATA).then(
          () => {
            stale = stale.filter((s) => s !== name);
            fresh = clock();
          },
          () => (stale = [...new Set([...stale, name])]),
        );
      const tick = setInterval(() => void exchange(), 60_000);
      server.httpServer?.on("close", () => clearInterval(tick));
      server.middlewares.use(async (req, res, next) => {
        const send = (body: unknown, code = 200) => {
          res.statusCode = code;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify(body));
        };
        const url = new URL(req.url ?? "/", "http://localhost");
        // Чужая открытая страница может послать POST вслепую — пускаем только сам пульт.
        const own = ["http://localhost:5178", "http://127.0.0.1:5178"].includes(
          req.headers.origin ?? "",
        );
        const roots = { repo: ROOT, hub: DATA, mac: path.join(os.homedir(), ".claude/projects") };
        if (url.pathname.startsWith("/open/")) {
          // Чужой странице поднимать туннель незачем: только хаб и адресная строка.
          if (!["same-origin", "none"].includes(String(req.headers["sec-fetch-site"] ?? "none")))
            return send({ error: "только из хаба" }, 403);
          const opened = await openLocal(ROOT, url.pathname.slice(6));
          if (!opened) return send({ error: "нет такого адреса" }, 404);
          res.setHeader("Cache-Control", "no-store");
          if ("url" in opened) return res.writeHead(302, { Location: opened.url }).end();
          res.statusCode = 502;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          return res.end(problemPage(opened.problem));
        }
        if (url.pathname === "/api/map") return send(readMap());
        if (url.pathname === "/api/schema") return send(readSchema(ROOT));
        if (url.pathname === "/api/processes")
          return send(
            readFacts(ROOT, PROCESSES, VALUES, Object.keys(DOMAINS), Object.keys(NOT_A_STEP)),
          );
        if (url.pathname === "/api/demo") {
          // Демо-склад собирает сам кабинет, поэтому модуль грузит Vite, а не конфиг.
          const { demoSet } = await server.ssrLoadModule(path.join(ROOT, "src/hub/demoSet.ts"));
          const fields = Object.fromEntries(
            RECORD_TYPES.map((t) => [t.id, t.type ? fieldNotes(ROOT, t.type) : []]),
          );
          return send({ ...demoSet(), fields });
        }
        if (url.pathname === "/api/texts") return send(await readTexts(ROOT));
        if (url.pathname === "/api/docs") return send(listDocs(roots));
        if (url.pathname === "/api/grep")
          return send(grepDocs(roots, url.searchParams.get("q") ?? ""));
        if (url.pathname === "/api/doc") {
          const text = readDoc(roots, url.searchParams.get("id") ?? "");
          return text === null ? send({ error: "нет такого документа" }, 404) : send({ text });
        }
        if (url.pathname === "/api/raw") {
          const raw = readRaw(roots, url.searchParams.get("id") ?? "");
          if (!raw) return send({ error: "нет такого файла" }, 404);
          res.setHeader("Content-Type", raw.type);
          // Тип строго из списка: браузер не угадывает его по содержимому.
          res.setHeader("X-Content-Type-Options", "nosniff");
          return res.end(raw.body);
        }
        if (url.pathname === "/api/export") {
          const md = buildExport(readMap(), readSchema(ROOT), listDocs(roots), productVersion());
          const { tasks, marks } = readMap();
          const body = buildArchive({
            repo: ROOT,
            hub: DATA,
            mapMd: md,
            texts: await readTexts(ROOT),
            tasks,
            marks,
          });
          res.setHeader("Content-Type", "application/zip");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="uklad-${new Date().toISOString().slice(0, 10)}.zip"`,
          );
          return res.end(body);
        }
        if (req.url === "/api/status") {
          const [sha, subject, date] = git(
            ROOT,
            "log",
            "-1",
            "--format=%h%x1f%s%x1f%cd",
            "--date=format:%d.%m %H:%M",
          ).split("\x1f");
          const version = productVersion();
          return send({
            version,
            commit: sha ? { sha, subject, date } : null,
            pulls: await recentPulls(),
            links: LINKS,
            dataDir: DATA,
            stale,
            fresh,
            changed: minute(lastChange(path.join(DATA, "map"))),
          });
        }
        if (req.url === "/api/mark" && req.method === "POST") {
          if (!own) return send({ ok: false }, 403);
          let body = "";
          for await (const part of req) if ((body += part).length > 1000) break;
          const ok = await setMark(DATA, parse(body)).catch(() => false);
          if (ok) void exchange();
          return send({ ok }, ok ? 200 : 400);
        }
        if (req.url === "/api/update" && req.method === "POST") {
          if (!own) return send({ ok: false }, 403);
          const { deps, ...result } = await update(ROOT, DATA);
          if (result.ok) {
            stale = [];
            fresh = clock();
          }
          if (!deps) return send(result);
          // Пришли новые библиотеки: ставим и поднимаем хаб заново на том же адресе.
          return execFile("npm", ["install", "--no-audit", "--no-fund"], { cwd: ROOT }, (err) => {
            send(
              err ? { ok: false, text: "Новые библиотеки не встали, открой «Терминал»" } : result,
            );
            if (!err) void server.restart(true);
          });
        }
        if (req.url === "/api/terminal" && req.method === "POST") {
          if (!own) return send({ ok: false }, 403);
          if (process.platform !== "darwin") return send({ ok: false }, 501);
          // Файл .command macOS открывает в Терминале и сразу запускает.
          execFile("open", ["-a", "Terminal", path.join(ROOT, "scripts/hub/terminal.command")]);
          return send({ ok: true });
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: path.join(ROOT, "hub"),
  // Фавикон и иконки — общие с сайтом, из корневого public/.
  publicDir: path.join(ROOT, "public"),
  plugins: [react(), hubApi()],
  resolve: { alias: { "@": path.join(ROOT, "src") } },
  // «Экраны стола» показывают стол таким, каким его видит сотрудник склада:
  // без демо-подсказок (бейджи и коды для клика), как при входе на сервер.
  define: { "import.meta.env.VITE_DEMO": JSON.stringify("0") },
  css: { postcss: ROOT },
  server: { port: 5178, strictPort: true, fs: { allow: [ROOT] } },
});
