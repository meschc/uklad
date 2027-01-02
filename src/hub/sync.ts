import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CLOSED } from "./marks";

/**
 * Отметки задач и обмен папки данных с GitHub (Node, грузит `vite.hub.config.ts`).
 * Отметка сразу ложится в файл и коммит, поэтому без сети не теряется, а уходит
 * при первой удачной попытке. Пишем только в `map/marks`: всё остальное в карте
 * правят треды, и с их правками отметка не столкнётся.
 */

const MARKS = "map/marks";
const NAME = /^[\w-]{1,80}$/;

const git = (cwd: string, ...args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile("git", args, { cwd, timeout: 30_000 }, (err, out) =>
      err ? reject(err) : resolve(out.trim()),
    ),
  );

/** Git в одной папке — по очереди: две команды сразу подрались бы за index.lock. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
  const next = queue.then(job, job);
  queue = next.catch(() => {});
  return next;
};

/** Ставит или снимает отметку шага либо всей задачи (`CLOSED`). false — нет такой задачи или шага. */
export async function setMark(dir: string, body: unknown): Promise<boolean> {
  const { task, step, on } = (body ?? {}) as { task?: unknown; step?: unknown; on?: unknown };
  if (typeof task !== "string" || typeof step !== "string") return false;
  if (!NAME.test(task) || !NAME.test(step)) return false;
  const file = path.join(dir, "map/tasks", `${task}.json`);
  if (!fs.existsSync(file)) return false;
  const known = JSON.parse(fs.readFileSync(file, "utf8")) as { steps?: { id: string }[] };
  if (step !== CLOSED && !known.steps?.some((s) => s.id === step)) return false;

  const mark = path.join(dir, MARKS, `${task}.json`);
  const now = fs.existsSync(mark)
    ? (JSON.parse(fs.readFileSync(mark, "utf8")) as Record<string, string>)
    : {};
  if (on) now[step] = new Date().toISOString().slice(0, 10);
  else delete now[step];
  fs.mkdirSync(path.dirname(mark), { recursive: true });
  fs.writeFileSync(mark, `${JSON.stringify(now, null, 2)}\n`);
  await inTurn(async () => {
    await git(dir, "add", "--", MARKS);
    await git(dir, "commit", "-q", "-m", "Отметки задач из хаба", "--", MARKS);
  }).catch(() => {});
  return true;
}

/** Забрать свежее и отдать отметки. Ошибка — нет сети или в папке свои правки. */
export const sync = (dir: string) =>
  inTurn(async () => {
    await git(dir, "fetch", "-q");
    const ahead = await git(dir, "rev-list", "--count", "@{u}..HEAD");
    if (ahead === "0") return void (await git(dir, "merge", "-q", "--ff-only", "@{u}"));
    // Чужие неотправленные коммиты не трогаем: сами отправляем только отметки.
    const files = (await git(dir, "diff", "--name-only", "@{u}...HEAD")).split("\n");
    if (files.some((f) => f && !f.startsWith(`${MARKS}/`)))
      throw new Error("есть неотправленные правки");
    try {
      await git(dir, "rebase", "-q", "--autostash", "@{u}");
    } catch (e) {
      await git(dir, "rebase", "--abort").catch(() => {});
      throw e;
    }
    await git(dir, "push", "-q");
  });

type Updated = { ok: boolean; text: string; deps: boolean };

/**
 * Кнопка «Обновить»: свежие данные карты и свежий код самого хаба. Только
 * «вперёд»: свои правки git не затрёт, а откажет, и мы скажем почему.
 */
export async function update(repo: string, data: string): Promise<Updated> {
  const pull = async (dir: string, what: string, job: () => Promise<unknown>) => {
    try {
      const was = await git(dir, "rev-parse", "HEAD");
      await job();
      const came = await git(dir, "diff", "--name-only", was, "HEAD");
      return { files: came ? came.split("\n") : [], problem: "" };
    } catch (e) {
      const text = String((e as Error).message);
      const branch = /^ветка (.+)$/.exec(text)?.[1];
      if (branch) return { files: [], problem: `${what}: папка стоит на ветке ${branch}` };
      const why = /resolve host|unable to access|Could not read|timed out|Connection/i.test(text)
        ? "нет связи с GitHub"
        : "в папке свои правки, они остались на месте";
      return { files: [], problem: `${what}: ${why}` };
    }
  };
  const [map, code] = await Promise.all([
    pull(data, "Данные не обновились", () => sync(data)),
    pull(repo, "Хаб не обновился", async () => {
      const branch = await git(repo, "rev-parse", "--abbrev-ref", "HEAD");
      if (branch !== "main") throw new Error(`ветка ${branch}`);
      await git(repo, "pull", "-q", "--ff-only");
    }),
  ]);
  const problems = [map.problem, code.problem].filter(Boolean);
  const came = [map.files.length && "данные", code.files.length && "сам хаб"].filter(Boolean);
  const text = came.length ? `Обновлено: ${came.join(" и ")}` : "Уже самое свежее";
  return {
    ok: !problems.length,
    text: problems.length ? problems.join(". ") : text,
    deps: code.files.includes("package-lock.json"),
  };
}
