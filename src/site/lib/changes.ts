/**
 * Журнал обновлений для витрины — из тех же записей `changes/`, из которых
 * собираются версия продукта и релизы на GitHub (`scripts/release.mjs`).
 * Второго списка обновлений нет: влили PR с записью — пункт появился на
 * странице при следующей выкладке, руками ничего не переносят.
 *
 * Здесь только чистые правила: разбор записи и сведение записей по дням.
 * Тексты файлов и время вливания приходят снаружи (`RoadmapChangelog`).
 */

/** Разделы записи — те же, что проверяет `scripts/release.mjs`. */
type ChangeSection = "Добавлено" | "Изменено" | "Исправлено" | "Убрано" | "Безопасность";

const SECTIONS: readonly string[] = [
  "Добавлено",
  "Изменено",
  "Исправлено",
  "Убрано",
  "Безопасность",
];

/** Один пункт записи: короткий заголовок и, если есть, подробности. */
export interface ChangeItem {
  title: string;
  body: string;
}

interface ParsedEntry {
  section: ChangeSection;
  items: ChangeItem[];
}

/** Файл записи: имя (`2026-11-21-bank-po-bik.md`) и текст. */
export interface ChangeFile {
  name: string;
  text: string;
}

/**
 * Время вливания каждой записи из истории git, секунды Unix, по имени файла.
 * `null` — истории нет (сборка в Docker, неполный клон): тогда день берётся из
 * имени файла, а номера версий не показываются, чтобы не показать неверные.
 */
export type MergedAt = Record<string, number> | null;

export interface ChangeDay {
  /** День по Москве, `YYYY-MM-DD`. */
  date: string;
  /** Версии, вышедшие в этот день; `null` — без истории git их не знаем. */
  versions: { from: string; to: string } | null;
  added: ChangeItem[];
  changed: ChangeItem[];
  removed: ChangeItem[];
  /** Исправления на странице свёрнуты в одну строку, но открываются. */
  fixed: ChangeItem[];
  /**
   * Сколько правок безопасности. Текст не показываем (Кирилл 04.12): незачем
   * расписывать публично, какую дыру закрыли.
   */
  security: number;
}

/** Заголовок пункта без жирного — текст до двоеточия, если оно близко к началу. */
const TITLE_MAX = 90;

function splitItem(raw: string): ChangeItem {
  const text = raw.replace(/\s+/g, " ").trim();
  const bold = text.match(/^\*\*(.+?)\*\*[:.]?\s*(.*)$/);
  if (bold) return { title: bold[1].replace(/[:.]$/, "").trim(), body: bold[2].trim() };
  const colon = text.indexOf(": ");
  if (colon > 0 && colon <= TITLE_MAX) {
    return { title: text.slice(0, colon), body: text.slice(colon + 2) };
  }
  return { title: text, body: "" };
}

/**
 * Разбор записи. Форму держит CI (`release.mjs check`), но страница не должна
 * падать от записи, которую проверка ещё не знала: неизвестный раздел и текст
 * до первого раздела молча пропускаются.
 */
