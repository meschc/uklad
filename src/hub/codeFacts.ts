import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { readSchema } from "./api";

/**
 * Что шаг процесса делает на самом деле: читается из кода на каждый запрос
 * (Кирилл 28.12: схема — отражение кода, а не рисунок). Шаг называет только
 * вход — операцию стола, адрес API или функцию; что она вызывает, какие
 * таблицы и данные трогает и кому разрешена, находим здесь. Новая функция
 * внутри шага появляется на схеме сама.
 */

const CABINET = "server/api/src/cabinet";
const MIGRATIONS = "server/db/migrations";

/** Обвязка любого запроса: сессия, разбор тела, ответ. К смыслу шага не относится. */
const PLUMBING = new Set(
  "send readJson tx withSession withDesk resolve readUpTo readLimited isObject list isId optText cookieValue tokenHash deskHash noteFailure audit handle run guarded note".split(
    " ",
  ),
);
/**
 * Склад и загрузка кабинета, права по складу, журнал: одинаковы у всех команд и
 * заслонили бы сам шаг. Заходим в них, только если шаг назвал их входом.
 */
const PLUMBING_FILES = new Set(
  "records warehouses viewWrite viewer viewerPlace snapshot managerScope deskPlace deskCache audit password secretBox"
    .split(" ")
    .map((f) => `${CABINET}/${f}.js`),
);
/** Глубже этого — детали, а не связи шага. Таблицы собираем с любой глубины. */
const DEPTH = 2;
/** Кто вошёл и чья компания: спрашивает каждый запрос. */
const PLUMBING_TABLES = new Set(["auth.sessions", "uklad.permissions", "uklad.audit_log"]);

type Fn = { name: string; file: string; line: number; note: string; body: ts.Node };
type Parsed = {
  at: number;
  fns: Map<string, Fn>;
  imports: Map<string, { file: string; name: string }>;
  routes: Map<string, string>;
  text: string;
  source: ts.SourceFile;
};

const cache = new Map<string, Parsed>();

/** Первая фраза комментария над функцией: ею функция и подписана в хабе. */
function noteOf(node: ts.Node, text: string): string {
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  const last = ranges[ranges.length - 1];
  if (!last || !text.startsWith("/**", last.pos)) return "";
  const plain = text
    .slice(last.pos + 3, last.end - 2)
    .replace(/^\s*\* ?/gm, "")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return /^.*?[.:;](?=\s|$)/.exec(plain)?.[0].replace(/[.:;]$/, "") ?? plain;
}

function parse(root: string, file: string): Parsed | null {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return null;
  const at = fs.statSync(full).mtimeMs;
  const known = cache.get(full);
  if (known?.at === at) return known;
  const text = fs.readFileSync(full, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: Parsed = {
    at,
    fns: new Map(),
    imports: new Map(),
    routes: new Map(),
    text,
    source,
  };
  const add = (name: string, node: ts.Node, body: ts.Node) => {
    if (out.fns.has(name)) return;
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    out.fns.set(name, { name, file, line, note: noteOf(node, text), body });
  };
  const walk = (n: ts.Node) => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body) add(n.name.text, n, n.body);
    if ((ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) && n.name)
      add(n.name.text, n, n);
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const init = n.initializer;
      if (ts.isIdentifier(n.name) && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)))
        add(n.name.text, n.parent.parent, init.body);
      // const { a, b } = require("./x")
      if (
        ts.isObjectBindingPattern(n.name) &&
        ts.isCallExpression(init) &&
        init.expression.getText() === "require" &&
        ts.isStringLiteral(init.arguments[0]) &&
        init.arguments[0].text.startsWith(".")
      ) {
        const base = path.posix.join(path.posix.dirname(file), init.arguments[0].text);
        const target = [base, `${base}.js`].find((f) => /\.js$/.test(f))!;
        for (const e of n.name.elements)
          if (ts.isIdentifier(e.name))
            out.imports.set(e.name.text, {
              file: target,
              name: e.propertyName?.getText() ?? e.name.text,
            });
      }
    }
    // Метод объекта: действия стора кабинета.
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && ts.isArrowFunction(n.initializer))
      add(n.name.text, n, n.initializer.body);
    // "POST /api/…": handler — имя функции или стрелка прямо на месте
    if (
      ts.isPropertyAssignment(n) &&
      ts.isStringLiteral(n.name) &&
      /^([A-Z]+ )?\/api\//.test(n.name.text)
    ) {
      const route = n.name.text.replace(/^\//, "POST /");
      const isNamed = ts.isIdentifier(n.initializer);
      if (!isNamed) add(route, n, n.initializer);
      out.routes.set(route, isNamed ? n.initializer.getText() : route);
    }
    // if (p === "/api/…" && req.method === "POST") await handler(…)
    if (ts.isIfStatement(n)) {
      const m = /=== "(\/api\/[^"]+)" && req\.method === "(\w+)"$/.exec(n.expression.getText());
      const call = /^(?:return )?await (\w+)\(/.exec(n.thenStatement.getText());
      if (m && call) out.routes.set(`${m[2]} ${m[1]}`, call[1]);
    }
    ts.forEachChild(n, walk);
  };
  walk(source);
  cache.set(full, out);
  return out;
}

