import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "../Reveal";
import { QuestionsArt, ScatteredArt, TasksArt } from "./FamiliarArt";
import { ru, useT, type Copy } from "../../lib/copy";

const T = {
  title: ru("Знакомо?"),
  statement: ru(
    "Типовые программы рассчитаны на усреднённый склад, и процессы приходится менять под программу.",
  ),
  statementAccent: ru("В Укладе наоборот: система подстраивается под то, как вы работаете."),
};

const PAINS: { title: Copy; body: Copy; art: ReactNode }[] = [
  {
    title: ru("Учёт в Excel, чатах и разных программах"),
    body: ru(
      "Чтобы найти товар, проверить остаток, провести приёмку или отгрузку, приходится сверять несколько источников.",
    ),
    art: <ScatteredArt />,
  },
  {
    title: ru("Задачи ставятся устно, часы считаются отдельно"),
    body: ru(
      "Кто что сделал, не фиксируется. Рабочее время ведётся в другой программе или не ведётся вовсе.",
    ),
    art: <TasksArt />,
  },
  {
    title: ru("Ответы клиентам ищут по чатам"),
    body: ru(
      "Чтобы ответить про остатки и отгрузки, сотрудник ищет переписку в мессенджерах или вспоминает звонки.",
    ),
    art: <QuestionsArt />,
  },
];

/**
 * Боль склада тремя колонками с рисунками и полоса-вывод под ними.
 *
 * Заголовок «Знакомо?», а не утверждение о складе (19 окт): утверждение
 * звучало как упрёк, вопрос предлагает узнать себя.
 */
export function Familiar() {
  const t = useT();

  return (
    <>
      <section className="mx-auto mt-24 max-w-[1280px] px-5 sm:mt-32 sm:px-10">
        <Reveal>
          <h2 className="wh-h2 text-center">{t(T.title)}</h2>
        </Reveal>
        <div className="mt-12 grid grid-cols-1 border-t border-[var(--wh-line)] sm:mt-16 lg:grid-cols-3">
          {PAINS.map((p, i) => (
            <Reveal
              key={p.title.ru}
              delay={i * 80}
              className={cn(
                "border-[var(--wh-line)] py-8 lg:pb-2 lg:pt-10",
                i < PAINS.length - 1 && "border-b lg:border-b-0 lg:border-r",
                i === 0 && "lg:pr-8",
                i === 1 && "lg:px-8",
                i === 2 && "lg:pl-8",
              )}
            >
              {/* Иллюстрации всех блоков лендинга — на одной серой плашке:
                  белые детали, синий акцент (Кирилл 31 окт: «где-то с
                  заливкой, где-то без»). Та же плашка в «Как проходит
                  подключение» и в «Товар, сотрудники и селлеры». */}
              <div
                aria-hidden
                className="relative h-[210px] overflow-hidden rounded-3xl bg-[var(--wh-soft)] text-[13px]"
              >
                {p.art}
              </div>
              <h3 className="mt-7 text-[22px] font-medium tracking-[-0.02em]">{t(p.title)}</h3>
              <p className="wh-muted mt-2.5 text-base leading-relaxed">{t(p.body)}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-[1280px] px-5 sm:mt-32 sm:px-10">
        <div className="rounded-[24px] bg-[var(--wh-soft)] sm:rounded-[32px]">
          <Reveal className="mx-auto max-w-[1040px] px-5 py-16 text-center sm:px-10 sm:py-24">
            <p className="text-[clamp(24px,2.8vw,40px)] leading-[1.2] tracking-[-0.025em] [text-wrap:balance]">
              {t(T.statement)} <span className="text-[var(--wh-blue)]">{t(T.statementAccent)}</span>
            </p>
          </Reveal>
        </div>
      </section>
    </>
  );
}
