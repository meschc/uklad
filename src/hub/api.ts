/**
 * Серверная часть пульта (Node, грузит `vite.hub.config.ts`): всё собирается
 * из файлов на каждый запрос, поэтому новая миграция, текст или документ
 * появляются в пульте сами, без правки пульта.
 */
import fs from "node:fs";
import path from "node:path";

// ── Таблицы: схема базы из миграций server/db ───────────────────────────────

type Column = { name: string; type: string; ref?: string; from: string };
export type Table = {
  id: string;
  schema: string;
  name: string;
  note: string;
  from: string;
  columns: Column[];
};

const COLUMN_SKIP = /^(primary|unique|constraint|foreign|check|exclude|like)\b/i;

/** Делит тело CREATE TABLE по запятым верхнего уровня (скобки типов не режем). */
function splitTop(body: string) {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body.replace(/--[^\n]*/g, "")) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  return [...out, cur].map((s) => s.trim()).filter(Boolean);
}

function parseColumn(def: string, from: string): Column | null {
  if (COLUMN_SKIP.test(def)) return null;
  const m =
    /^"?(\w+)"?\s+(\w+(?:\s+(?:with(?:out)? time zone|varying|precision))?(?:\s*\([^)]*\))?(?:\[\])?)/i.exec(
      def,
    );
  if (!m) return null;
  const ref = /references\s+([\w.]+)/i.exec(def)?.[1];
  return { name: m[1], type: m[2].toLowerCase(), ref, from };
}