const short = (file: string) => file.replace(`${CABINET}/`, "");
const long = (file: string) => (file.includes("/") ? file : `${CABINET}/${file}`);

// ── Функции базы: живой считается последняя миграция, где она описана ───────

type SqlFn = { name: string; file: string; note: string; body: string };
let sqlCache: { key: string; fns: Map<string, SqlFn> } | null = null;

function sqlFns(root: string): Map<string, SqlFn> {
  const dir = path.join(root, MIGRATIONS);
  if (!fs.existsSync(dir)) return new Map();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const key = files.map((f) => fs.statSync(path.join(dir, f)).mtimeMs).join();
  if (sqlCache?.key === key) return sqlCache.fns;
  const fns = new Map<string, SqlFn>();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const re =
      /((?:^--[^\n]*\n)*)^CREATE (?:OR REPLACE )?FUNCTION ([\w.]+)\s*\([\s\S]*?AS (\$\w*\$)([\s\S]*?)\3/gim;
    for (const m of sql.matchAll(re)) {
      const note = m[1]
        .replace(/^--\s?/gm, "")
        .replace(/\s+/g, " ")
        .trim();
      fns.set(m[2], {
        name: m[2],
        file: `${MIGRATIONS}/${file}`,
        note: /^.*?[.:](?=\s|$)/.exec(note)?.[0].replace(/[.:]$/, "") ?? note,
        body: m[4].replace(/--[^\n]*/g, ""),
      });
    }
  }
  sqlCache = { key, fns };
  return fns;
}

// ── Обход вызовов от входа шага ─────────────────────────────────────────────

export type Call = { name: string; note: string; file: string; line?: number };
export type StepFacts = {
  /** Входы шага, которых в коде больше нет: схема устарела. */
  missing: string[];
  calls: Call[];
  reads: string[];
  writes: string[];
  /** Данные склада, которые шаг меняет (заявки, тара, спорное). */
  data: string[];
};

const WRITE = /\b(?:insert\s+into|update|delete\s+from)\s+(?:only\s+)?((?:uklad|auth)\.\w+)/gi;
const READ = /\b(?:from|join)\s+((?:uklad|auth)\.\w+)(?!\w*\s*\()/gi;
const SQL_CALL = /\b((?:uklad|auth)\.\w+)\s*\(/g;

function collect(root: string, entries: string[], tables: Set<string>, domains: Set<string>) {
  const facts: StepFacts = { missing: [], calls: [], reads: [], writes: [], data: [] };
  const [reads, writes, data] = [new Set<string>(), new Set<string>(), new Set<string>()];
  const seen = new Set<string>();
  const sql = sqlFns(root);

  const readSql = (text: string, depth: number) => {
    for (const m of text.matchAll(WRITE)) if (tables.has(m[1])) writes.add(m[1]);
    for (const m of text.matchAll(READ)) if (tables.has(m[1])) reads.add(m[1]);
    for (const m of text.matchAll(SQL_CALL)) visitSql(m[1], depth + 1);
  };
  const visitSql = (name: string, depth: number) => {
    const fn = sql.get(name);
    if (!fn || seen.has(name)) return;
    seen.add(name);
    if (depth <= DEPTH && !/current_|session|actor_|uuid/.test(name))
      facts.calls.push({ name, note: fn.note, file: fn.file });
    readSql(fn.body, depth);
  };
  const visit = (file: string, name: string, depth: number): boolean => {
    const isEntry = depth === 0;
    const src = parse(root, file);
    if (!src) return false;
    const fn = src.fns.get(name);
    if (!fn) {
      const from = src.imports.get(name);
      return from ? visit(from.file, from.name, depth) : false;
    }
    const key = `${file}#${name}`;
    if (seen.has(key)) return true;
    if (!isEntry && (PLUMBING.has(name) || PLUMBING_FILES.has(file))) return true;
    seen.add(key);
    // Мелкие помощники без комментария в список не попадают, но обходятся.
    if (isEntry || (fn.note && depth <= DEPTH))
      facts.calls.push({ name, note: fn.note, file: fn.file, line: fn.line });
    const walk = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression))
        visit(file, n.expression.text, depth + 1);
      // Функция, переданная по имени: list.map(toRow), run(req, res, parse, …).
      if (ts.isCallExpression(n))
        for (const a of n.arguments) if (ts.isIdentifier(a)) visit(file, a.text, depth + 1);
      if (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) readSql(n.getText(), depth);
      // Новые данные складываются так: { ...data, boxes, disputes: […] }.
      if (ts.isObjectLiteralExpression(n) && n.properties.some((p) => ts.isSpreadAssignment(p)))
        for (const p of n.properties)
          if (p.name && ts.isIdentifier(p.name) && domains.has(p.name.text)) data.add(p.name.text);
      ts.forEachChild(n, walk);
    };
    walk(fn.body);
    return true;
  };

  for (const e of entries) {
    if (e.startsWith("sql:")) {
      if (sql.has(e.slice(4))) visitSql(e.slice(4), 0);
      else facts.missing.push(e);
      continue;
    }
    const [file, name] = e.split("#");
    if (!visit(long(file), name, 0)) facts.missing.push(e);
  }
  for (const t of PLUMBING_TABLES) [reads, writes].forEach((s) => s.delete(t));
  facts.writes = [...writes].sort();
  facts.reads = [...reads].filter((t) => !writes.has(t)).sort();
  facts.data = [...data].sort();
  facts.calls = facts.calls.map((c) => ({ ...c, file: short(c.file) }));
  return facts;
}

