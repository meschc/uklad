import { useState } from "react";
import {
  Camera,
  FileInput,
  FileOutput,
  Pencil,
  Paperclip,
  Printer,
  ScanLine,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { card } from "@/components/ui/card";
import { eyebrow } from "@/components/ui/eyebrow";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import { px, useMeasured } from "./measure";
import { Item, Part, Stage } from "./parts";
import { DURATIONS, FONT_SIZES, RADII } from "./scales";

function SizeRow({ className, use }: { className: string; use: string }) {
  const [ref, size] = useMeasured<HTMLSpanElement>((el) => px(getComputedStyle(el).fontSize));
  const big = /[3-6]xl/.test(className);
  return (
    <div className="flex items-baseline gap-4 px-4 py-3">
      <span
        ref={ref}
        className={cn("min-w-0 flex-1 truncate", className, big && "font-heading tracking-tight")}
      >
        {use}
      </span>
      <span className="shrink-0 font-mono text-xs text-muted-foreground">
        {className} · {size}
      </span>
    </div>
  );
}

function Radius({ className, use }: { className: string; use: string }) {
  const [ref, value] = useMeasured<HTMLDivElement>((el) => {
    const r = getComputedStyle(el).borderTopLeftRadius;
    return parseFloat(r) > 100 ? "полное" : px(r);
  });
  return (
    <div className="min-w-0">
      <div
        ref={ref}
        className={cn("h-20 border border-primary/40 bg-primary/10", className)}
        aria-hidden
      />
      <p className="mt-2 text-sm">{use}</p>
      <p className="mt-1 font-mono text-xs text-muted-foreground">
        {className} · {value}
      </p>
    </div>
  );
}

function Duration({ className, use, on }: { className: string; use: string; on: boolean }) {
  const [ref, value] = useMeasured<HTMLSpanElement>(
    (el) => `${Math.round(parseFloat(getComputedStyle(el).transitionDuration) * 1000)} мс`,
  );
  return (
    <div className="w-full">
      <div className="flex justify-between gap-3 text-sm">
        <span>{use}</span>
        <span className="font-mono text-xs text-muted-foreground">
          {className} · {value}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
        <span
          ref={ref}
          className={cn(
            "block h-full origin-left rounded-full bg-primary transition-transform ease-out-soft",
            className,
            on ? "scale-x-100" : "scale-x-[0.08]",
          )}
        />
      </div>
    </div>
  );
}

function Heights({ size, label }: { size: "sm" | "default" | "lg"; label: string }) {
  const [ref, height] = useMeasured<HTMLDivElement>(
    (el) => `${(el.firstElementChild as HTMLElement).offsetHeight} px`,
  );
  const [tab, setTab] = useState("all");
  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <span className="w-full text-xs text-muted-foreground md:w-32">
        {label} · <span className="font-mono">{height}</span>
      </span>
      <div ref={ref} className="flex flex-wrap items-center gap-3">
        <Button size={size}>Принять</Button>
        {size !== "lg" && (
          <>
            <Input
              aria-label={`Поиск, ${label}`}
              placeholder="Артикул"
              className={cn("w-32", size === "sm" && "h-8")}
            />
            <Segmented
              ariaLabel={`Отбор, ${label}`}
              size={size === "sm" ? "sm" : "md"}
              value={tab}
              onChange={setTab}
              options={[
                { value: "all", label: "Все" },
                { value: "new", label: "Новые" },
              ]}
            />
          </>
        )}
      </div>
    </div>
  );
}

const ICONS = [
  [FileInput, "Импорт: снаружи внутрь"],
  [FileOutput, "Экспорт и шаблон: наружу"],
  [Paperclip, "Выбрать файл"],
  [ScanLine, "Скан"],
  [Camera, "Камера"],
  [Printer, "Печать"],
  [Search, "Поиск"],
  [Pencil, "Изменить"],
  [Trash2, "Удалить"],
  [X, "Закрыть"],
] as const;

export function Base() {
  const [on, setOn] = useState(false);
  return (
    <Part
      id="base"
      lead="Шрифт, размеры и движение. Здесь ступени, из которых собран каждый экран."
    >
      <Item
        id="type"
        text="Medeo Sans — весь текст. Medeo Mono — адреса ячеек, коды и артикулы. Цифры в таблицах одной ширины."
      >
        <div className={cn(card({ pad: "none" }), "divide-y divide-border")}>
          {FONT_SIZES.map(([c, use]) => (
            <SizeRow key={c} className={c} use={use} />
          ))}
        </div>
        <Stage className="gap-x-10 gap-y-5">
          <p className="text-lg font-normal">Текст, 400</p>
          <p className="text-lg font-medium">Кнопки и подписи, 500</p>
          <p className="text-lg font-heading">Заголовки, 550</p>
          <p className="font-mono text-lg">A-03-2-14</p>
          <p className={eyebrow()}>Надзаголовок</p>
        </Stage>
      </Item>
      <Item
        id="sizes"
        text="Три высоты: 32, 36 и 40. Всё, что стоит в одной строке, одной высоты. На телефоне любая кнопка и поле — 44, под палец."
      >
        <Stage className="gap-y-5">
          <Heights size="sm" label="Плотная" />
          <Heights size="default" label="Обычная" />
          <Heights size="lg" label="Крупная" />
        </Stage>
      </Item>
      <Item
        id="radius"
        text="Внутренний радиус меньше внешнего на отступ между ними. На сайте у всех поверхностей 2 px, у кнопок и полей полное скругление."
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          {RADII.map(([c, use]) => (
            <Radius key={c} className={c} use={use} />
          ))}
        </div>
      </Item>
      <Item
        id="motion"
        text="Три длительности и одна кривая. Если в системе включено «уменьшить движение», всё меняется сразу."
      >
        <Stage className="gap-y-5">
          {DURATIONS.map(([c, use]) => (
            <Duration key={c} className={c} use={use} on={on} />
          ))}
          <Button variant="secondary" onClick={() => setOn(!on)}>
            Показать движение
          </Button>
        </Stage>
      </Item>
      <Item
        id="icons"
        code="lucide-react"
        text="Штрих берёт толщину у шрифта рядом. 14 px в тексте, 16 в кнопках, 18–20 в меню. Без подписи — только общепринятые."
      >
        <ul className={cn(card(), "grid gap-x-6 gap-y-4 sm:grid-cols-2")}>
          {ICONS.map(([Icon, text]) => (
            <li key={text} className="flex items-center gap-3 text-sm">
              <Icon className="size-5 shrink-0" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
      </Item>
    </Part>
  );
}
