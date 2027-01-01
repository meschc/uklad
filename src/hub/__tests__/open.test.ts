import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLocal, tunnelProblem } from "../open";
import { openable } from "../data";

/** Настоящий `admin-tunnel.sh`, а ssh, curl и pkill — подставные. */
let tmp = "";
const PATH = process.env.PATH;
const fake = (name: string, body: string) =>
  fs.writeFileSync(path.join(tmp, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
const calls = () =>
  fs.existsSync(path.join(tmp, "calls")) ? fs.readFileSync(path.join(tmp, "calls"), "utf8") : "";

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hub-open-"));
  process.env.PATH = `${tmp}:${PATH}`;
  fake("curl", `[ -f "${tmp}/up" ] && echo '<form action="/login">'`);
  fake("pkill", `echo pkill >> "${tmp}/calls"; exit 1`);
  // Как настоящий `ssh -f`: оставляет фонового потомка, который держит вывод.
  // `ssh -G` (адрес для проверки VPN) ничего не открывает и в счёт не идёт.
  fake(
    "ssh",
    `[ "$1" = -G ] && exit 0; echo "ssh $*" >> "${tmp}/calls"; touch "${tmp}/up"; sleep 3 &`,
  );
  // Без VPN по умолчанию: иначе на Mac с включённым VPN скрипт пойдёт в
  // настоящую сеть искать обход, и тесты зависят от машины (29.12).
  fake("route", 'echo "  interface: en0"');
});
afterEach(() => {
  process.env.PATH = PATH;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const repo = path.resolve(__dirname, "../../..");

describe("кнопка «Админка»", () => {
  it("поднимает туннель сама и не ждёт фоновый ssh", async () => {
    const t = Date.now();
    expect(await openLocal(repo, "admin")).toEqual({ url: "http://localhost:8081/" });
    expect(Date.now() - t).toBeLessThan(2500);
    expect(calls()).toContain("-o BatchMode=yes");
  });

  it("живой туннель второй раз не открывает", async () => {
    fs.writeFileSync(path.join(tmp, "up"), "");
    expect(await openLocal(repo, "admin")).toEqual({ url: "http://localhost:8081/" });
    expect(calls()).toBe("");
  });

  it("два нажатия подряд — один туннель", async () => {
    await Promise.all([openLocal(repo, "admin"), openLocal(repo, "admin")]);
    expect(calls().match(/^ssh /gm)).toHaveLength(1);
  });

  it("VPN глушит SSH — идёт через обычную сеть, а без VPN не трогает её", async () => {
    fake(
      "ssh",
      `if [ "$1" = -G ]; then echo "hostname 192.0.2.9"; echo "port 22"; exit; fi
echo "ssh $*" >> "${tmp}/calls"; touch "${tmp}/up"`,
    );
    fake("uname", "echo Darwin");
    fake("ipconfig", '[ "$2" = en0 ]');
    fake("nc", "echo SSH-2.0-OpenSSH");
    fake("route", 'echo "  interface: utun7"');
    await openLocal(repo, "admin");
    expect(calls()).toContain("ProxyCommand=nc -b en0 %h %p");

    fs.rmSync(path.join(tmp, "up"));
    fs.rmSync(path.join(tmp, "calls"));
    fake("route", 'echo "  interface: en0"');
    await openLocal(repo, "admin");
    expect(calls()).toContain("ssh -f -N");
    expect(calls()).not.toContain("ProxyCommand");
  });

  it("отказ говорит, что делать", async () => {
    fake("ssh", 'echo "ssh: connect to host 1.2.3.4 port 22: Operation timed out" >&2; exit 255');
    expect(await openLocal(repo, "admin")).toEqual({
      problem: expect.stringContaining("Проверь интернет"),
    });
    expect(tunnelProblem("deploy@1.2.3.4: Permission denied (publickey).")).toContain("ключ");
  });

  it("незнакомое имя не запускает ничего", () => {
    expect(openLocal(repo, "constructor")).toBeNull();
    expect(openLocal(repo, "../x")).toBeNull();
  });

  it("ссылки на админку в узлах и задачах идут через кнопку", () => {
    expect(openable("http://localhost:8081/")).toBe("/open/admin");
    expect(openable("https://u-klad.ru/")).toBe("https://u-klad.ru/");
  });
});

it("скрипт туннеля без ошибок разбирается bash", () => {
  execFileSync("bash", ["-n", path.join(repo, "deploy/admin-tunnel.sh")]);
});