// ── Операции стола, адреса API, права и сроки ───────────────────────────────

/** Наборы и карты `deskOps.js`: `new Set([...])`, `new Map([...])` с разворотом друг друга. */
function deskOps(root: string) {
  const src = parse(root, `${CABINET}/deskOps.js`);
  const perms = parse(root, `${CABINET}/deskPerms.js`);
  const texts = new Map<string, string>();
  for (const p of [perms, src])
    for (const m of p?.text.matchAll(/const (\w+) = "([\w.]+)"/g) ?? []) texts.set(m[1], m[2]);
  const sets = new Map<string, string[]>();
  const perm = new Map<string, string>();
  const handler = new Map<string, string>();
  const names = (n: ts.Expression): string[] => {
    if (ts.isStringLiteral(n)) return [n.text];
    if (ts.isSpreadElement(n)) return sets.get(n.expression.getText()) ?? [];
    return [];
  };
  src?.source.forEachChild(function walk(n) {
    if (
      ts.isVariableDeclaration(n) &&
      n.initializer &&
      ts.isNewExpression(n.initializer) &&
      n.initializer.arguments?.[0] &&
      ts.isArrayLiteralExpression(n.initializer.arguments[0])
    ) {
      const items = [...n.initializer.arguments[0].elements];
      const name = n.name.getText();
      if (n.initializer.expression.getText() === "Set") sets.set(name, items.flatMap(names));
      else
        for (const item of items) {
          if (ts.isArrayLiteralExpression(item)) {
            const [k, v] = item.elements;
            if (!ts.isStringLiteral(k)) continue;
            if (name === "OP_PERM")
              perm.set(k.text, ts.isStringLiteral(v) ? v.text : (texts.get(v.getText()) ?? ""));
            if (name === "WORK") handler.set(k.text, v.getText());
          } else if (name === "OP_PERM") {
            // ...[...PACK_KINDS].map((k) => [k, "packing.do"])
            const m = /\[\.\.\.(\w+)\]\.map\(\(k\) => \[k, "?([\w.]+)"?\]\)/.exec(item.getText());
            if (m) for (const k of sets.get(m[1]) ?? []) perm.set(k, texts.get(m[2]) ?? m[2]);
          }
        }
    }
    ts.forEachChild(n, walk);
  });
  return { kinds: sets.get("KINDS") ?? [], perm, handler };
}

function routes(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const dir = path.join(root, CABINET);
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js")))
    for (const [route, fn] of parse(root, `${CABINET}/${f}`)?.routes ?? [])
      if (!out.has(route)) out.set(route, `${f}#${fn}`);
  return out;
}

/** Роли склада и их права: набор, который получает каждый новый склад. */
function roles(root: string) {
  const body = sqlFns(root).get("uklad.create_warehouse_roles")?.body ?? "";
  return [...body.matchAll(/NEW\.org_id, '([^']+)', ARRAY\[([^\]]+)\]/g)].map((m) => ({
    name: m[1],
    perms: [...m[2].matchAll(/'([\w.]+)'/g)].map((p) => p[1]),
  }));
}