const tableKey = (n: string) => {
  const s = n.replace(/"/g, "").toLowerCase();
  return s.includes(".") ? s : `public.${s}`;
};

export function readSchema(root: string): Table[] {
  const dir = path.join(root, "server/db/migrations");
  if (!fs.existsSync(dir)) return [];
  const tables = new Map<string, Table>();
  for (const file of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const create =
      /((?:--[^\n]*\n)*)\s*create table (?:if not exists )?([\w."]+)\s*\(([\s\S]*?)\n\);/gi;
    for (const m of sql.matchAll(create)) {
      const id = tableKey(m[2]);
      const [schema, name] = id.split(".");
      const note = m[1].replace(/^--\s?/gm, "").trim();
      const columns = splitTop(m[3]).flatMap((d) => parseColumn(d, file) ?? []);
      tables.set(id, { id, schema, name, note, from: file, columns });
    }
    for (const m of sql.matchAll(
      /alter table (?:if exists )?(?:only )?([\w."]+)\s+([\s\S]*?);/gi,
    )) {
      const t = tables.get(tableKey(m[1]));
      if (!t) continue;
      for (const part of splitTop(m[2])) {
        const add = /^add column (?:if not exists )?([\s\S]+)/i.exec(part);
        const drop = /^drop column (?:if exists )?"?(\w+)"?/i.exec(part);
        const col = add && parseColumn(add[1], file);
        if (col) t.columns = [...t.columns.filter((c) => c.name !== col.name), col];
        if (drop) t.columns = t.columns.filter((c) => c.name !== drop[1]);
      }
    }
    for (const m of sql.matchAll(/drop table (?:if exists )?([\w.", ]+?)(?:\s+cascade)?;/gi))
      for (const n of m[1].split(",")) tables.delete(tableKey(n.trim()));
  }
  return [...tables.values()].sort((a, b) => a.id.localeCompare(b.id));
}

// ── Тексты кабинета и сайта: тот же сборщик, что у таблицы текстов ──────────

export type TextRow = {
  id: string;
  sheet: string;
  section: string;
  ru: string;
  en: string;
  where: string;
};

type Raw = {
  id: string;
  sheet: string;
  file: string;
  section: string;
  ru: { text: string; line: number };
  en?: { text: string };
};

export async function readTexts(root: string): Promise<TextRow[]> {
  const url = (f: string) => "file://" + path.join(root, "scripts/texts", f) + `?t=${Date.now()}`;
  const { collect } = (await import(/* @vite-ignore */ url("collect.mjs"))) as {
    collect: () => { rows: Raw[] };
  };
  const { SHEETS, isNoise } = (await import(/* @vite-ignore */ url("sheet.mjs"))) as {
    SHEETS: [string, (r: Raw) => boolean][];
    isNoise: (r: Raw) => boolean;
  };
  return collect()
    .rows.filter((r) => !isNoise(r))
    .map((r) => ({
      id: r.id,
      sheet: SHEETS.find(([, pick]) => pick(r))?.[0] ?? "Прочее",
      section: r.section,
      ru: r.ru.text,
      en: r.en?.text ?? "",
      where: `${r.file}:${r.ru.line}`,
    }));
}

// ── Документы: открытые из репозитория и закрытые из uklad-hub ──────────────

export type Doc = {
  id: string;
  group: string;
  title: string;
  /** md и html читаем текстом, остальное (`file`) отдаём как есть — `/api/raw`. */
  kind: "md" | "html" | "file";
  changed: string;
};

const DOC_EXT = /\.(md|html|pdf|xlsx|csv|txt)$/i;

function walk(dir: string, out: string[] = []) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.name.startsWith(".") || f.name === "node_modules" || f.name === "map") continue;
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out);
    else if (DOC_EXT.test(f.name)) out.push(p);
  }
  return out;
}

/**
 * Корни документов: id = «корень:путь», файл вне корней не отдаём.
 * `mac` — папка сессий Claude Code на Mac (`~/.claude/projects`): из неё берём
 * только заметки памяти (папка memory в каждом проекте). Читается с диска,
 * в git не попадает.
 */
export type Roots = { repo: string; hub: string; mac: string };
type Root = keyof Roots;

/** Заметки памяти сессий на Mac: `<проект>/memory/*.md`. */
function macMemory(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap((p) => {
    const mem = path.join(dir, p, "memory");
    return fs.existsSync(mem)
      ? fs
          .readdirSync(mem)
          .filter((f) => f.endsWith(".md"))
          .map((f) => path.join(mem, f))
      : [];
  });
}

function groupOf(r: Root, dir: string): string {
  if (r === "mac") return `память Mac/${dir.split(path.sep)[0].split("-").slice(-2).join("-")}`;
  if (r === "hub") return `закрытые${dir === "." ? "" : `/${dir}`}`;
  return dir === "." ? "корень" : dir;
}

export function listDocs(roots: Roots): Doc[] {
  const repo = [
    ...["CLAUDE.md", "README.md"]
      .map((f) => path.join(roots.repo, f))
      .filter((f) => fs.existsSync(f)),
    ...walk(path.join(roots.repo, "docs")),
  ].map((f) => ["repo", f] as const);
  const hub = walk(roots.hub).map((f) => ["hub", f] as const);
  const mac = macMemory(roots.mac).map((f) => ["mac", f] as const);
  return [...repo, ...hub, ...mac].map(([r, f]) => {
    const rel = path.relative(roots[r], f);
    const dir = path.dirname(rel);
    const text = /\.(md|html)$/.test(f);
    const top = text ? fs.readFileSync(f, "utf8").slice(0, 2000) : "";
    // Заголовок — первый «# …», у заметки памяти — поле name из шапки.
    const head = /^#\s+(.+)$/m.exec(top)?.[1] || /^name:\s*(.+)$/m.exec(top)?.[1];
    return {
      id: `${r}:${rel}`,
      group: groupOf(r, dir),
      title: head || path.basename(rel),
      kind: f.endsWith(".html") ? "html" : text ? "md" : "file",
      changed: fs.statSync(f).mtime.toISOString().slice(0, 16).replace("T", " "),
    };
  });
}

/** Путь файла документа по id, только внутри своего корня и с разрешённым расширением. */
function docFile(roots: Roots, id: string, ext: RegExp): string | null {
  const [r, ...rest] = id.split(":");
  const base = r === "repo" || r === "hub" || r === "mac" ? roots[r] : undefined;
  if (!base) return null;
  const file = path.resolve(base, rest.join(":"));
  if (!ext.test(file) || !fs.existsSync(file)) return null;
  // Сравниваем настоящие пути: симлинк внутри папки не выведет наружу.
  if (!fs.realpathSync(file).startsWith(fs.realpathSync(base) + path.sep)) return null;
  return file;
}

export function readDoc(roots: Roots, id: string): string | null {
  const file = docFile(roots, id, /\.(md|html)$/);
  return file && fs.readFileSync(file, "utf8");
}

const RAW_TYPE: Record<string, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/plain; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

/** Файл как есть (PDF, таблица, текст) — для предпросмотра во вкладке «Документы». */
export function readRaw(roots: Roots, id: string): { type: string; body: Buffer } | null {
  const file = docFile(roots, id, DOC_EXT);
  const ext = file?.split(".").pop()?.toLowerCase() ?? "";
  return file && RAW_TYPE[ext] ? { type: RAW_TYPE[ext], body: fs.readFileSync(file) } : null;
}

// ── Экспорт: весь пульт одним Markdown-файлом ───────────────────────────────

type ExpNode = {
  id: string;
  title: string;
  parent?: string;
  status?: string;
  note?: string;
  order?: number;
  launch?: string;
};

export function buildExport(
  map: { nodes: ExpNode[] },
  tables: Table[],
  docs: Doc[],
  version: string,
) {
  const kids = new Map<string, ExpNode[]>();
  for (const n of map.nodes) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  const lines = [
    `# Пульт Уклада — выгрузка ${new Date().toISOString().slice(0, 10)}`,
    "",
    `Версия ${version}.`,
    "",
  ];
  lines.push("## Карта", "");
  const walkTree = (id: string, depth: number) => {
    for (const n of (kids.get(id) ?? []).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
      const note = n.note ? ` — ${n.note.replace(/\s+/g, " ")}` : "";
      lines.push(`${"  ".repeat(depth)}- **${n.title}**${n.status ? ` [${n.status}]` : ""}${note}`);
      walkTree(n.id, depth + 1);
    }
  };
  walkTree("root", 0);
  const left = map.nodes.filter((n) => n.launch === "before" && n.status && n.status !== "done");
  lines.push(
    "",
    `## Осталось до запуска: ${left.length}`,
    "",
    ...left.map((n) => `- ${n.title} [${n.status}]`),
  );
  lines.push("", `## Таблицы базы: ${tables.length}`, "");
  for (const t of tables)
    lines.push(
      `- **${t.id}**: ${t.columns.map((c) => c.name + (c.ref ? ` → ${c.ref}` : "")).join(", ")}`,
    );
  lines.push(
    "",
    `## Документы: ${docs.length}`,
    "",
    ...docs.map((d) => `- ${d.title} (${d.id}, ${d.changed})`),
    "",
  );
  return lines.join("\n");
}

/** Документы, где встречается слово (имя таблицы) — для перекрёстных ссылок. */
export function grepDocs(roots: Roots, word: string): Doc[] {
  if (!/^[\w.]{3,64}$/.test(word)) return [];
  const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
  return listDocs(roots).filter((d) => re.test(readDoc(roots, d.id) ?? ""));
}
