import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { ru, useT, type Copy } from "../../lib/copy";
import { Reveal } from "../Reveal";
import { RollText } from "../RollText";
import { AsciiField } from "./AsciiField";
import { CabinetFrame } from "./LiveCabinet";
import type { AppView } from "@/lib/types";
import { SITE_NAV_H } from "../frame/SiteNav";
import { Button } from "@/components/ui/button";
import { freeMonthsTitle } from "../../data/offer";

// Демо открывает только личная ссылка из письма: кнопка ведёт к заявке на неё
// в конце страницы (`FinalConnect`, якорь `#demo`).
export const DEMO_HREF = "#demo";

const T = {
  brand: ru("Уклад"),
  navInside: ru("Как устроена система"),
  navTariffs: ru("Тарифы"),
  navFaq: ru("Вопросы"),
  connect: ru("Подключить склад"),
  title: ru("Уклад — адаптивная система управления складом"),
  lead: ru(
    `Хранение и учёт товара, сотрудники и задачи, связь с селлерами в одной системе. ${freeMonthsTitle()}.`,
  ),
  look: ru("Посмотреть кабинет"),
  tabs: ru("Экраны кабинета"),
  alt: ru("Кабинет склада, экран «{label}»"),
};

/**
 * Экраны демо-кабинета: настоящий `/app/` во фрейме (`CabinetFrame`), до его
 * загрузки — снимок того же экрана.
 */
const SCREENS: { label: Copy; file: string; caption: Copy; view: AppView }[] = [
  {
    label: ru("План склада"),
    file: "plan.webp",
    view: "editor",
    caption: ru("План склада: у каждой ячейки адрес, по нему идут приёмка и сборка"),
  },
  {
    label: ru("Задания"),
    file: "tasks.webp",
    view: "tasks",
    caption: ru("Заявки селлеров сгруппированы по назначению"),
  },
  {
    label: ru("Приёмка"),
    file: "receiving.webp",
    view: "receiving",
    caption: ru("Приёмка со сверкой план-факт по каждой поставке"),
  },
  {
    label: ru("Чат с селлерами"),
    file: "chat.webp",
    view: "chat",
    caption: ru("Вопросы селлеров в одном чате, а не в мессенджерах"),
  },
  {
    label: ru("Сотрудники"),
    file: "staff.webp",
    view: "staff",
    caption: ru("Нагрузка сотрудников по фактам: приёмки, единицы, отгрузки"),
  },
];

const ROTATE_MS = 4500;

/**
 * Первый экран: синее поле во всю ширину со скруглением только снизу, своя
 * белая шапка поверх него и окно кабинета, которое заходит на следующий
 * блок. Окно стоит ровно по ширине колонки контента (решение 19 окт).
 *
 * Экраны листаются сами, пока посетитель не выберет вкладку: после клика
 * автолистание останавливается, иначе экран уедет из-под взгляда.
 */
