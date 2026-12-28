import { useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/utils";

/**
 * Три картинки внедрения в «Как проходит подключение» — в одном стиле с
 * `InsideArt` и `FamiliarArt` (Кирилл 28 дек): белые карточки с мягкой тенью,
 * один предмет на фирменном градиенте, остальное тихое. Движение прежнее:
 * адрес собирается по уровням, подсветка обходит бейджи, остатки набегают один раз. При «меньше
 * движения» (`still`) всё стоит в конечном виде.
 */

/**
 * Вошёл ли блок в кадр. `once` — запомнить первое вхождение (путь заполняется
 * один раз); без него флаг гаснет, когда блок уходит, и циклы схем не крутятся
 * вхолостую за краем экрана.
 */
function useInView(ref: RefObject<Element | null>, once: boolean) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setOn(true);
          if (once) io.disconnect();
        } else if (!once) setOn(false);
      },
      { rootMargin: "0px 0px -15% 0px", threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, once]);
  return on;
}

/** Шаг цикла схемы: растёт раз в `ms`, пока схема в кадре. */
function useTick(active: boolean, ms: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTick((v) => v + 1), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
  return tick;
}

/** Число набегает от нуля до `to`, когда `run` включился. */
function CountUp({ to, run, delay }: { to: number; run: boolean; delay: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!run) return;
    let raf = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) start = now + delay;
      const p = Math.min(1, Math.max(0, (now - start) / 900));
      setN(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [run, to, delay]);
  return <>{n}</>;
}

/** Градиент, который проявляется на карточке: цвет переходит, а не прыгает. */
function Glow({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "wh-art-glow absolute inset-0 rounded-[inherit] transition-opacity duration-500",
        !on && "opacity-0",
      )}
    />
  );
}

/**
 * Из чего складывается адрес в кабинете («Как устроена адресация»): каждый
 * уровень сужает место на складе и красит его плотнее.
 */
const LEVELS = [
  { name: "ряд", value: "B", tone: "bg-[var(--wh-line)]" },
  { name: "секция", value: "01", tone: "bg-[#2563EB]/20" },
  { name: "полка", value: "02", tone: "bg-[#2563EB]/50" },
  { name: "ячейка", value: "03", tone: "wh-art-glow" },
];
const LAST = LEVELS.length - 1;

/** Уровень ячейки: 0 — только ряд, дальше ещё секция, полка и сама ячейка. */
function cellLevel(section: number, shelf: number, cell: number) {
  if (section !== 0) return 0;
  if (shelf !== 1) return 1;
  return cell === 2 ? 3 : 2;
}

/**
 * Адрес собирается на глазах: ряд, секция, полка, ячейка — и на стеллаже
 * остаётся одно место. Прежние ярлыки с номерами красивы, но не показывали,
 * как адрес настраивают (Кирилл 29 дек: «иллюстрация должна иллюстрировать»).
 */
