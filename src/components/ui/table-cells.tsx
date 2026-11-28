import { forwardRef, type InputHTMLAttributes } from "react";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "./input";

/**
 * Виды ячеек таблицы ДС (Кирилл 28.11: «одна таблица, в ней разные состояния
 * и виды: с кнопкой, с чекбоксом, с полем ввода — компонент один»). Текст,
 * число и код — настройки `Td` (`num`, `mono`, `muted`); здесь то, что в
 * ячейке нажимают или вводят: флажок и поле. Кнопки строки — общий `Button`
 * (`size="icon-sm"`, круглая). Свой чекбокс или своё поле в строке не ставим:
 * у всех таблиц одна высота строки и один вид.
 */

/**
 * Флажок строки. Свой, а не нативный: нативный `indeterminate` ставится
 * только из JS, а в шапке нужно именно третье состояние «часть отмечена».
 */
export function CellCheck({
  checked,
  partial,
  onChange,
  label,
  title,
}: {
  checked: boolean;
  partial?: boolean;
  /** Событие нужно целиком: Shift тянет диапазон строк. */
  onChange: (e: React.MouseEvent) => void;
  label: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={partial ? "mixed" : checked}
      aria-label={label}
      title={title}
      onClick={onChange}
      className={cn(
        "flex size-4 items-center justify-center rounded border transition-colors",
        // Телефон: 20 px и невидимая область 44 px вокруг — под палец.
        "relative before:absolute before:-inset-3 before:content-[''] max-md:size-5",
        checked || partial
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input hover:border-primary/60",
      )}
    >
      {/* Значок — всегда svg одного размера, пустой — невидим: у кнопки без
          значка или с полоской-span другая базовая линия, и шапка таблицы
          прыгала на 1–3 px при первой отметке («дёргается кнопка», разбор 27.11). */}
      {partial ? (
        <Minus className="size-3" strokeWidth={3} />
      ) : (
        <Check className={cn("size-3", !checked && "invisible")} />
      )}
    </button>
  );
}

/**
 * Поле ввода в ячейке: цена услуги, найдено при пересчёте. 32 px, а не 36,
 * как у формы, — строка с полем той же высоты, что и без него. `num` — число:
 * по правому краю, цифры одной ширины.
 */
export const CellInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { num?: boolean }
>(function CellInput({ num, className, ...props }, ref) {
  return (
    <Input
      ref={ref}
      {...props}
      className={cn("h-8", num ? "w-28 text-right tabular-nums" : "w-64", className)}
    />
  );
});
