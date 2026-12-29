import { c, type Copy } from "../../lib/copy";

/**
 * Что показывает страница /ds — роли цвета и ступени кегля.
 *
 * Значений здесь нет намеренно: образец красится той же переменной из
 * `src/index.css`, что и кабинет, поэтому страница не может разойтись с
 * кодом. Сменили токен — образец сменился сам, вместе с тёмной темой.
 * `raw` — переменная уже целый цвет (`--hairline: hsl(...)`), остальные —
 * тройка HSL, её оборачивает `hsl()`.
 */
export interface ColorToken {
  name: string;
  role: Copy;
  raw?: boolean;
}

export interface ColorGroup {
  title: Copy;
  tokens: ColorToken[];
}

export const COLOR_GROUPS: ColorGroup[] = [
  {
    title: c("Цвет по роли", "Colour by role"),
    tokens: [
      { name: "primary", role: c("Главное действие, ссылка", "Main action, link") },
      { name: "success", role: c("Готово, сошлось", "Done, matches") },
      { name: "warning", role: c("Внимание, ждёт решения", "Attention, needs a decision") },
      { name: "destructive", role: c("Ошибка, удаление", "Error, deletion") },
    ],
  },
  {
    title: c("Поверхности и текст", "Surfaces and text"),
    tokens: [
      { name: "background", role: c("Фон страницы", "Page background") },
      { name: "card", role: c("Карточка, панель", "Card, panel") },
      { name: "muted", role: c("Подложка, неактивное", "Underlay, inactive") },
      { name: "shell", role: c("Рамка кабинета", "Cabinet frame") },
      { name: "foreground", role: c("Основной текст", "Body text") },
      { name: "muted-foreground", role: c("Второстепенный текст", "Secondary text") },
    ],
  },
  {
    title: c("Линии и подсветка", "Lines and highlights"),
    tokens: [
      { name: "border", role: c("Рамка контрола", "Control border") },
      { name: "hairline", role: c("Разделитель строк", "Row divider"), raw: true },
      { name: "frame", role: c("Кромка блока", "Block edge"), raw: true },
      { name: "stroke", role: c("Обводка при наведении", "Hover outline"), raw: true },
      { name: "wash", role: c("Подсветка строки", "Row highlight"), raw: true },
    ],
  },
];

export const swatch = (t: ColorToken) => (t.raw ? `var(--${t.name})` : `hsl(var(--${t.name}))`);

/** Ступени кегля из `tailwind.config.js`: класс и размер, интерлиньяж — свой у ступени. */
export const TYPE_SCALE = [
  { cls: "text-4xl", size: "36 / 40" },
  { cls: "text-2xl", size: "24 / 32" },
  { cls: "text-lg", size: "18 / 28" },
  { cls: "text-base", size: "16 / 24" },
  { cls: "text-sm", size: "14 / 20" },
  { cls: "text-xs", size: "12 / 16" },
  { cls: "text-2xs", size: "10 / 14" },
] as const;
