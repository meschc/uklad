import type { CodeFacts, StepFacts } from "./codeFacts";
import type { Step } from "./flows/types";
import { DATA, TABLES } from "./flows/values";

/** Слова схемы из фактов кода: кто, сроки, что шаг меняет. */

/** Роли в наборе склада идут по старшинству: последняя с этим правом — самая младшая. */
function whoMay(perm: string, roles: CodeFacts["roles"]): string {
  const able = roles.filter((r) => r.perms.includes(perm)).map((r) => r.name);
  if (!able.length) return "Только владелец";
  const last = able[able.length - 1];
  return able.length === 1 ? `${last}, владелец` : `${last} и выше`;
}

export const permOf = (s: Step, facts: CodeFacts) =>
  s.perm ?? (s.ops ?? []).map((op) => facts.opPerm[op]).find(Boolean);

export function whoOf(s: Step, facts: CodeFacts): string {
  if (s.who) return fill(s.who, facts);
  const perm = permOf(s, facts);
  return perm ? whoMay(perm, facts.roles) : "Не названо";
}

/** `{pull}` → срок из кода. Не нашёлся — «?», чтобы устаревшее было видно. */
export const fill = (text: string, facts: CodeFacts) =>
  text.replace(/\{([a-z]+)\}/g, (_, k: string) => facts.values[k] ?? "?");

export const tableName = (id: string) => TABLES[id] ?? id;
export const dataName = (id: string) => DATA[id] ?? id;

/** Всё, что шаг меняет: списки склада и таблицы базы, без повторов. */
const changesOf = (f?: StepFacts) =>
  f ? [...new Set([...f.data.map(dataName), ...f.writes.map(tableName)])] : [];

const ROOM = 27;
/** Сколько влезло в строку карточки, остальное — «ещё N». */
function fit(items: string[]): string {
  let out = "";
  for (const [i, item] of items.entries()) {
    const next = out ? `${out}, ${item}` : item;
    const rest = items.length - i - 1;
    if (next.length + (rest ? ` +${rest}`.length : 0) > ROOM)
      return out ? `${out} +${items.length - i}` : `${item.slice(0, ROOM - 1)}…`;
    out = next;
  }
  return out;
}

/** Нижняя строка карточки — связи шага, прочитанные из кода. */
export function codeRow(f?: StepFacts): [string, string] {
  if (f?.missing.length) return ["Схема устарела", "Входа в коде нет"];
  const changes = changesOf(f);
  if (changes.length) return ["Меняет", fit(changes)];
  if (f?.reads.length) return ["Читает", fit([...new Set(f.reads.map(tableName))])];
  if (f?.calls.length) return ["В коде", f.calls[0].name];
  return ["В коде", "Отдельного шага нет"];
}

/** Вопрос, который Кирилл вставит в чат: процесс, шаг, дальше его слова. */
export const question = (process: string, s: Step) =>
  `Процесс «${process}», шаг ${s.n ? `${s.n} ` : ""}«${s.title}»: `;