export function AddressesScheme({ still }: { still: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const on = useInView(ref, false) && !still;
  const tick = useTick(on, 900);
  // Четыре шага сборки, потом готовый адрес стоит ещё пять тактов.
  const step = still ? LAST : Math.min(tick % (LEVELS.length + 5), LAST);
  return (
    <div ref={ref} className="absolute inset-0">
      <div className="absolute inset-x-5 top-5 flex gap-1.5">
        {LEVELS.map((level, i) => (
          <span
            key={level.name}
            className="wh-art-card relative flex h-[58px] flex-1 flex-col items-center justify-center overflow-hidden rounded-xl"
          >
            <i
              className={cn(
                "absolute inset-0 transition-opacity duration-500",
                level.tone,
                i > step && "opacity-0",
              )}
            />
            <span
              className={cn(
                "relative font-mono text-lg font-medium leading-none transition-opacity duration-500",
                i > step && "opacity-0",
                i === LAST && "text-[#fff]",
              )}
            >
              {level.value}
            </span>
            <span
              className={cn(
                "relative mt-1.5 text-[11px] leading-none transition-colors duration-500",
                i === LAST && step === LAST ? "text-[#fff]" : i > step && "wh-muted",
              )}
            >
              {level.name}
            </span>
          </span>
        ))}
      </div>
      <div className="absolute left-5 top-[94px] flex gap-1.5">
        {[0, 1, 2, 3].map((section) => (
          <div
            key={section}
            className="wh-art-card grid w-[122px] shrink-0 grid-cols-3 gap-1 rounded-xl p-1.5"
          >
            {/* Полки считаются снизу, поэтому верхняя рисуется первой. */}
            {[2, 1, 0].flatMap((shelf) =>
              [0, 1, 2].map((cell) => {
                const level = Math.min(cellLevel(section, shelf, cell), step);
                return (
                  <span
                    key={`${shelf}-${cell}`}
                    className="relative h-[30px] overflow-hidden rounded-md bg-[var(--wh-soft)]"
                  >
                    {LEVELS.map((l, i) => (
                      <i
                        key={l.name}
                        className={cn(
                          "absolute inset-0 transition-opacity duration-500",
                          l.tone,
                          i !== level && "opacity-0",
                        )}
                      />
                    ))}
                  </span>
                );
              }),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const GOODS = [
  { name: "Футболка", left: 120 },
  { name: "Кружка", left: 45 },
  { name: "Рюкзак", left: 8 },
];

/**
 * Таблица остаётся позади, поверх неё список товаров с остатками: строки по
 * одной выезжают со стороны таблицы, остатки набегают от нуля. Один раз —
 * при первом входе в кадр.
 */
export function GoodsScheme({ still }: { still: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, true);
  return (
    <div ref={ref} className="absolute inset-0">
      <div className="wh-art-card absolute left-[6%] top-9 h-[200px] w-[210px] -rotate-6 overflow-hidden rounded-2xl">
        <p className="wh-muted px-3.5 py-2.5 font-mono text-xs">остатки.xlsx</p>
        <SheetGrid rows={6} />
      </div>
      <div className="wh-art-card absolute right-[7%] top-7 w-[212px] rounded-2xl p-2 md:max-lg:w-[164px]">
        {GOODS.map((g, i) => {
          const delay = 250 + i * 220;
          return (
            <div
              key={g.name}
              className="flex items-center gap-2.5 px-2 py-[9px]"
              style={
                still
                  ? undefined
                  : {
                      transform: seen ? "none" : "translateX(-44px)",
                      opacity: seen ? 1 : 0,
                      transition: `transform 700ms cubic-bezier(0.16,1,0.3,1) ${delay}ms, opacity 500ms ease ${delay}ms`,
                    }
              }
            >
              <i
                className={cn(
                  "size-7 shrink-0 rounded-lg md:max-lg:hidden",
                  i === 0 ? "wh-art-glow" : "bg-[var(--wh-line)]",
                )}
              />
              <span className="flex-1 font-medium">{g.name}</span>
              <span className="font-mono text-[15px] font-medium text-[var(--wh-blue)] dark:text-[#6DB6FF]">
                {still ? g.left : <CountUp to={g.left} run={seen} delay={delay + 200} />}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Клетки таблицы: узнаётся по сетке, содержимое ей не нужно. */
function SheetGrid({ rows }: { rows: number }) {
  return (
    <div className="grid grid-cols-3 gap-px border-y border-[var(--wh-line)] bg-[var(--wh-line)]">
      {Array.from({ length: rows * 3 }, (_, i) => (
        <span key={i} className="flex h-7 items-center bg-[var(--wh-tile)] px-2.5">
          <i
            className="h-[5px] rounded-[3px] bg-[var(--wh-line)]"
            style={{ width: `${40 + ((i * 37) % 50)}%` }}
          />
        </span>
      ))}
    </div>
  );
}

const PEOPLE = [
  { initials: "ДК", name: "Дарья", role: "Приёмщик", tilt: "-translate-x-[116px] rotate-[-7deg]" },
  { initials: "АК", name: "Алексей", role: "Сборщик", tilt: "" },
  { initials: "ИС", name: "Илья", role: "Кладовщик", tilt: "translate-x-[116px] rotate-[7deg]" },
];

/** Бейджи сотрудников веером; подсветка переходит от одного к другому. */
export function StaffScheme({ still }: { still: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const on = useInView(ref, false) && !still;
  // Первым горит средний: он целиком виден на любой ширине.
  const current = (useTick(on, 1800) + 1) % PEOPLE.length;
  return (
    <div ref={ref}>
      {PEOPLE.map((p, i) => {
        const marked = i === current;
        return (
          <div
            key={p.role}
            className={cn("absolute left-1/2 top-7 -ml-[62px]", p.tilt, i === 1 ? "z-[1]" : "mt-3")}
          >
            <div className="wh-art-card relative flex h-[190px] w-[124px] flex-col items-center rounded-2xl pt-3">
              <Glow on={marked} />
              {/* Прорезь под ленту: это бейдж, а не визитка. */}
              <i
                className={cn(
                  "relative h-1.5 w-7 rounded-full transition-colors duration-500",
                  marked ? "bg-white/50" : "bg-[var(--wh-line)]",
                )}
              />
              <span
                className={cn(
                  "relative mt-4 grid size-12 place-items-center rounded-full text-[15px] font-semibold transition-colors duration-500",
                  marked ? "bg-[#fff] text-[#2563EB]" : "wh-muted bg-[var(--wh-line)]",
                )}
              >
                {p.initials}
              </span>
              <span
                className={cn(
                  "relative mt-3 text-[15px] font-medium transition-colors duration-500",
                  marked && "text-[#fff]",
                )}
              >
                {p.name}
              </span>
              <span
                className={cn(
                  "relative text-xs transition-colors duration-500",
                  marked ? "text-[#fff]" : "wh-muted",
                )}
              >
                {p.role}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
