import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SECTIONS } from "../sections";
import { DURATIONS, FONT_SIZES, RADII } from "../scales";
import { NOT_COLORS, ROLES, readTokens, toHex, tokenColor } from "../tokens";

/**
 * Страница дизайн-системы не расходится с кодом: новый токен, ступень шкалы
 * или примитив без места на странице роняет этот тест.
 */
const src = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(src, f), "utf8");
const css = read("index.css");
const pages = readdirSync(path.join(src, "ds"))
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => read(`ds/${f}`))
  .join("\n");

/** Части других примитивов: сами по себе на экран не ставятся. */
const INNER: Record<string, string> = {
  Backdrop: "подложка внутри DialogShell",
  TableScroll: "прокрутка внутри Table",
  FieldError: "ошибка внутри Field",
};

describe("дизайн-система на /ds", () => {
  it("у каждого токена из index.css есть роль, лишних ролей нет", () => {
    const inCss = readTokens(css).map((t) => t.name);
    const onPage = [...ROLES.flatMap((g) => Object.keys(g.tokens)), ...NOT_COLORS];
    expect(inCss.length).toBeGreaterThan(50);
    expect(onPage.sort()).toEqual(inCss.sort());
  });

  it("каждый компонент из ui/ показан на странице", () => {
    const ui = path.join(src, "components/ui");
    const names = readdirSync(ui)
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => {
        const text = read(`components/ui/${f}`);
        const direct = [...text.matchAll(/^export (?:function|const) ([A-Z]\w*[a-z]\w*)/gm)];
        const listed = [...text.matchAll(/^export \{([^}]+)\}/gm)].flatMap((m) => m[1].split(","));
        return [...direct.map((m) => m[1]), ...listed.map((n) => n.trim())];
      });
    expect(names).toContain("Button");
    const missing = names.filter((n) => !INNER[n] && !new RegExp(`<${n}[\\s>]`).test(pages));
    expect(missing).toEqual([]);
  });

  it("шкалы страницы — те же ступени, что в tailwind.config.js", () => {
    const config = readFileSync(path.join(src, "../tailwind.config.js"), "utf8");
    const keys = (block: string) => {
      const body = config.match(new RegExp(`\\n      ${block}: \\{([\\s\\S]*?)\\n      \\}`))?.[1];
      return [...(body ?? "").matchAll(/^ {8}"?([\w-]+)"?:/gm)].map((m) => m[1]).sort();
    };
    const steps = (list: [string, string][], prefix: string) =>
      list.map(([c]) => c.replace(prefix, "").replace(/^-/, "") || "DEFAULT").sort();
    expect(steps(FONT_SIZES, "text")).toEqual(keys("fontSize"));
    expect(steps(DURATIONS, "duration")).toEqual(keys("transitionDuration"));
    expect(steps(RADII, "rounded").filter((s) => s !== "full")).toEqual(keys("borderRadius"));
  });

  it("у каждого пункта меню есть место на странице", () => {
    const groups = new Set(ROLES.map((g) => g.id));
    for (const { id } of SECTIONS.flatMap((s) => [s, ...s.items]))
      expect(groups.has(id) || pages.includes(`id="${id}"`), id).toBe(true);
  });

  /**
   * Адрес у страницы и кабинета один, а стор при загрузке пишет в память
   * браузера. Обходим все импорты от входа и смотрим, что стора среди них нет.
   */
  it("не подключает стор кабинета", () => {
    const seen = new Set<string>();
    const resolve = (from: string, spec: string) => {
      if (!/^(@\/|\.)/.test(spec)) return;
      const base = spec.startsWith("@/")
        ? path.join(src, spec.slice(2))
        : path.resolve(path.dirname(from), spec);
      return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
        (f) => existsSync(f) && statSync(f).isFile(),
      );
    };
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      if (!/\.tsx?$/.test(file)) return;
      const text = readFileSync(file, "utf8").replace(/^import type [\s\S]*?;$/gm, "");
      for (const m of text.matchAll(/(?:from|import) "([^"]+)"/g)) {
        const next = resolve(file, m[1]);
        if (next) walk(next);
      }
    };
    walk(path.join(src, "ds/main.tsx"));
    const files = [...seen].map((f) => path.relative(src, f));
    expect(files).toContain("components/ui/button.tsx");
    expect(files.filter((f) => /lib\/(store|i18n|data)\//.test(f))).toEqual([]);
  });

  it("цвет токена и его hex", () => {
    expect(tokenColor({ name: "primary", raw: "221 83% 53%" })).toBe("hsl(var(--primary))");
    expect(tokenColor({ name: "wash", raw: "hsl(0 0% 0% / 0.05)" })).toBe("var(--wash)");
    expect(toHex("rgb(37, 99, 235)")).toBe("#2563EB");
    expect(toHex("rgba(27, 29, 34, 0.07)")).toBe("#1B1D22 · 7%");
  });
});
