import type { LucideIcon } from "lucide-react";

/**
 * Схема процесса (Кирилл 28.12). Словами здесь только то, чего код о себе не
 * знает: название шага, место на полотне, что может пойти не так. Остальное
 * хаб читает из кода сам (`codeFacts.ts`): кому шаг разрешён, сроки `{…}`
 * (`values.ts`), какие функции он вызывает и что меняет.
 *
 * Новый шаг в коде (операция стола, команда API) — новая запись здесь в том же
 * PR: `processes.test.ts` упадёт и назовёт, чего не хватает.
 */
export type Step = {
  id: string;
  /** Место на полотне: столбец слева направо, ряд сверху вниз. */
  at: [number, number];
  n?: number;
  icon: LucideIcon;
  title: string;
  sub: string;
  /** Кто делает, если это решает не право роли: продавец, площадка, сам сервер. */
  who?: string;
  /** Право роли, если шаг не операция стола (у операций право известно из кода). */
  perm?: string;
  rows: [string, string][];
  tone?: "end" | "bad" | "todo";
  /** Входы в код: операции стола, адреса API, функции (`файл.js#функция`, `sql:функция`). */
  ops?: string[];
  api?: string[];
  code?: string[];
  /** Узел карты продукта: у несделанного шага статус берётся оттуда. */
  node?: string;
  /** Схема, где этот шаг раскрыт подробно. */
  opens?: string;
  more: string;
  risks?: string[];
};

/**
 * `over` — обход: линия идёт поверх карточек, которые можно пропустить.
 * `under` — ход назад под карточками; число — глубина, чтобы линии не слились.
 */
export type Link = {
  from: string;
  to: string;
  kind?: "bad" | "fast" | "todo" | "back";
  label?: string;
  over?: boolean;
  under?: 1 | 2 | 3;
};

export type Process = {
  id: string;
  group: string;
  title: string;
  sub: string;
  /** Сделан не весь (`part`) или ещё нет (`none`): что осталось — в узле карты `node`. */
  ready?: "part" | "none";
  node?: string;
  steps: Step[];
  links: Link[];
};

/** Линии основного хода: каждый шаг к следующему. */
export const chain = (...ids: string[]): Link[] =>
  ids.slice(1).map((to, i) => ({ from: ids[i], to }));
export const bad = (from: string, to: string, label?: string): Link => ({
  from,
  to,
  kind: "bad",
  label,
});
/** Товар едет назад: под карточками, к размещению или в спорное. */
export const back = (from: string, to: string, label?: string, under: 1 | 2 | 3 = 1): Link => ({
  from,
  to,
  kind: "back",
  label,
  under,
});
export const todo = (from: string, to: string, label?: string): Link => ({
  from,
  to,
  kind: "todo",
  label,
});
