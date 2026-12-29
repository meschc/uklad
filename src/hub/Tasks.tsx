import { useState } from "react";
import { Check, ChevronLeft, Copy, ExternalLink, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { markStep, openable, type HubMap, type Task } from "./data";
import { daysLeft, doneSteps, dueWord, isDone, openTasks, waits } from "./taskRules";

/**
 * «Задачи» — что Кирилл делает руками, по шагам: что открыть, что скопировать,
 * что должно получиться (образец — хаб проекта «Я», Кирилл 28.12). Всё лежит
 * файлами на Mac, поэтому открывается и без сети; отметки уходят при случае.
 */

const PAGE = "max-w-4xl";

export function Tasks({ map, at, onGo }: { map: HubMap; at: string; onGo: (id: string) => void }) {
  const task = map.tasks.find((t) => t.id === at);
  if (task) return <TaskPage key={task.id} map={map} task={task} onBack={() => onGo("root")} />;
  const later = map.tasks.filter((t) => waits(t) && !isDone(map, t));
  const done = map.tasks.filter((t) => isDone(map, t));
  return (
    <div className={PAGE}>
      <TaskList map={map} tasks={openTasks(map)} onOpen={onGo} />
      {!!later.length && <Group title="Потом" />}
      <TaskList map={map} tasks={later} onOpen={onGo} />
      {!!done.length && <Group title="Готово" />}
      <TaskList map={map} tasks={done} onOpen={onGo} />
    </div>
  );
}

const Group = ({ title }: { title: string }) => (
  <h2 className="mb-1 mt-8 text-xs text-muted-foreground">{title}</h2>
);

export function TaskList({
  map,
  tasks,
  onOpen,
  short,
}: {
  map: HubMap;
  tasks: Task[];
  onOpen: (id: string) => void;
  /** На главной: без пояснения, только название, срок и счёт шагов. */
  short?: boolean;
}) {
  return (
    <ul className="border-t border-border">
      {tasks.map((t) => {
        const done = doneSteps(map, t).size;
        const all = t.steps.length;
        return (
          <li key={t.id} className="border-b border-border">
            <button
              type="button"
              onClick={() => onOpen(t.id)}
              className="group flex w-full items-start gap-6 py-3 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium group-hover:text-primary">
                  {t.title}
                </span>
                {!short && t.note && (
                  <span className="mt-1 block max-w-[70ch] text-pretty text-sm text-muted-foreground">
                    {t.note}
                  </span>
                )}
                {waits(t) && (
                  <span className="mt-1 block text-xs text-muted-foreground">{waits(t)}</span>
                )}
              </span>
              <span className="flex w-32 shrink-0 flex-col items-end gap-1.5 text-right text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {done === all ? "готово" : `${done} из ${all}`}
                </span>
                <span className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${(done / all) * 100}%` }}
                  />
                </span>
                {t.due && done < all && <Due due={t.due} />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const Due = ({ due }: { due: string }) => (
  <span className={cn(daysLeft(due) <= 0 && "text-destructive")}>{dueWord(due)}</span>
);

function TaskPage({ map, task, onBack }: { map: HubMap; task: Task; onBack: () => void }) {
  // Отметка видна сразу, а файл догоняет: ответ хаба ждать незачем.
  const [mine, setMine] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const saved = doneSteps(map, task);
  const on = (id: string) => mine[id] ?? saved.has(id);
  const next = task.steps.find((s) => !on(s.id))?.id;
  const [opened, setOpened] = useState<string | null>(null);
  const shown = opened ?? next;
  const done = task.steps.filter((s) => on(s.id)).length;

  const toggle = async (id: string) => {
    const v = !on(id);
    setMine((m) => ({ ...m, [id]: v }));
    setOpened(null);
    const ok = await markStep(task.id, id, v).then(
      (r) => r.ok,
      () => false,
    );
    setFailed(!ok);
    if (!ok) setMine((m) => ({ ...m, [id]: !v }));
  };

  return (
    <div className={PAGE}>
      <Button size="sm" variant="ghost" onClick={onBack} className="-ml-2 mb-3">
        <ChevronLeft /> Все задачи
      </Button>
      <div className="flex items-baseline gap-4">
        <h2 className="min-w-0 flex-1 text-balance text-2xl font-semibold tracking-tight">
          {task.title}
        </h2>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
          {done} из {task.steps.length}
        </span>
      </div>
      {task.due && done < task.steps.length && (
        <p className="mt-1 text-sm">
          <Due due={task.due} />
        </p>
      )}
      {task.note && (
        <p className="mt-2 max-w-[70ch] text-pretty text-sm text-muted-foreground">{task.note}</p>
      )}
      {failed && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Отметка не сохранилась. Проверьте, что хаб запущен, и нажмите ещё раз.
        </p>
      )}
      <ol className="mt-5 border-t border-border">
        {task.steps.map((s, i) => (
          <li key={s.id} className="flex gap-3 border-b border-border py-3">
            <button
              type="button"
              role="checkbox"
              aria-checked={on(s.id)}
              aria-label={`Сделано: ${s.title}`}
              onClick={() => void toggle(s.id)}
              className={cn(
                "mt-px flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums transition-colors",
                on(s.id)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input text-muted-foreground hover:border-primary hover:text-primary",
              )}
            >
              {on(s.id) ? <Check className="size-3.5" /> : i + 1}
            </button>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                aria-expanded={s.id === shown}
                onClick={() => setOpened(s.id === shown ? "" : s.id)}
                className={cn(
                  "w-full py-0.5 text-left text-sm font-medium hover:text-primary",
                  on(s.id) && "text-muted-foreground line-through decoration-border",
                )}
              >
                {s.title}
              </button>
              {s.id === shown && (
                <div className="animate-expand-in">
                  {s.d && (
                    <p className="mt-1 max-w-[70ch] text-pretty text-sm text-muted-foreground">
                      {s.d}
                    </p>
                  )}
                  {s.copy && <CopyBox text={s.copy} />}
                  {(s.href || s.doc) && (
                    <Button asChild size="sm" variant="outline" className="mt-3">
                      {s.href ? (
                        <a href={openable(s.href)} target="_blank" rel="noreferrer">
                          <ExternalLink /> {s.open ?? "Открыть"}
                        </a>
                      ) : (
                        <a href={`#docs/${encodeURIComponent(s.doc!)}`}>
                          <FileText /> {s.open ?? "Открыть документ"}
                        </a>
                      )}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Готовый текст с кнопкой «Скопировать». */
function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="mt-3 max-w-[70ch] rounded-lg border border-border bg-muted/50">
      <p className="whitespace-pre-wrap p-3 text-sm leading-relaxed">{text}</p>
      <Button size="sm" variant="ghost" onClick={copy} className="mb-1 ml-1">
        {copied ? <Check /> : <Copy />} {copied ? "Скопировано" : "Скопировать"}
      </Button>
    </div>
  );
}
