import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter, DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { ToastCard } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Item, Part, Stage } from "./parts";

const TOASTS = [
  { tone: "success", text: "Приёмка проведена", detail: "Дом и свет, 12 коробов" },
  { tone: "info", text: "Продавец написал в чат" },
  { tone: "warning", text: "Напечатаны не все этикетки", detail: "18 из 20" },
  { tone: "error", text: "Не отправлено: нет связи с Ozon" },
] as const;

function Panel({ sheet, onClose }: { sheet?: boolean; onClose: () => void }) {
  return (
    <DialogShell size="md" sheet={sheet} onClose={onClose}>
      <DialogHeader>
        <h2 className="font-heading">Закрыть рейс Р-207?</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Закрыть" onClick={onClose}>
          <X />
        </Button>
      </DialogHeader>
      <div className="flex-1 p-5 text-sm leading-relaxed">
        <p>В рейсе 14 мест. После закрытия добавить место нельзя, продавец увидит отгрузку.</p>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Отмена
        </Button>
        <Button onClick={onClose}>Закрыть рейс</Button>
      </DialogFooter>
    </DialogShell>
  );
}

export function Messages() {
  const [open, setOpen] = useState<"side" | "sheet">();
  const [last, setLast] = useState("");
  return (
    <Part id="messages" lead="Как Уклад говорит с человеком и переспрашивает.">
      <Item
        id="dialog"
        code="ui/dialog-shell"
        text="Окон по центру нет: всё открывается панелью справа. Короткое подтверждение на телефоне выезжает снизу."
      >
        <Stage>
          <Button variant="outline" onClick={() => setOpen("side")}>
            Открыть панель
          </Button>
          <Button variant="outline" onClick={() => setOpen("sheet")}>
            Короткое подтверждение
          </Button>
        </Stage>
        {open && <Panel sheet={open === "sheet"} onClose={() => setOpen(undefined)} />}
      </Item>
      <Item
        id="toast"
        code="ui/toast"
        text="Итог действия вне формы, справа внизу. Обратимое действие можно отменить восемь секунд. Ошибку поля сюда не выносим."
      >
        <div className="grid gap-3 lg:grid-cols-2">
          {TOASTS.map((t, i) => (
            <ToastCard
              key={t.text}
              tone={t.tone}
              text={t.text}
              detail={"detail" in t ? t.detail : undefined}
              undo={i === 0 ? { label: "Отменить", onClick: () => setLast("Отменить") } : undefined}
              close={{ label: "Закрыть", onClick: () => setLast("Закрыть") }}
            />
          ))}
        </div>
        {last && (
          <p role="status" className="text-xs text-muted-foreground">
            Нажато «{last}». На этой странице уведомления не исчезают.
          </p>
        )}
      </Item>
      <Item
        id="tooltip"
        code="ui/tooltip"
        text="Поясняет значок под курсором. На телефоне наведения нет, поэтому важное в подсказку не прячем."
      >
        <Stage>
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Наведите курсор</Button>
              </TooltipTrigger>
              <TooltipContent>Последняя сверка вчера в 21:40</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </Stage>
      </Item>
    </Part>
  );
}
