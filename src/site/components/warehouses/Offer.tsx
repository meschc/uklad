import { cn } from "@/lib/utils";
import { Reveal } from "../Reveal";
import { ru, useT, type Copy } from "../../lib/copy";
import { href } from "../../lib/route";
import { Plus } from "lucide-react";
import { OFFER, chatHours, monthsRu } from "../../data/offer";
import { STATUS_LABELS, STATUS_ORDER } from "../../data/roadmap";
import { ROADMAP_ITEMS } from "../../data/roadmapItems";
import { STATUS_TONE } from "../roadmap/roadmapColors";

const T = {
  title: ru("Система, настроенная под ваш склад"),
  sub: ru("Условия тестового периода для первых складов."),
  roadmapTitle: ru("Открытая дорожная карта"),
  roadmapBody: ru(
    "Что обсуждаем, планируем, делаем и что уже готово, видно на одной странице. Ваши идеи попадают туда же.",
  ),
  roadmapLink: ru("Дорожная карта →"),
  yours: ru("Ваша функция"),
  yoursHint: ru("Предложить идею"),
};

/** Условия, которые склад сравнивает первыми, — крупным числом. */
const NUMBERS: { value: string; unit: Copy; body: Copy }[] = [
  {
    value: String(OFFER.freeMonths),
    unit: ru(`${monthsRu(OFFER.freeMonths).split("\u00a0")[1]} бесплатно`),
    body: ru("Отсчёт идёт с момента загрузки первых товаров, а не с даты заявки."),
  },
  {
    value: String(OFFER.newFeatures),
    unit: ru("новые функции под ваш склад"),
    body: ru(
      "Новое поле в карточке товара, отчёт в вашей форме или свой бланк накладной. Каждая становится частью системы для всех.",
    ),
  },
  {
    value: String(OFFER.featureDays),
    unit: ru("рабочих дней на функцию"),
    body: ru("Критичные ошибки исправляем сразу."),
  },
  {
    value: chatHours,
    unit: ru("поддержка в рабочие дни"),
    body: ru("По почте и из кабинета, по московскому времени."),
  },
];

/**
 * Колонки — те же четыре, что на доске /roadmap, в том же порядке и с теми же
 * метками (Кирилл 31 окт). Пункты берутся с доски, а не пишутся здесь
 * отдельно: иначе блок разойдётся с картой на первой же правке.
 *
 * Какие именно — решает отметка `landing` у пункта, а не его место в списке:
 * раньше брались первые по порядку, и на главной месяц висели самые старые
 * пункты (17.11). Отметка едет вместе со статусом, число отметок в колонке
 * держит тест `data/__tests__/roadmap.test.ts`.
 */
const COLUMNS = STATUS_ORDER.map((status) => ({
  status,
  items: ROADMAP_ITEMS.filter((item) => item.status === status && item.landing),
}));

export function Offer() {
  const t = useT();

  return (
    <>
      <section className="mx-auto mt-24 flex max-w-[1280px] flex-col gap-10 px-5 sm:mt-36 sm:px-10 lg:flex-row lg:gap-20">
        <Reveal className="lg:w-[360px] lg:shrink-0">
          <h2 className="wh-h2 max-w-[11ch]">{t(T.title)}</h2>
          <p className="wh-muted mt-6 max-w-[26rem] text-[17px] leading-relaxed">{t(T.sub)}</p>
        </Reveal>

        {/* Две равные колонки и равные строки на любой ширине (Кирилл 19 окт:
            «квадраты одинаковой высоты»): размер ячейки не зависит ни от
            длины числа, ни от длины пояснения. */}
        <div className="grid min-w-0 flex-1 auto-rows-fr grid-cols-2 border-t border-[var(--wh-line)]">
          {NUMBERS.map((n, i) => (
            <Reveal
              key={n.unit.ru}
              delay={i * 70}
              className={cn(
                "min-w-0 border-b border-[var(--wh-line)] py-6 sm:py-7",
                i % 2 === 0 ? "pr-3 sm:pr-6" : "border-l pl-3 sm:pl-6",
              )}
            >
              <p className="text-[clamp(40px,6vw,80px)] font-light leading-[0.9] tracking-[-0.05em] text-[var(--wh-blue)]">
                {n.value}
              </p>
              <p className="mt-3.5 text-base font-medium sm:text-lg">{t(n.unit)}</p>
              <p className="wh-muted mt-1.5 text-sm leading-relaxed sm:text-[15px]">{t(n.body)}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-16 max-w-[1280px] px-5 sm:px-10">
        {/* Колонки карты — по всей ширине блока (Кирилл 19 окт), текст строкой
            над ними. Карточка тёмная на светлой странице и синяя на тёмной
            (Кирилл 31 окт), — иначе в тёмной теме она пропадает. */}
        <Reveal className="wh-invert flex flex-col gap-8 rounded-[28px] p-6 sm:p-10">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <div className="max-w-[560px]">
              <h3 className="text-[28px] font-normal tracking-[-0.03em]">{t(T.roadmapTitle)}</h3>
              <p className="mt-3 wh-invert-muted text-base leading-relaxed">{t(T.roadmapBody)}</p>
            </div>
            <a href={href("/roadmap")} className="shrink-0 font-medium">
              {t(T.roadmapLink)}
            </a>
          </div>
          <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {COLUMNS.map((col, ci) => (
              <Reveal key={col.status} delay={120 + ci * 90} className="flex flex-col gap-2">
                <span className="wh-invert-muted flex items-center gap-2">
                  <span
                    className={cn(
                      "block size-2 rounded-full",
                      // Синяя точка на синем блоке тёмной темы пропала бы.
                      col.status === "progress" ? "wh-invert-dot" : STATUS_TONE[col.status],
                    )}
                  />
                  {t(STATUS_LABELS[col.status])}
                </span>
                {col.status === "idea" && (
                  <a
                    href={`${href("/roadmap")}#suggest`}
                    aria-label={t(T.yoursHint)}
                    className="wh-invert-dash group flex items-center justify-between gap-3 rounded-[10px] border border-dashed px-3 py-2.5 transition-colors hover:border-solid"
                  >
                    {t(T.yours)}
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white/15 transition-colors group-hover:bg-white/25">
                      <Plus className="size-3.5" />
                    </span>
                  </a>
                )}
                {col.items.map((item) => (
                  <a
                    key={item.id}
                    href={`${href("/roadmap")}#idea-${encodeURIComponent(item.id)}`}
                    className={cn(
                      "rounded-[10px] px-3 py-2.5 transition-colors",
                      col.status === "progress" ? "wh-invert-accent" : "wh-invert-chip",
                    )}
                  >
                    {t(item.title)}
                  </a>
                ))}
              </Reveal>
            ))}
          </div>
        </Reveal>
      </section>
    </>
  );
}
