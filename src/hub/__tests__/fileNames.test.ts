import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Mac не различает регистр: `Tasks.tsx` и `tasks.ts` рядом — и импорт "./Tasks"
 * берёт не тот файл. На Linux (CI) всё зелёное, а хаб у Кирилла был белым
 * (28.12). Поэтому имена в одной папке должны отличаться не только регистром.
 */
const ROOT = path.resolve(__dirname, "../../..");
const CODE = /\.(tsx?|jsx?|mjs|cjs)$/;

function twins(dir: string): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) {
      if (f.name !== "node_modules") out.push(...twins(path.join(dir, f.name)));
      continue;
    }
    if (!CODE.test(f.name)) continue;
    const name = f.name.replace(CODE, "");
    const twin = seen.get(name.toLowerCase());
    if (twin && twin !== name) out.push(`${path.relative(ROOT, dir)}: ${twin} и ${name}`);
    seen.set(name.toLowerCase(), name);
  }
  return out;
}

describe("имена файлов", () => {
  it("в одной папке не различаются одним регистром", () => {
    expect(["src", "hub", "scripts", "server"].flatMap((d) => twins(path.join(ROOT, d)))).toEqual(
      [],
    );
  });
});
