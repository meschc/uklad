import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { POPOVER_PANEL, popoverStyle, useAnchoredPopover } from "@/components/ui/popover";

export interface StepMenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

/**
 * Меню «⋯» рабочего места: редкие действия шага (код вручную, камера, брак).
 * На экране остаётся только то, что нужно для каждой штуки (Кирилл 01.01.2027);
 * одно на все столы.
 */
export function StepMenu({ items }: { items: StepMenuItem[] }) {
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pop = useAnchoredPopover(trigger, menu, items.length * 44 + 16);
  return (
    <>
      <Button
        ref={trigger}
        variant="ghost"
        size="icon"
        aria-label={t("ws.stepMenu")}
        aria-haspopup="menu"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        <Ellipsis />
      </Button>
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
