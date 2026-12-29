import { c, useT } from "../../lib/copy";
import { COLOR_GROUPS, TYPE_SCALE, swatch } from "./dsTokens";
import { DsBlock } from "./DsBlock";
import { DsControls } from "./DsControls";

/**
 * Дизайн-система Уклада — страница сайта /ds (Кирилл 29.12: «ДС — отдельной
 * страницей на нашем сайте», старый артефакт claude.ai не ведём).
 *
 * Всё на странице живое: цвета — переменные `src/index.css`, контролы —
 * компоненты `src/components/ui/`. Поэтому страница не устаревает: правка
 * токена или примитива видна здесь сразу. В поиск страница не попадает
 * (`noindex`, нет в карте сайта) — это справочник для своих.
 */
const DOCS = "https://github.com/meschc/uklad/blob/main/docs/design/DESIGN-SYSTEM.md";

const T = {
  caption: c("Дизайн-система", "Design system"),
  title: c("Как выглядит Уклад", "How Uklad looks"),
  lead: c(
    "Одна система на сайт и кабинет. Цвета и контролы ниже — те же, что в коде, поэтому страница всегда совпадает с продуктом.",
    "One system for the site and the cabinet. The colours and controls below come straight from the code, so this page always matches the product.",
  ),
  docs: c("Правила подробно — на GitHub", "Full rules on GitHub"),
  colors: c("Цвет", "Colour"),
  colorsNote: c(
    "Палитра одна на светлую и тёмную тему. Цвет выбирают по смыслу, а не по вкусу: синий — действие, зелёный — готово, жёлтый — ждёт, красный — ошибка.",
    "One palette for light and dark themes. Colour follows meaning, not taste: blue is action, green is done, yellow is waiting, red is an error.",
  ),
  type: c("Шрифт", "Type"),
  typeNote: c(
    "Medeo Sans и в тексте, и в заголовках; заголовки отличает вес. Цифры в таблицах — моноширинные.",
    "Medeo Sans for both text and headings; headings differ by weight. Numbers in tables are tabular.",
  ),
  sample: c("Склад видно насквозь", "A warehouse you can see through"),
};

export function DsScreen() {
  const t = useT();
  return (
    <div className="mx-auto max-w-[1280px] px-5 pb-24 pt-12 sm:px-10 sm:pt-16">
      <p className="text-sm text-muted-foreground">{t(T.caption)}</p>
      <h1 className="mt-2 text-4xl font-heading tracking-[-0.03em]">{t(T.title)}</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t(T.lead)}</p>
      <a
        href={DOCS}
        className="mt-4 inline-block text-sm font-medium text-primary transition-opacity hover:opacity-75"
      >
        {t(T.docs)}
      </a>

      <div className="mt-12">
        <DsBlock title={t(T.colors)} note={t(T.colorsNote)}>
          <div className="flex flex-col gap-8">
            {COLOR_GROUPS.map((g) => (
              <div key={g.title.ru}>
                <h3 className="text-sm font-medium">{t(g.title)}</h3>
                <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {g.tokens.map((tok) => (
                    <li key={tok.name} className="flex items-center gap-3">
                      <span
                        className="size-10 shrink-0 rounded-lg border border-frame"
                        style={{ background: swatch(tok) }}
                      />
                      <span className="min-w-0">
                        <span className="block font-mono text-xs">{tok.name}</span>
                        <span className="block text-sm text-muted-foreground">{t(tok.role)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </DsBlock>

        <DsBlock title={t(T.type)} note={t(T.typeNote)}>
          <ul className="flex flex-col gap-3">
            {TYPE_SCALE.map((s) => (
              <li key={s.cls} className="flex items-baseline gap-6">
                <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                  {s.size}
                </span>
                <span className={s.cls}>{t(T.sample)}</span>
              </li>
            ))}
          </ul>
        </DsBlock>

        <DsControls />
      </div>
    </div>
  );
}
