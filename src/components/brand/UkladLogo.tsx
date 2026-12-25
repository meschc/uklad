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

export const LOGO_BLUE = "#2563EB";
type LogoProps = { className?: string; label?: string };

function a11y(label?: string) {
  return label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
}

/** Знак: синий на светлом. На тёмном и синем — внутри белой плитки `UkladAppTile`. */
export function UkladIcon({ className, label }: LogoProps) {
  return (
    <svg
      viewBox={mark.viewBox}
      width={64}
      height={64}
      focusable="false"
      className={cn("h-8 w-auto shrink-0", className)}
      {...a11y(label)}
    >
      <path d={mark.path} fill={LOGO_BLUE} />
    </svg>
  );
}