export function parseEntry(text: string): ParsedEntry[] {
  const out: ParsedEntry[] = [];
  let current: ParsedEntry | null = null;
  let item: string[] | null = null;
  const flush = () => {
    if (current && item) current.items.push(splitItem(item.join(" ")));
    item = null;
  };
  for (const line of text.split("\n")) {
    const heading = line.match(/^###\s+(.+)$/);
    if (heading) {
      flush();
      const name = heading[1].trim();
      current = SECTIONS.includes(name) ? { section: name as ChangeSection, items: [] } : null;
      if (current) out.push(current);
    } else if (line.startsWith("- ")) {
      flush();
      item = [line.slice(2)];
    } else if (item && line.trim() !== "") {
      item.push(line.trim());
    }
  }
  flush();
  return out.filter((e) => e.items.length > 0);
}

/** Москва без перехода на летнее время с 2014 года: UTC+3. */
const MSK_OFFSET = 3 * 3600;

export function moscowDay(unixSeconds: number): string {
  return new Date((unixSeconds + MSK_OFFSET) * 1000).toISOString().slice(0, 10);
}

/** `2026-11-21-bank-po-bik.md` → `2026-11-21`; без даты в имени — `null`. */
function dayFromName(name: string): string | null {
  return name.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
}

/** Выпуск из `CHANGELOG.md` — история до 0.9.14, когда записи в `changes/` ещё не клали. */
export interface LegacyRelease {
  version: string;
  date: string;
  text: string;
}

/**
 * Разделы `## [0.9.9] — 2026-11-20` из `CHANGELOG.md`. Абзацы без пунктов
 * (вступление к выпуску) не попадают: на странице только пункты.
 */
export function parseChangelog(text: string): LegacyRelease[] {
  const out: LegacyRelease[] = [];
  let current: LegacyRelease | null = null;
  for (const line of text.split("\n")) {
    const head = line.match(/^## \[(\d+\.\d+\.\d+)\]\s+—\s+(\d{4}-\d{2}-\d{2})/);
    if (head) {
      current = { version: head[1], date: head[2], text: "" };
      out.push(current);
    } else if (/^\[[^\]]+\]: /.test(line)) {
      current = null;
    } else if (current) {
      current.text += `${line}\n`;
    }
  }
  return out;
}

const patchOf = (v: string) => v.split(".").map(Number);
function compareVersions(a: string, b: string): number {
  const [x, y] = [patchOf(a), patchOf(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

function widen(day: ChangeDay, version: string) {
  const v = day.versions;
  day.versions = {
    from: v && compareVersions(v.from, version) < 0 ? v.from : version,
    to: v && compareVersions(v.to, version) > 0 ? v.to : version,
  };
}

function versionAt(base: string, count: number): string {
  const [major, minor, patch] = base.split(".").map(Number);
  return `${major}.${minor}.${patch + count}`;
}

function emptyDay(date: string): ChangeDay {
  return { date, versions: null, added: [], changed: [], removed: [], fixed: [], security: 0 };
}

function addEntry(day: ChangeDay, text: string) {
  for (const { section, items } of parseEntry(text)) {
    if (section === "Добавлено") day.added.push(...items);
    else if (section === "Изменено") day.changed.push(...items);
    else if (section === "Убрано") day.removed.push(...items);
    else if (section === "Исправлено") day.fixed.push(...items);
    else day.security += items.length;
  }
}

/**
 * Записи по дням, свежие сверху. Порядок и номер версии — по истории
 * вливаний, а не по имени файла: имя пишут при создании ветки, и PR, начатый
 * раньше, нередко вливается позже (на 04.12 так у большинства записей).
 * Версия записи — база плюс её место в очереди вливаний: тот же счёт, что у
 * `release.mjs`. Запись, которой нет в истории (ещё не закоммичена), — самая
 * новая. Выпуски из `CHANGELOG.md` встают в свои дни со своими номерами.
 */
export function groupByDay(
  files: readonly ChangeFile[],
  mergedAt: MergedAt,
  base: string,
  legacy: readonly LegacyRelease[] = [],
): ChangeDay[] {
  const latest = mergedAt ? Math.max(0, ...Object.values(mergedAt)) + 1 : 0;
  const ordered = files
    .map((f) => ({ ...f, at: mergedAt ? (mergedAt[f.name] ?? latest) : 0 }))
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));

  const days = new Map<string, ChangeDay>();
  ordered.forEach((file, index) => {
    const date = mergedAt ? moscowDay(file.at) : dayFromName(file.name);
    if (!date) return;
    const day = days.get(date) ?? emptyDay(date);
    days.set(date, day);
    if (mergedAt) widen(day, versionAt(base, index + 1));
    addEntry(day, file.text);
  });
  for (const release of legacy) {
    const day = days.get(release.date) ?? emptyDay(release.date);
    days.set(release.date, day);
    widen(day, release.version);
    addEntry(day, release.text);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}
