import { useContext, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { POPOVER_PANEL, popoverStyle, useAnchoredPopover } from "@/components/ui/popover";
import { StepBarSlot, StepMenuSlot } from "./stepMenuSlot";

export interface StepMenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** Сейчас недоступно: на панели кнопка серая и не сдвигает соседей, в «⋯» её нет. */
  disabled?: boolean;
}

/**
 * Меню «⋯» рабочего места: редкие действия шага (код вручную, камера, брак).
 * На экране остаётся только то, что нужно для каждой штуки (Кирилл 01.01.2027);
 * одно на все столы, кнопка — в верхней полосе (`StepMenuSlot`). На компьютере
 * меню нет: те же действия открыты кнопками внизу (`StepBarSlot`).
 */
export function StepMenu({ items: all }: { items: StepMenuItem[] }) {
  const t = useT();
  const slot = useContext(StepMenuSlot);
  const bar = useContext(StepBarSlot);
  const items = all.filter((it) => !it.disabled);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pop = useAnchoredPopover(trigger, menu, items.length * 44 + 16);
  // Сплошная, как «Выйти»: прозрачная на красном поле теряется.
  const button = (
    <Button
      ref={trigger}
      variant="outline"
      size="icon"
      data-solid
      className={cn(
        "border-transparent text-foreground hover:bg-background/90 hover:text-foreground",
        bar && "md:hidden",
      )}
      aria-label={t("ws.stepMenu")}
      aria-haspopup="menu"
      aria-expanded={pop.open}
      onClick={pop.toggle}
    >
      <Ellipsis />
    </Button>
  );
  return (
    <>
      {slot ? createPortal(button, slot) : button}
      {bar &&
        createPortal(
          all.map((it) => (
            <Button
              key={it.key}
              variant="ghost"
              disabled={it.disabled}
              onClick={(e) => {
                // Фокус на кнопке ловил бы пробел и Enter следующего скана.
                e.currentTarget.blur();
                it.onSelect();
              }}
            >
              {it.icon}
              {it.label}
            </Button>
          )),
          bar,
        )}
      {pop.place &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            tabIndex={-1}
            className={cn(POPOVER_PANEL, "w-[280px]")}
            style={popoverStyle(pop.place, false)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              pop.close();
              trigger.current?.focus();
            }}
          >
            {items.map((it) => (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm hover:bg-wash focus-visible:bg-wash focus-visible:outline-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                onClick={() => {
                  pop.close();
                  it.onSelect();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
