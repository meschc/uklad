import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setMark, sync, update } from "../sync";

// Хук pre-push запускает тесты с GIT_DIR и другими GIT_* настоящего
// репозитория: без чистки и тест, и sync.ts работали бы с ним, а не со своей
// временной папкой (29.12).
for (const key of Object.keys(process.env)) if (key.startsWith("GIT_")) delete process.env[key];

let tmp = "";
const at = (...p: string[]) => path.join(tmp, ...p);
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
const clone = (name: string) => {
  git(tmp, "clone", "-q", "origin.git", name);
  git(at(name), "config", "user.email", "t@t");
  git(at(name), "config", "user.name", "t");
  git(at(name), "config", "commit.gpgsign", "false");
};
const put = (repo: string, file: string, text: string) => {
  fs.mkdirSync(path.dirname(at(repo, file)), { recursive: true });
  fs.writeFileSync(at(repo, file), text);
};
const push = (repo: string) => {
  git(at(repo), "add", "-A");
  git(at(repo), "commit", "-qm", "x");
  git(at(repo), "push", "-q", "origin", "HEAD");
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hub-sync-"));
  git(tmp, "init", "-q", "--bare", "-b", "main", "origin.git");
  clone("tred");
  git(at("tred"), "checkout", "-qB", "main");
  put("tred", "map/tasks/rkn.json", JSON.stringify({ steps: [{ id: "a" }, { id: "b" }] }));
  push("tred");
  clone("mac");
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("отметки задач хаба", () => {
  it("отметка доходит до GitHub, даже если тред успел поправить карту", async () => {
    expect(await setMark(at("mac"), { task: "rkn", step: "a", on: true })).toBe(true);
    put("tred", "map/nodes/n.json", "{}");
    push("tred");
    await sync(at("mac"));
    git(at("tred"), "pull", "-q", "origin", "main");
    expect(Object.keys(JSON.parse(fs.readFileSync(at("tred/map/marks/rkn.json"), "utf8")))).toEqual(
      ["a"],
    );
    expect(fs.existsSync(at("mac/map/nodes/n.json"))).toBe(true);
  });

  it("снятая отметка исчезает из файла", async () => {
    await setMark(at("mac"), { task: "rkn", step: "a", on: true });
    await setMark(at("mac"), { task: "rkn", step: "a", on: false });
    expect(JSON.parse(fs.readFileSync(at("mac/map/marks/rkn.json"), "utf8"))).toEqual({});
  });

  it("задачу можно закрыть целиком и вернуть, шаги остаются", async () => {
    const marks = () => JSON.parse(fs.readFileSync(at("mac/map/marks/rkn.json"), "utf8"));
    await setMark(at("mac"), { task: "rkn", step: "a", on: true });
    expect(await setMark(at("mac"), { task: "rkn", step: "_closed", on: true })).toBe(true);
    expect(Object.keys(marks())).toEqual(["a", "_closed"]);
    await setMark(at("mac"), { task: "rkn", step: "_closed", on: false });
    expect(Object.keys(marks())).toEqual(["a"]);
  });

  it("неизвестный шаг и путь наружу не пишутся", async () => {
    expect(await setMark(at("mac"), { task: "rkn", step: "zzz", on: true })).toBe(false);
    expect(await setMark(at("mac"), { task: "../tasks/rkn", step: "a", on: true })).toBe(false);
    expect(await setMark(at("mac"), null)).toBe(false);
    expect(fs.existsSync(at("mac/map/marks"))).toBe(false);
  });

  it("чужой неотправленный коммит сам не уходит", async () => {
    put("mac", "map/nodes/svoe.json", "{}");
    git(at("mac"), "add", "-A");
    git(at("mac"), "commit", "-qm", "своё");
    await expect(sync(at("mac"))).rejects.toThrow("неотправленные");
  });
});

describe("кнопка «Обновить»", () => {
  it("забирает и данные, и сам хаб", async () => {
    clone("repo");
    put("tred", "package-lock.json", "{}");
    push("tred");
    expect(await update(at("repo"), at("mac"))).toEqual({
      ok: true,
      text: "Обновлено: данные и сам хаб",
      deps: true,
    });
    expect((await update(at("repo"), at("mac"))).text).toBe("Уже самое свежее");
  });

  it("свои правки не затирает и говорит, что не обновилось", async () => {
    clone("repo");
    put("repo", "map/tasks/rkn.json", "моё");
    put("tred", "map/tasks/rkn.json", "{}");
    push("tred");
    const res = await update(at("repo"), at("mac"));
    expect(res.ok).toBe(false);
    expect(res.text).toBe("Хаб не обновился: в папке свои правки, они остались на месте");
    expect(fs.readFileSync(at("repo/map/tasks/rkn.json"), "utf8")).toBe("моё");
  });

  it("на чужой ветке код не трогает", async () => {
    clone("repo");
    git(at("repo"), "checkout", "-qb", "proba");
    expect((await update(at("repo"), at("mac"))).text).toContain("папка стоит на ветке proba");
  });
});
