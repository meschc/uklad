import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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

/** Ставит или снимает отметку. false — нет такой задачи или шага. */
export async function setMark(dir: string, body: unknown): Promise<boolean> {
  const { task, step, on } = (body ?? {}) as { task?: unknown; step?: unknown; on?: unknown };
  if (typeof task !== "string" || typeof step !== "string") return false;
  if (!NAME.test(task) || !NAME.test(step)) return false;
  const file = path.join(dir, "map/tasks", `${task}.json`);
  if (!fs.existsSync(file)) return false;
  const known = JSON.parse(fs.readFileSync(file, "utf8")) as { steps?: { id: string }[] };
  if (!known.steps?.some((s) => s.id === step)) return false;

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
