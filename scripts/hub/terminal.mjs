/**
 * Терминал хаба: сам подтягивает свежее, поднимает хаб, если он выключен,
 * показывает сводку и запускает остальное по цифре — команды помнить не надо
 * (Кирилл 28.12). Открывается кнопкой «Терминал» или двойным щелчком по
 * `terminal.command`.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline/promises";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { summary } from "./summary.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DATA = path.resolve(process.env.UKLAD_HUB_DATA ?? path.join(ROOT, "..", "uklad-hub"));

const run = (cwd, cmd, args) => {
  try {
    return execFileSync(cmd, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 30_000,
    }).trim();
  } catch {
    return null;
  }
};

const readDir = (name) => {
  const dir = path.join(DATA, "map", name);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({
      id: f.slice(0, -5),
      ...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
    }));
};

function show() {
  console.log("Обновляю…");
  // Только «вперёд»: свои правки в папке git так не затрёт, а просто откажет.
  const stale = [ROOT, DATA]
    .filter((dir) => run(dir, "git", ["pull", "--ff-only"]) === null)
    .map((dir) => path.basename(dir));
  console.clear();
  if (!fs.existsSync(path.join(DATA, "map"))) console.log(`Нет папки с данными хаба: ${DATA}\n`);
  console.log(
    summary({
      version: run(ROOT, "node", ["scripts/release.mjs", "version"]),
      commit: run(ROOT, "git", ["log", "-1", "--format=%cd %s", "--date=format:%d.%m %H:%M"]),
      stale,
      nodes: readDir("nodes"),
      checkpoints: readDir("checkpoints"),
    }),
  );
}

/** Vite слушает `localhost`, а это бывает и IPv6, и IPv4 — пробуем оба. */
const knock = (port, host) =>
  new Promise((resolve) => {
    const s = net.connect({ port, host });
    s.setTimeout(500, () => s.destroy());
    s.once("connect", () => (resolve(true), s.destroy()));
    s.once("error", () => {});
    s.once("close", () => resolve(false));
  });
const isUp = async (port) => (await knock(port, "127.0.0.1")) || (await knock(port, "::1"));

const openUrl = (url) =>
  spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { stdio: "ignore" }).on(
    "error",
    () => console.log(`Открой ${url}`),
  );

const kids = [];
/** Поднимает локальную страницу, если порт свободен, ждёт её и открывает в браузере. */
async function page(title, port, cmd, args, quiet = true) {
  if (!(await isUp(port))) {
    console.log(`Запускаю: ${title}…`);
    kids.push(
      spawn(cmd, args, { cwd: ROOT, stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"] }),
    );
    for (let i = 0; i < 60 && !(await isUp(port)); i++)
      await new Promise((r) => setTimeout(r, 500));
    if (!(await isUp(port))) return console.log(`Не запустилось: ${title}. Ошибка — выше.`);
  }
  openUrl(`http://localhost:${port}`);
}

const ACTIONS = {
  1: ["Открыть хаб", () => page("хаб", 5178, "npm", ["run", "hub"])],
  2: ["Править тексты", () => page("правка текстов", 5177, "npm", ["run", "texts:edit"])],
  3: [
    "Админка на сервере (через туннель)",
    () =>
      new Promise((done) =>
        spawn("bash", ["deploy/admin-tunnel.sh"], { cwd: ROOT, stdio: "inherit" }).on(
          "close",
          done,
        ),
      ),
  ],
  4: [
    "Админка с примерами, на этом компьютере",
    // Первый запуск печатает пароль и секрет для входа — вывод не прячем.
    () => page("админка", 5176, "node", ["server/api/src/admin/dev.js"], false),
  ],
};

const stop = () => {
  for (const k of kids) k.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGHUP", stop);

show();
if (!(await isUp(5178))) await ACTIONS[1][1]();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on("SIGINT", stop);
rl.on("close", stop);
for (;;) {
  console.log("");
  for (const [key, [title]] of Object.entries(ACTIONS)) console.log(`  ${key}  ${title}`);
  const key = (await rl.question("\nЦифра — открыть, Enter — обновить сводку: ")).trim();
  if (!key) show();
  else if (Object.hasOwn(ACTIONS, key)) await ACTIONS[key][1]();
  else console.log("Такого пункта нет.");
}
