import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { OFFER, monthsRu } from "../../data/offer";
import { cn } from "@/lib/utils";
import { Reveal } from "../Reveal";
import { AddressesScheme, GoodsScheme, StaffScheme } from "./ConnectArt";
import { ru, useT, type Copy } from "../../lib/copy";

const T = {
  title: ru("Как проходит подключение"),
  schemeAddresses: ru("Настраиваем адреса"),
  schemeGoods: ru("Переносим товары"),
  schemeStaff: ru("Добавляем сотрудников"),
};

interface Step {
  title: Copy;
  time: Copy;
  body: Copy;
}

const STEPS: Step[] = [
  {
    title: ru("Заявка"),
    time: ru("1 минута"),
    body: ru("Имя, как связаться, как сейчас ведёте учёт."),
  },
  {
    title: ru("Знакомство"),
    time: ru("20 минут по телефону или в чате"),
    body: ru("Как устроены приёмка, хранение и отгрузка, кто что делает."),
  },
  {
    title: ru("Внедрение"),
    time: ru("вместе с вами"),
    body: ru("Настраиваем адреса, переносим товары, добавляем сотрудников."),
  },
  {
    title: ru("Тестовый период"),
    time: ru(monthsRu(OFFER.freeMonths)),
    body: ru("Учёт ведётся в Укладе, систему адаптируем под ваши запросы."),
  },
  {
    title: ru("Дальше"),
    time: ru("по тарифу"),
    body: ru("Система остаётся настроенной под ваш склад."),
  },
];

/** Без анимаций: настройка устройства или среда без наблюдателя (сборка в статику). */
function useStill() {
  const [still] = useState(
    () =>
      typeof IntersectionObserver === "undefined" ||
      (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches),
  );
  return still;
}

/**
 * Насколько путь прокручен: 0 — ряд шагов только показался снизу (на 85 %
 * высоты окна), 1 — дошёл до 45 %. Шаги загораются по мере прокрутки, а не
 * по таймеру (Кирилл 31 окт): человек сам ведёт путь колесом.
 */
function useScrollProgress(ref: RefObject<Element | null>, off: boolean) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || off) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const vh = window.innerHeight;
      // По центру блока: путь начинается, когда середина шагов входит снизу,
      // и пятый шаг загорается, только когда блок встал посередине экрана
      // (Кирилл 31 окт: раньше он горел, пока блок ещё не долистан).
      const r = el.getBoundingClientRect();
      const center = r.top + r.height / 2;
      setProgress(Math.min(1, Math.max(0, (vh * 0.95 - center) / (vh * 0.45))));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ref, off]);
  return progress;
}

/**
 * Путь подключения: пять шагов на одной горизонтальной линии и под ними три
 * картинки внедрения (`ConnectArt.tsx`). Это рисунки, а не скриншоты: они не
 * устаревают, когда меняются экраны кабинета.
 *
 * На узком экране шаги встают в колонку, и линия-путь прячется: разорванная
 * на переносе, она перестаёт быть путём.
 *
 * Движение (Кирилл 19 окт: «тут всё статично»): при входе в кадр линия
 * заполняется слева направо по мере прокрутки, и кружки шагов загораются по
 * очереди, когда линия до них доходит; схемы показывают свою работу — подсветка идёт по
 * ячейкам, строки таблицы переезжают в список товаров с отсчётом остатков,
 * карточки сотрудников подсвечиваются по одной. Без анимаций всё стоит в
 * конечном виде.
 */
export function ConnectPath() {
  const t = useT();
  const still = useStill();
  const pathRef = useRef<HTMLDivElement>(null);
  const scrolled = useScrollProgress(pathRef, still);
  const progress = still ? 1 : scrolled;

  return (
    <section
      id="connect-path"
      className="mx-auto mt-24 max-w-[1280px] scroll-mt-24 px-5 sm:mt-36 sm:px-10"
    >
      <Reveal>
        <h2 className="wh-h2 text-center">{t(T.title)}</h2>
      </Reveal>

      <div ref={pathRef} className="relative mt-12 sm:mt-[72px]">
        <span
          className="absolute inset-x-[10%] top-[19px] hidden h-0.5 bg-[var(--wh-blue)] opacity-20 lg:block"
          aria-hidden
        />
        <span
          className="absolute inset-x-[10%] top-[19px] hidden h-0.5 origin-left bg-[var(--wh-blue)] transition-transform duration-200 ease-out lg:block"
          style={{ transform: `scaleX(${progress})` }}
          aria-hidden
        />
        <ol className="relative grid grid-cols-1 gap-x-4 gap-y-10 text-center sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((step, i) => {
            const last = i === STEPS.length - 1;
            // Кружок горит, когда линия до него дошла.
            const lit = progress > 0 && progress >= i / (STEPS.length - 1) - 0.001;
            return (
              <Reveal
                key={step.title.ru}
                as="li"
                delay={i * 60}
                className="flex flex-col items-center"
              >
                {/* Кружок загорается, когда линия до него дошла. Пока не
                    загорелся — контур цветом линий страницы. */}
                <span
                  className={cn(
                    "relative flex size-10 items-center justify-center rounded-full font-medium transition-[background-color,color,box-shadow,transform] duration-500",
                    !lit &&
                      "scale-90 bg-[var(--wh-ground)] text-[var(--wh-muted)] shadow-[inset_0_0_0_2px_var(--wh-line)]",
                    lit &&
                      (last
                        ? "bg-[var(--wh-ground)] text-[var(--wh-blue)] shadow-[inset_0_0_0_2px_var(--wh-blue)]"
                        : "bg-[var(--wh-blue)] text-white"),
                  )}
                >
                  {i + 1}
                </span>
                <h3 className="mt-5 text-xl font-medium">{t(step.title)}</h3>
                <p className="mt-1 text-sm text-[var(--wh-blue)]">{t(step.time)}</p>
                <p className="wh-muted mt-2 max-w-[260px] text-[15px] leading-relaxed">
                  {t(step.body)}
                </p>
              </Reveal>
            );
          })}
        </ol>
      </div>

      <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Reveal>
          <Scheme title={t(T.schemeAddresses)}>
            <AddressesScheme still={still} />
          </Scheme>
        </Reveal>
        <Reveal delay={90}>
          <Scheme title={t(T.schemeGoods)}>
            <GoodsScheme still={still} />
          </Scheme>
        </Reveal>
        <Reveal delay={180}>
          <Scheme title={t(T.schemeStaff)}>
            <StaffScheme still={still} />
          </Scheme>
        </Reveal>
      </div>
    </section>
  );
}

function Scheme({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="overflow-hidden rounded-3xl bg-[var(--wh-soft)]">
      <div aria-hidden className="relative h-[200px] overflow-hidden text-[13px]">
        {children}
      </div>
      <figcaption className="relative px-5 pb-5 pt-4 text-base font-medium">{title}</figcaption>
    </figure>
  );
}