export function HeroScreens() {
  const t = useT();
  const [screen, setScreen] = useState(0);
  const [auto, setAuto] = useState(true);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const leadRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  // Один и тот же массив на все рендеры: иначе поле перезапускалось бы при
  // каждой смене экрана. Под этими блоками знаки прозрачнее.
  const quiet = useMemo(() => [navRef, titleRef, leadRef, tabsRef], []);

  useEffect(() => {
    if (!auto) return;
    const id = window.setInterval(() => setScreen((s) => (s + 1) % SCREENS.length), ROTATE_MS);
    return () => window.clearInterval(id);
  }, [auto]);

  const cur = SCREENS[screen];
  const label = t(cur.label);

  return (
    <>
      {/* Экран заходит под закреплённую шапку на её высоту: пока шапка
          прозрачная (`SiteBar overBlue`), поле знаков видно и за ней. */}
      <section
        style={{ marginTop: -SITE_NAV_H }}
        className="relative overflow-hidden rounded-b-[24px] bg-[var(--wh-blue)] text-white sm:rounded-b-[32px]"
      >
        <div aria-hidden className="wh-glow" />
        <AsciiField quiet={quiet} />
        <div ref={navRef} style={{ height: SITE_NAV_H }} aria-hidden />

        <div className="relative mx-auto max-w-[1280px] px-5 pb-[clamp(120px,22vw,340px)] sm:px-10">
          <Reveal className="flex flex-col gap-8 pt-14 sm:pt-[88px] lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <h1
              ref={titleRef}
              className="max-w-[15ch] text-[clamp(40px,4.8vw,64px)] font-normal leading-[0.98] tracking-[-0.045em] [text-wrap:balance]"
            >
              {t(T.title)}
            </h1>
            <div ref={leadRef} className="flex min-w-0 flex-col gap-5 lg:w-[470px] lg:shrink-0">
              <p className="text-[17px] leading-[1.55] text-white/85">{t(T.lead)}</p>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Button asChild size="lg" variant="inverse">
                  <a href="#connect">
                    <RollText text={t(T.connect)} />
                    <ArrowRight className="size-4" />
                  </a>
                </Button>
                <Button asChild size="lg" variant="inverse-outline">
                  <a href={DEMO_HREF}>{t(T.look)}</a>
                </Button>
              </div>
            </div>
          </Reveal>

          <div
            ref={tabsRef}
            role="tablist"
            aria-label={t(T.tabs)}
            className="mb-5 mt-12 flex gap-1.5 overflow-x-auto pb-1 sm:mt-16 sm:flex-wrap sm:overflow-visible"
          >
            {SCREENS.map((s, i) => {
              const on = i === screen;
              return (
                <button
                  key={s.file}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setScreen(i);
                    setAuto(false);
                  }}
                  className={cn(
                    "h-9 shrink-0 rounded-full px-4 text-sm font-medium transition-colors",
                    on
                      ? "bg-white text-[var(--wh-blue)]"
                      : "bg-white/15 text-white hover:bg-white/25",
                  )}
                >
                  {t(s.label)}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Окно кабинета ровно по колонке контента, без подсветки знаками:
          поле живёт только на синем (Кирилл 19 окт). */}
      <div className="relative mx-auto -mt-[clamp(120px,22vw,340px)] max-w-[1280px] px-5 sm:px-10">
        <Reveal delay={160} className="relative">
          {/* Под курсором экраны не листаются сами: человек смотрит или
              нажимает, и окно не должно уехать из-под руки. */}
          <div
            onPointerEnter={() => setAuto(false)}
            className="relative overflow-hidden rounded-[14px] bg-[var(--wh-ground)] shadow-[0_0_0_1px_rgba(13,14,17,0.1),0_4px_12px_rgba(13,14,17,0.06)]"
          >
            <div className="flex h-9 items-center gap-4 border-b border-[var(--wh-line)] px-3.5">
              <span className="flex gap-1.5" aria-hidden>
                <span className="block size-2.5 rounded-full bg-[var(--wh-line)]" />
                <span className="block size-2.5 rounded-full bg-[var(--wh-line)]" />
                <span className="block size-2.5 rounded-full bg-[var(--wh-line)]" />
              </span>
              <span className="flex-1 truncate text-center font-mono text-xs text-[var(--wh-muted)]">
                u-klad.ru/app · {label}
              </span>
              <span className="w-[42px]" aria-hidden />
            </div>
            {/* Смена экрана — мягким всплытием, а не щелчком. */}
            <CabinetFrame
              view={cur.view}
              title={t(T.alt, { label })}
              fallback={`${import.meta.env.BASE_URL}photos/cabinet/${cur.file}`}
              fallbackAlt={t(T.alt, { label })}
            />
          </div>
        </Reveal>
        <p key={cur.file} className="wh-swap wh-muted mt-4 text-[15px]">
          {t(cur.caption)}
        </p>
      </div>
    </>
  );
}
