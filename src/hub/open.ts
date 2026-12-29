import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/**
 * «Открыть» без терминала (Node, грузит `vite.hub.config.ts`): ссылка хаба
 * `/open/<что>` сама поднимает нужное и уводит на готовый адрес. Кирилл 29.12:
 * «нажимаю админка через туннель — он должен сам запустить localhost».
 * Пароль и код админки хаб не знает и не хранит: их вводит человек.
 */

/** Итог скрипта: код выхода и что он сказал. */
type Run = { code: number | null; said: string };

/**
 * Ждём выхода самого скрипта, а не закрытия вывода: ssh уходит в фон и держит
 * вывод открытым. Поэтому пишет он в файл, а не в трубу.
 */
function script(cwd: string, file: string, args: string[]): Promise<Run> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uklad-open-"));
  const log = path.join(dir, "log");
  const fd = fs.openSync(log, "w");
  return new Promise<Run>((resolve) => {
    const done = (code: number | null) => {
      fs.closeSync(fd);
      const said = fs.readFileSync(log, "utf8");
      fs.rmSync(dir, { recursive: true, force: true });
      resolve({ code, said });
    };
    const kid = spawn("bash", [file, ...args], { cwd, stdio: ["ignore", fd, fd] });
    kid.once("error", () => done(null));
    kid.once("exit", done);
  });
}

/** Почему туннель не открылся — словами и с тем, что делать. */
export function tunnelProblem(said: string): string {
  if (/resolve hostname uklad\b/i.test(said))
    return "На этом компьютере не настроен вход на сервер. Напиши в тред, я настрою.";
  if (/resolve host|network is unreachable|timed out|no route/i.test(said))
    return "Нет связи с сервером. Проверь интернет или VPN и нажми ещё раз.";
  if (/permission denied/i.test(said))
    return "Сервер не принял ключ этого компьютера. Напиши об этом в тред.";
  if (/address already in use|cannot listen|forwarding failed/i.test(said))
    return "Адрес localhost:8081 занят другой программой. Закрой её и нажми ещё раз.";
  if (/админка не отвечает/i.test(said))
    return "Сервер на связи, но админка не отвечает. Скорее всего, идёт выкладка: нажми через минуту.";
  return "Туннель не открылся. Нажми ещё раз, а если не поможет, напиши в тред.";
}

const knock = (port: number, host: string) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect({ port, host });
    s.setTimeout(500, () => s.destroy());
    s.once("connect", () => (resolve(true), s.destroy()));
    s.once("error", () => {});
    s.once("close", () => resolve(false));
  });
const isUp = async (port: number) => (await knock(port, "127.0.0.1")) || (await knock(port, "::1"));

type Opened = { url: string } | { problem: string };

async function admin(repo: string): Promise<Opened> {
  const { code, said } = await script(repo, "deploy/admin-tunnel.sh", ["--quiet"]);
  return code === 0 ? { url: "http://localhost:8081/" } : { problem: tunnelProblem(said) };
}

async function texts(repo: string): Promise<Opened> {
  if (!(await isUp(5177))) {
    // Редактор живёт вместе с хабом: закрыли хаб — закрылся и он.
    const kid = spawn("node", ["scripts/texts/editor.mjs"], { cwd: repo, stdio: "ignore" });
    kid.once("error", () => {});
    process.once("exit", () => kid.kill());
    for (let i = 0; i < 40 && !(await isUp(5177)); i++)
      await new Promise((r) => setTimeout(r, 250));
    if (!(await isUp(5177)))
      return { problem: "Правка текстов не запустилась. Нажми ещё раз или напиши в тред." };
  }
  return { url: "http://localhost:5177/" };
}

const WHAT = new Map([
  ["admin", admin],
  ["texts", texts],
]);

/** Два нажатия подряд ждут одного запуска, а не поднимают второй. */
const going = new Map<string, Promise<Opened>>();

/** Открыть по имени; `null` — такого не знаем. */
export function openLocal(repo: string, name: string): Promise<Opened> | null {
  const start = WHAT.get(name);
  if (!start) return null;
  const same = going.get(name);
  if (same) return same;
  const job = start(repo).finally(() => going.delete(name));
  going.set(name, job);
  return job;
}

/** Страница отказа: открылась в новой вкладке, поэтому говорит сама. */
export const problemPage = (text: string) => `<!doctype html>
<html lang="ru"><meta charset="utf-8"><title>Не открылось</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1.5rem}</style>
<h1 style="font-size:1.25rem">Не открылось</h1><p>${text}</p>
<p><a href="">Попробовать ещё раз</a></p></html>`;
