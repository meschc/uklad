import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groupByDay, moscowDay, parseChangelog, parseEntry, type ChangeFile } from "../changes";

const fix = (title: string) => `### Исправлено\n\n- **${title}**: подробности.\n`;

describe("parseEntry", () => {
  it("берёт жирный заголовок и подробности, склеивая перенос строки", () => {
    const [entry] = parseEntry(
      "### Добавлено\n\n- **Банк по БИК**: название банка\n  заполнится само.\n",
    );
    expect(entry.section).toBe("Добавлено");
    expect(entry.items).toEqual([
      { title: "Банк по БИК", body: "название банка заполнится само." },
    ]);
  });

  it("без жирного — заголовок до двоеточия, без двоеточия — весь текст", () => {
    const [entry] = parseEntry(
      "### Исправлено\n\n- Тост слева: не закрывает кнопку.\n- Просто фраза.\n",
    );
    expect(entry.items.map((i) => i.title)).toEqual(["Тост слева", "Просто фраза."]);
  });

  it("неизвестный раздел и текст до раздела не роняют разбор", () => {
    expect(parseEntry("- сирота\n### Прочее\n\n- пункт\n")).toEqual([]);
  });
});

describe("moscowDay", () => {
  it("вливание в 23:30 по Москве — тот же день, а не следующий по UTC", () => {
    expect(moscowDay(Date.UTC(2026, 10, 29, 20, 30) / 1000)).toBe("2026-11-29");
    expect(moscowDay(Date.UTC(2026, 10, 29, 21, 30) / 1000)).toBe("2026-11-30");
  });
});

describe("groupByDay", () => {
  const files: ChangeFile[] = [
    { name: "2026-11-20-a.md", text: "### Добавлено\n\n- **А**: x\n" },
    { name: "2026-11-21-b.md", text: fix("Б") },
    { name: "2026-11-21-c.md", text: "### Безопасность\n\n- **Дыра**: секрет\n" },
  ];
  const at = (d: number) => Date.UTC(2026, 10, d, 9) / 1000;

  it("порядок и версии — по вливанию, а не по имени файла", () => {
    // «a» начат раньше, а влит последним.
    const days = groupByDay(
      files,
      { "2026-11-20-a.md": at(22), "2026-11-21-b.md": at(21), "2026-11-21-c.md": at(21) },
      "0.9.14",
    );
    expect(days.map((d) => d.date)).toEqual(["2026-11-22", "2026-11-21"]);
    expect(days[0].versions).toEqual({ from: "0.9.17", to: "0.9.17" });
    expect(days[1].versions).toEqual({ from: "0.9.15", to: "0.9.16" });
  });

  it("безопасность — только счёт, без текста", () => {
    const [, day] = groupByDay(
      files,
      { "2026-11-20-a.md": at(22), "2026-11-21-b.md": at(21), "2026-11-21-c.md": at(21) },
      "0.9.14",
    );
    expect(day.security).toBe(1);
    expect(JSON.stringify(day)).not.toContain("секрет");
    expect(day.fixed.map((i) => i.title)).toEqual(["Б"]);
  });

  it("без истории git — день из имени файла и без номеров версий", () => {
    const days = groupByDay(files, null, "0.9.14");
    expect(days.map((d) => d.date)).toEqual(["2026-11-21", "2026-11-20"]);
    expect(days.every((d) => d.versions === null)).toBe(true);
  });

  it("незакоммиченная запись — самая новая", () => {
    const days = groupByDay(files, { "2026-11-21-b.md": at(21) }, "0.9.14");
    expect(days[0].versions?.to).toBe("0.9.17");
  });

  it("все настоящие записи разбираются хотя бы в один пункт", () => {
    const dir = "changes";
    const names = readdirSync(dir).filter((n) => n.endsWith(".md") && n !== "README.md");
    const empty = names.filter((n) => parseEntry(readFileSync(`${dir}/${n}`, "utf8")).length === 0);
    expect(empty).toEqual([]);
  });
});

describe("parseChangelog", () => {
  const log =
    "# История\n\nвступление\n\n## [0.9.9] — 2026-11-20\n\nабзац\n\n### Добавлено\n\n- **Б**: y\n\n## [0.9.0] — 2026-11-18\n\n### Исправлено\n\n- **В**: z\n\n[0.9.9]: https://x\n";

  it("выпуски с номером и датой, ссылки в конце не попадают в текст", () => {
    const releases = parseChangelog(log);
    expect(releases.map((r) => [r.version, r.date])).toEqual([
      ["0.9.9", "2026-11-20"],
      ["0.9.0", "2026-11-18"],
    ]);
    expect(releases[1].text).not.toContain("https://");
  });

  it("встают в свои дни рядом с записями и расширяют диапазон версий", () => {
    const files: ChangeFile[] = [{ name: "2026-11-20-a.md", text: fix("А") }];
    const days = groupByDay(
      files,
      { "2026-11-20-a.md": Date.UTC(2026, 10, 20, 9) / 1000 },
      "0.9.14",
      parseChangelog(log),
    );
    expect(days.map((d) => d.date)).toEqual(["2026-11-20", "2026-11-18"]);
    expect(days[0].versions).toEqual({ from: "0.9.9", to: "0.9.15" });
    expect(days[0].added.map((i) => i.title)).toEqual(["Б"]);
  });

  it("настоящий CHANGELOG.md даёт выпуски с пунктами", () => {
    const releases = parseChangelog(readFileSync("CHANGELOG.md", "utf8"));
    expect(releases.some((r) => r.version === "0.9.9")).toBe(true);
  });
});
