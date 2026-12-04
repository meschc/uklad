import { useState } from "react";
import { Check, ChevronRight, ShieldCheck, Wrench } from "lucide-react";
import days from "virtual:changelog";
import { Button } from "@/components/ui/button";
import { RELEASES, type Release } from "../../data/roadmap";
import type { ChangeDay, ChangeItem } from "../../lib/changes";
import { shortDate } from "../../lib/date";
import { c, useT } from "../../lib/copy";
import { Reveal } from "../Reveal";

const T = {
  added: c("Добавлено", "Added"),
  changed: c("Изменено", "Changed"),
  removed: c("Убрано", "Removed"),
  security: c("Улучшили безопасность", "Security improvements"),
  more: c("Показать ещё", "Show more"),
  moreItems: c("Ещё {n}", "{n} more"),
  inRussian: c("", "Release notes are in Russian for now."),
};

/** Сколько дней показано до «Показать ещё». */
const PAGE = 8;
/** Сколько пунктов в карточке до «Ещё N»: в 0.9.0 их больше сорока. */
const ITEMS = 8;

/** Дни, в которых есть что показать: у 0.1.0 в CHANGELOG только абзац — она ниже своей карточкой. */
const DAYS: ChangeDay[] = days.filter(
  (d) => d.added.length + d.changed.length + d.removed.length + d.fixed.length + d.security > 0,
);

/**
 * Журнал обновлений — из записей `changes/` и истории до них в `CHANGELOG.md`,
 * разобранных при сборке (`virtual:changelog`, правила — `lib/changes.ts`).
 * Руками здесь ничего не ведут: влили PR с записью — день появился сам.
 * Записи пишутся по-русски, на `/en/` журнал тоже русский с пометкой.
 */
export function RoadmapChangelog() {
  const t = useT();
  const [limit, setLimit] = useState(PAGE);
  const shown = DAYS.slice(0, limit);

  return (
    <div className="mx-auto max-w-3xl">
      {t.lang === "en" && <p className="mb-5 text-sm text-muted-foreground">{t(T.inRussian)}</p>}
      <ol className="flex flex-col gap-5">
        {shown.map((day, index) => (
          <Reveal key={day.date} delay={Math.min(index, 4) * 70} as="li">
            <DayCard day={day} />
          </Reveal>
        ))}
        {limit >= DAYS.length &&
          RELEASES.map((release) => (
            <li key={release.version}>
              <ReleaseCard release={release} />
            </li>
          ))}
      </ol>
      {limit < DAYS.length && (
        <div className="mt-6 flex justify-center">
          <Button variant="outline" size="lg" onClick={() => setLimit(limit + PAGE)}>
            {t(T.more)}
          </Button>
        </div>
      )}
    </div>
  );
}

/** День как полдень UTC: «2026-11-29» — это день, а не момент, западнее Гринвича полночь съехала бы. */
const noon = (date: string) => Date.parse(`${date}T12:00:00Z`);

function CardHead({ badge, title, date }: { badge: string | null; title: string; date?: string }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      {badge && (
        <span className="rounded-full border border-primary/40 px-2.5 py-0.5 text-xs font-bold tabular-nums tracking-wide text-primary">
          {badge}
        </span>
      )}
      <h3 className="font-display text-lg font-heading tracking-tight">{title}</h3>
      {date && (
        <time dateTime={date} className="ml-auto text-xs tabular-nums text-muted-foreground">
          {shortDate(t.lang, noon(date))}
        </time>
      )}
    </div>
  );
}

function DayCard({ day }: { day: ChangeDay }) {
  const t = useT();
  const [all, setAll] = useState(false);
  // Один номер на день — последний: снаружи день читается как один выпуск
  // (Кирилл 04.12), хотя версия растёт с каждым PR.
  const badge = day.versions?.to ?? null;
  const groups = [
    { label: T.added, items: day.added },
    { label: T.changed, items: day.changed },
    { label: T.removed, items: day.removed },
  ].filter((g) => g.items.length > 0);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  // Сколько ещё можно показать в каждой группе, пока карточка свёрнута.
  let room = all ? Infinity : ITEMS;
  const fixedLabel = t.plural(
    day.fixed.length,
    ["Исправили {n} ошибку", "Исправили {n} ошибки", "Исправили {n} ошибок"],
    ["Fixed {n} bug", "Fixed {n} bugs"],
  );

  return (
    <article className="r-window border border-border bg-card/60 p-5 sm:p-6">
      <CardHead
        badge={badge}
        title={new Date(noon(day.date)).toLocaleDateString(t.lang === "ru" ? "ru-RU" : "en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
      />

      {groups.map((g) => {
        const items = g.items.slice(0, Math.max(0, room));
        room -= items.length;
        if (items.length === 0) return null;
        return (
          <section key={g.label.ru} className="mt-4">
            <h4 className="text-xs font-heading uppercase tracking-wide text-muted-foreground">
              {t(g.label)}
            </h4>
            <ul className="mt-2 flex flex-col gap-2">
              {items.map((item, i) => (
                <Item key={`${item.title}-${i}`} item={item} />
              ))}
            </ul>
          </section>
        );
      })}
      {!all && total > ITEMS && (
        <Button variant="outline" size="sm" className="mt-3" onClick={() => setAll(true)}>
          {t(T.moreItems, { n: total - ITEMS })}
        </Button>
      )}

      {(day.fixed.length > 0 || day.security > 0) && (
        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 text-sm">
          {day.fixed.length > 0 && (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 text-muted-foreground hover:text-foreground">
                <Wrench className="size-3.5 shrink-0" />
                <span>{fixedLabel.replace("{n}", String(day.fixed.length))}</span>
                <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
              </summary>
              <ul className="mt-2 flex flex-col gap-1.5 pl-6 text-muted-foreground">
                {day.fixed.map((item, i) => (
                  <li key={`${item.title}-${i}`}>{item.title}</li>
                ))}
              </ul>
            </details>
          )}
          {day.security > 0 && (
            <p className="flex items-center gap-2.5 text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0" />
              {t(T.security)}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

/** Пункт: заголовок строкой, подробности — по нажатию. */
function Item({ item }: { item: ChangeItem }) {
  const line = (
    <>
      <Check className="mt-1 size-3.5 shrink-0 text-primary" strokeWidth={3} />
      <span className="text-foreground">{item.title}</span>
    </>
  );
  if (!item.body) return <li className="flex gap-2.5 text-sm leading-relaxed">{line}</li>;
  return (
    <li className="text-sm leading-relaxed">
      <details className="group">
        <summary className="flex cursor-pointer list-none gap-2.5">
          {line}
          <ChevronRight className="mt-1 size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        </summary>
        <p className="mt-1 pl-6 text-muted-foreground">{item.body}</p>
      </details>
    </li>
  );
}

/** Первый выпуск: в CHANGELOG у него только абзац, пункты — в `RELEASES`. */
function ReleaseCard({ release }: { release: Release }) {
  const t = useT();
  return (
    <article className="r-window border border-border bg-card/60 p-5 sm:p-6">
      <CardHead badge={release.version} title={t(release.title)} date={release.date} />
      <ul className="mt-4 flex flex-col gap-2.5">
        {release.highlights.map((highlight) => (
          <li key={highlight.ru} className="flex gap-2.5 text-sm leading-relaxed">
            <Check className="mt-0.5 size-3.5 shrink-0 text-primary" strokeWidth={3} />
            <span className="text-foreground">{t(highlight)}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}
