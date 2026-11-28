import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Ширина растворения у края прокрутки. */
const FADE = "2rem";

/**
 * Обёртка таблицы кабинета — одна на все экраны (ДС, ADR 0007): без рамок,
 * на всю ширину экрана, если колонке не хватает (остальное содержимое остаётся
 * обычной ширины, см. `.table-bleed` в index.css), а когда не хватает и
 * экрана — прокрутка по горизонтали.
 *
 * Край, за которым есть продолжение, мягко растворяет содержимое в фон
 * (Кирилл 28.11: «в стороне листания мягкий градиентный блюр»). Маска, а не
 * полоса поверх: прежняя тень из цвета текста в тёмной теме была светлой
 * полосой, а маска гаснет в любой фон сама.
 *
 * Поля `px-2 -mx-2`: подсветка строки при наведении выходит за края таблицы
 * на 8 px (`.table-stack` в index.css), и прокрутка её не обрезает.
 */
export function TableScroll({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdge((p) => (p.left === left && p.right === right ? p : { left, right }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    // Ширина таблицы меняется от данных, а колонки — от окна: следим за обоими.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", measure);
      ro?.disconnect();
    };
  }, []);

  const mask =
    edge.left || edge.right
      ? `linear-gradient(to right, ${edge.left ? "transparent" : "#000"} 0, #000 ${FADE}, #000 calc(100% - ${FADE}), ${edge.right ? "transparent" : "#000"} 100%)`
      : undefined;

  return (
    <div className={cn("table-bleed relative", className)}>
      <div
        ref={ref}
        className="scrollbar-thin -mx-2 overflow-x-auto px-2"
        data-testid="table-scroll"
        data-fade-left={edge.left || undefined}
        data-fade-right={edge.right || undefined}
        style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      >
        {children}
      </div>
    </div>
  );
}

/** Классы шапки и строки таблицы — одни на все экраны (без фона, линия снизу). */
export const TABLE_HEAD = "text-xs text-muted-foreground";
export const TABLE_HEAD_ROW = "border-b border-border text-left";
export const TABLE_ROW = "border-b border-border last:border-0";
