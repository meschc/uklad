import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildArchive } from "../zip";

let tmp = "";
beforeEach(() => (tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hub-zip-"))));
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const put = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
  fs.writeFileSync(path.join(tmp, file), text);
};
/** Читает архив сторонней программой: свой писатель сам себя не проверит. */
const read = (script: string) =>
  execFileSync("python3", ["-c", script, path.join(tmp, "a.zip")], { encoding: "utf8" });

it("архив открывается, а ключи и пароли в него не попадают", () => {
  put("hub/files/Цены.md", "пять тысяч");
  put("hub/files/.env", "A=1");
  put("hub/files/backup.key", "x");
  put("hub/files/zametka.md", `token = "${"a1b2".repeat(8)}"`);
  const archive = buildArchive({
    repo: path.join(tmp, "repo"),
    hub: path.join(tmp, "hub"),
    mapMd: "карта",
    texts: {},
    tasks: [{ id: "t", title: "Дело", steps: [{ id: "a", title: "Шаг" }] }],
    marks: [{ id: "t", a: "2026-12-28" }],
  });
  fs.writeFileSync(path.join(tmp, "a.zip"), archive);
  const out = read(
    "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print('\\n'.join(z.namelist()));print(z.read('документы/Цены.md').decode());print(z.read('задачи.md').decode());print(z.read('ЧИТАЙ-МЕНЯ.md').decode())",
  );
  expect(out).toContain("документы/Цены.md\n");
  expect(out).toContain("пять тысяч");
  expect(out).toContain("- [x] **Шаг**");
  const names = out.slice(0, out.indexOf("пять тысяч"));
  for (const secret of [".env", "backup.key", "zametka.md"]) {
    expect(names).not.toContain(secret);
    expect(out).toContain(`- документы/${secret}`);
  }
});
