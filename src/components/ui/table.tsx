import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { TABLE_HEAD, TABLE_HEAD_ROW, TABLE_ROW, TableScroll } from "./table-scroll";

/**
 * Таблица кабинета — один компонент на все экраны (Кирилл 27.11: «все
 * таблицы один элемент имеют, разные конфигурации»). Экран не пишет своего
 * `<table>`: линтер его ловит. Вид у всех один — без рамки и скругления,
 * шапка мелким серым, линия под строкой; на телефоне строки стопкой карточек
 * (`.table-stack` в index.css).
 *
 * Конфигурации:
 * - `size` — `md` (экран) или `sm` (таблица внутри панели: импорт, поставка);
 * - `fill` — на всю ширину колонки (по умолчанию — по содержимому, но не уже
 *   колонки экрана, см. `.table-bleed`);
 * - `inset` — таблица в своей рамке со своей прокруткой (товары): первая
 *   колонка сохраняет отступ;
 * - `scroll={false}` — без своей горизонтальной прокрутки (панель уже
 *   прокручивается сама).
 *
 * Ширина колонки: `Td`/`Th` с `max` ограничивают текст и переносят его по
 * словам (журнал, «С чем»); `max="text"` — строка описания 60 знаков (правило
 * 50–70, Кирилл 27.11), `nowrap` держит число или время в одну строку.
 */
type Size = "md" | "sm";

const SizeCtx = createContext<Size>("md");

const CELL: Record<Size, string> = { md: "px-3 py-2", sm: "px-2 py-1.5" };

/** Ограничения ширины ячейки: длинный текст переносится, а не растягивает таблицу. */
const MAX = { sm: "max-w-40", md: "max-w-64", lg: "max-w-96", text: "max-w-[52ch]" } as const;
type Max = keyof typeof MAX;

export function Table({
  children,
  size = "md",
  fill = false,
  inset = false,
  scroll = true,
  className,
  label,
}: {
  children: ReactNode;
  size?: Size;
  fill?: boolean;
  inset?: boolean;
  scroll?: boolean;
  className?: string;
  /** Подпись таблицы для скринридера. */
  label?: string;
}) {
  const table = (
    <table
      aria-label={label}
      className={cn(
        "table-stack border-collapse",
        size === "sm" ? "text-xs" : "text-sm",
        fill ? "w-full" : "w-auto",
        inset && "table-inset",
        className,
      )}
    >
      {children}
    </table>
  );
  return (
    <SizeCtx.Provider value={size}>
      {scroll ? <TableScroll>{table}</TableScroll> : table}
    </SizeCtx.Provider>
  );
}

/** Шапка: одна строка заголовков. `sticky` — остаётся сверху при прокрутке. */
export function TableHeader({ children, sticky }: { children: ReactNode; sticky?: boolean }) {
  return (
    <thead className={cn(TABLE_HEAD, sticky && "sticky top-0 z-10 bg-card")}>
      <tr className={TABLE_HEAD_ROW}>{children}</tr>
    </thead>
  );
}

type Align = "left" | "right" | "center";
const ALIGN: Record<Align, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

/** Ширина колонки: флажок, иконка, кнопки строки и нижние границы текста. */
const WIDTH = {
  check: "w-9",
  icon: "w-12",
  actions: "w-20",
  xs: "min-w-24",
  sm: "min-w-36",
  md: "min-w-40",
  lg: "min-w-44",
  xl: "min-w-64",
} as const;

/**
 * Настройки ячейки — вместо своих классов на экране (Кирилл 28.11: «почему у
 * нас для таблицы разные классы»). Экран говорит, ЧТО в ячейке (число, код,
 * второстепенное), а как это выглядит, решает таблица. Свой `className` у
 * `Td`/`Th`/`Tr` ловит линтер.
 */
type CellOpts = {
  align?: Align;
  max?: Max;
  nowrap?: boolean;
  /** Число: цифры одной ширины, в одну строку, по правому краю. */
  num?: boolean;
  /** Второстепенное: серым. */
  muted?: boolean;
  /** Код, артикул, номер тары — моноширинным. */
  mono?: boolean;
  /** Главное в строке — полужирным. */
  strong?: boolean;
  /** На телефоне ячейки нет (в карточке строки она лишняя). */
  desktop?: boolean;
  /** Место в карточке строки на телефоне: значок, заголовок, кнопки. */
  stack?: "lead" | "title" | "head";
  width?: keyof typeof WIDTH;
};

