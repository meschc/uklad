import { cn } from "@/lib/utils";
import mark from "./mark.json";

/*
 * Знак Уклада «Четыре места» (Кирилл 25 дек 2026): четыре ячейки под наклоном
 * 15°, между ними сама собой появляется звезда. Общий для витрины и кабинета,
 * поэтому лежит рядом с примитивами, а не в site/.
 *
 * Цвет — постоянный hex, а не токен темы: знак один и тот же во вкладке, в
 * превью ссылки и в шапке, а favicon и og-картинка живут вне сборки и токенов
 * не видят. Форма — в `mark.json`; сменилась — `npm run brand` пересоберёт
 * фавиконы, иконку айфона, логотип админки и превью ссылки.
 */

const LOGO_BLUE = "#2563EB";

/** Плитки по отдельности — при наведении они расходятся (`.brand-tile`). */
const TILES = mark.path
  .split("Z")
  .filter(Boolean)
  .map((d) => `${d}Z`);
const tiles = (fill: string) =>
  TILES.map((d) => <path key={d} d={d} fill={fill} className="brand-tile" />);

type LogoProps = { className?: string; label?: string };

function a11y(label?: string) {
  return label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
}

/**
 * Голый знак — для мелких мест, до 24 px: вкладки, фильтры. Крупнее знак без
 * слова показываем иконкой, `UkladAppTile` (там он белый).
 */
export function UkladIcon({
  className,
  label,
  tone = "blue",
}: LogoProps & { tone?: "blue" | "white" }) {
  return (
    <svg
      viewBox={mark.viewBox}
      width={64}
      height={64}
      focusable="false"
      className={cn("brand-mark h-8 w-auto shrink-0 overflow-visible", className)}
      {...a11y(label)}
    >
      {tiles(tone === "white" ? "#FFFFFF" : LOGO_BLUE)}
    </svg>
  );
}

/**
 * Знак и слово «Уклад» одним рисунком: слово — контуры под тем же наклоном.
 * `blue` — на светлом (знак синий, слово цвета текста), `white` — на синем,
 * целиком белый и без плитки (Кирилл 25 дек), `ghost` — одним цветом текста:
 * крупный полупрозрачный логотип в подвале. `latin` — «Uklad» для английской
 * версии витрины.
 */
export function UkladWordmark({
  className,
  label,
  tone = "blue",
  latin = false,
}: LogoProps & { tone?: "blue" | "white" | "ghost"; latin?: boolean }) {
  const signFill = { blue: LOGO_BLUE, white: "#FFFFFF", ghost: "currentColor" }[tone];
  const wordFill = tone === "white" ? "#FFFFFF" : "currentColor";
  return (
    <svg
      viewBox={latin ? mark.lockupEn : mark.lockup}
      width={122}
      height={28}
      focusable="false"
      className={cn(
        "h-7 w-auto shrink-0",
        // Логотип-фон в подвале обрезан краем экрана и стоит неподвижно.
        tone !== "ghost" && "brand-mark overflow-visible",
        className,
      )}
      {...a11y(label)}
    >
      {tiles(signFill)}
      <path d={latin ? mark.wordEn : mark.word} transform={mark.wordAt} fill={wordFill} />
    </svg>
  );
}