const UNITS: [number, [string, string, string]][] = [
  [86_400_000, ["день", "дня", "дней"]],
  [3_600_000, ["час", "часа", "часов"]],
  [60_000, ["минута", "минуты", "минут"]],
  [1000, ["секунда", "секунды", "секунд"]],
];
const count = (n: number, [one, few, many]: [string, string, string]) => {
  const [d, h] = [n % 10, n % 100];
  const word = d === 1 && h !== 11 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many;
  return `${n} ${word}`;
};
const span = (ms: number) => {
  const [size, words] = UNITS.find(([u]) => ms >= u && ms % u === 0) ?? UNITS[3];
  return count(ms / size, words);
};
const WORDS: Record<string, [string, string, string]> = {
  days: UNITS[0][1],
  hours: UNITS[1][1],
  seconds: UNITS[3][1],
  months: ["месяц", "месяца", "месяцев"],
};

/**
 * Срок или лимит из кода: `auth.js#CODE_TTL_MS`, `sql:auth.purge#days`.
 * Число считаем сами (`15 * 60_000`), код не выполняем.
 */
function valueOf(root: string, ref: string): string | null {
  if (ref.startsWith("sql:")) {
    const [name, unit] = ref.slice(4).split("#");
    const m = new RegExp(`interval '(\\d+) ${unit}'`).exec(sqlFns(root).get(name)?.body ?? "");
    return m && count(Number(m[1]), WORDS[unit]);
  }
  const [file, name] = ref.split("#");
  const raw = new RegExp(`const ${name} = ([^;]+);`).exec(parse(root, long(file))?.text ?? "")?.[1];
  if (!raw) return null;
  const quoted = /^"(\d+) (\w+)"$/.exec(raw);
  if (quoted) return count(Number(quoted[1]), WORDS[quoted[2]]);
  if (!/^[\d_.e* ]+$/.test(raw)) return null;
  const n = raw.split("*").reduce((a, x) => a * Number(x.replace(/_/g, "").trim()), 1);
  if (name.endsWith("_MS")) return span(n);
  if (name.endsWith("_DAYS")) return count(n, WORDS.days);
  if (name.endsWith("_MONTHS")) return count(n, WORDS.months);
  return String(n);
}

export type ProcessInput = {
  id: string;
  steps: { id: string; ops?: string[]; api?: string[]; code?: string[] }[];
};
export type CodeFacts = {
  steps: Record<string, StepFacts>;
  roles: { name: string; perms: string[] }[];
  opPerm: Record<string, string>;
  values: Record<string, string | null>;
  /** Операции столов и команды API, которых нет ни на одной схеме. */
  loose: string[];
  /** Подписи таблиц из миграций. */
  tables: Record<string, string>;
};

export function readFacts(
  root: string,
  processes: ProcessInput[],
  values: Record<string, string>,
  domains: string[],
  skip: string[],
): CodeFacts {
  const schema = readSchema(root);
  const tables = new Set(schema.map((t) => t.id));
  const known = new Set(domains);
  const ops = deskOps(root);
  const api = routes(root);
  const used = new Set<string>();
  const steps: CodeFacts["steps"] = {};
  for (const p of processes)
    for (const s of p.steps) {
      const entries = [...(s.code ?? [])];
      const gone: string[] = [];
      for (const op of s.ops ?? []) {
        used.add(op);
        if (!ops.kinds.includes(op)) gone.push(op);
        else if (ops.handler.has(op)) entries.push(`deskOps.js#${ops.handler.get(op)}`);
      }
      for (const route of s.api ?? []) {
        used.add(route);
        const entry = api.get(route);
        if (entry) entries.push(entry);
        else gone.push(route);
      }
      const facts = collect(root, entries, tables, known);
      steps[`${p.id}/${s.id}`] = { ...facts, missing: [...gone, ...facts.missing] };
    }
  const all = [...ops.kinds, ...[...api.keys()].filter((r) => !r.startsWith("GET "))];
  return {
    steps,
    roles: roles(root),
    opPerm: Object.fromEntries(ops.perm),
    values: Object.fromEntries(Object.entries(values).map(([k, ref]) => [k, valueOf(root, ref)])),
    loose: all.filter((x) => !used.has(x) && !skip.some((s) => x === s || x.startsWith(`${s}/`))),
    tables: Object.fromEntries(
      schema.map((t) => [t.id, t.note.split(/(?<=[.:])\s|\n/)[0].replace(/[.:]$/, "")]),
    ),
  };
}

export type FieldNote = { name: string; note: string };
/** Поля записи из её описания в коде: имя и первая фраза комментария. */
export function fieldNotes(root: string, ref: string): FieldNote[] {
  const [file, name] = ref.split("#");
  const src = parse(root, file);
  const node = src?.fns.get(name)?.body;
  if (!src || !node || !ts.isInterfaceDeclaration(node)) return [];
  return node.members.flatMap((m) =>
    m.name ? [{ name: m.name.getText(), note: noteOf(m, src.text) }] : [],
  );
}