function cellClass(
  size: Size,
  { align, max, nowrap, num, muted, mono, strong, desktop, stack, width }: CellOpts,
  className?: string,
) {
  return cn(
    CELL[size],
    ALIGN[align ?? (num ? "right" : "left")],
    max && [MAX[max], "break-words"],
    (nowrap || num) && "whitespace-nowrap",
    num && "tabular-nums",
    muted && "text-muted-foreground",
    mono && "font-mono",
    strong && "font-medium",
    desktop && "max-md:!hidden",
    stack && `stack-${stack}`,
    width && WIDTH[width],
    className,
  );
}

function splitCell<P extends CellOpts>(props: P) {
  const { align, max, nowrap, num, muted, mono, strong, desktop, stack, width, ...rest } = props;
  return [{ align, max, nowrap, num, muted, mono, strong, desktop, stack, width }, rest] as const;
}

/** Сортировка колонки: направление и переключатель. */
export type ThSort = { dir: "asc" | "desc" | false; onToggle: () => void };

/**
 * Заголовок колонки. `sort` — колонка сортируется: заголовок становится
 * кнопкой со стрелкой (одна на все таблицы, и товары тоже).
 */
export function Th({
  className,
  sort,
  children,
  ...props
}: ComponentProps<"th"> & CellOpts & { sort?: ThSort }) {
  const size = useContext(SizeCtx);
  const [opts, rest] = splitCell(props);
  const dir = sort?.dir;
  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
  return (
    <th
      {...rest}
      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
      className={cellClass(
        size,
        { ...opts, num: false, align: opts.align ?? (opts.num ? "right" : undefined) },
        cn("font-medium", className),
      )}
    >
      {sort ? (
        <button
          type="button"
          onClick={sort.onToggle}
          className={cn(
            "inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground",
            (opts.align === "right" || opts.num) && "flex-row-reverse",
            dir && "text-foreground",
          )}
        >
          {children}
          <Icon aria-hidden className={cn("size-3", !dir && "opacity-40")} />
        </button>
      ) : (
        children
      )}
    </th>
  );
}

/** Что в строке уже само что-то делает: нажатие на него строку не открывает. */
const OWN_ACTION = "button, a, input, select, textarea, label, [role='checkbox'], [role='switch']";

/**
 * Строка. `total` — итоговая строка: линия сверху, полужирный.
 *
 * `onOpen` — нажатие на строку открывает её карточку справа (Кирилл 27.11:
 * «при нажатии на строчку таблицы открывать карточку»), под курсором — неон
 * (`data-open`, вид — в index.css: заливка и обводка выходят за края таблицы
 * на 8 px, чтобы не прилипать к тексту первой колонки, Кирилл 28.11). Кнопки
 * и ссылки внутри строки делают своё и строку не открывают; клик из панели,
 * что открыта порталом из строки, — тоже (React ведёт его через строку, а
 * DOM — нет). Выделили текст мышью — тоже не открываем: человек копирует
 * артикул. С клавиатуры карточку открывает кнопка в строке (название или
 * карандаш), поэтому сама строка в порядок табуляции не встаёт.
 *
 * `top` — ячейки по верху (многострочные строки), `dim` — запись неактивна
 * (отключённое устройство), `picked` — строка отмечена флажком.
 */
export function Tr({
  className,
  total,
  onOpen,
  onClick,
  top,
  dim,
  picked,
  ...props
}: ComponentProps<"tr"> & {
  total?: boolean;
  onOpen?: () => void;
  top?: boolean;
  dim?: boolean;
  picked?: boolean;
}) {
  return (
    <tr
      {...props}
      data-open={onOpen ? "" : undefined}
      data-picked={picked ? "" : undefined}
      onClick={(e) => {
        onClick?.(e);
        if (!onOpen || e.defaultPrevented) return;
        const target = e.target as Element;
        if (!e.currentTarget.contains(target)) return;
        const own = target.closest(OWN_ACTION);
        if (own && e.currentTarget.contains(own)) return;
        if (window.getSelection()?.toString()) return;
        onOpen();
      }}
      className={cn(
        "group/row",
        total ? "border-t border-border font-medium" : TABLE_ROW,
        onOpen && "cursor-pointer",
        top && "align-top",
        dim && "opacity-50",
        className,
      )}
    />
  );
}

/**
 * Ячейка. `data-label` — подпись колонки на телефоне (карточка строки); нет —
 * ячейка во всю ширину карточки (заголовок или кнопки строки).
 */
export function Td({ className, ...props }: ComponentProps<"td"> & CellOpts) {
  const size = useContext(SizeCtx);
  const [opts, rest] = splitCell(props);
  return <td {...rest} className={cellClass(size, opts, className)} />;
}
