/**
 * Знак Уклада во все файлы вне сборки: `npm run brand`.
 *
 * Источник один — `src/components/brand/mark.json`, его же рисует `UkladIcon`.
 * Раньше копии (фавикон, иконка айфона, логотип админки, превью ссылки)
 * правили руками, и превью отстало от шапки на одну версию логотипа. Сменился
 * знак — меняем json и запускаем скрипт, результат кладём в тот же коммит.
 */
/* global document */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const root = new URL("../", import.meta.url);
const file = (path) => new URL(path, root);
const mark = JSON.parse(readFileSync(file("src/components/brand/mark.json"), "utf8"));

const BLUE = "#2563EB";
const [minX, minY, side] = mark.viewBox.split(" ").map(Number);

/** Знак по центру квадрата: `size` — сторона холста, `share` — доля под знак. */
function centered(size, share, path = mark.path) {
  const k = +((size * share) / side).toFixed(4);
  const shift = (min) => +(size / 2 - (min + side / 2) * k).toFixed(3);
  return `<path transform="translate(${shift(minX)} ${shift(minY)}) scale(${k})" d="${path}" fill="${BLUE}"/>`;
}

const svg = (size, body, attrs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"${attrs}>${body}</svg>`;
const NOTE = "<!-- Собрано `npm run brand` из src/components/brand/mark.json -->\n";

// Сетка 32×32: в ней рисует счётчик непрочитанного `src/lib/tabBadge.ts`.
// Мелкая форма — с широкими швами: обычные на 16 px слипаются.
const favicon = svg(32, centered(32, 1, mark.small), ' width="32" height="32"');
writeFileSync(file("public/favicon.svg"), `${NOTE}${favicon}\n`);
writeFileSync(
  file("server/api/src/admin/assets/logo.svg"),
  `${svg(36, `<rect width="36" height="36" rx="10" fill="#FFFFFF"/>${centered(36, 0.78)}`, ' width="36" height="36"')}\n`,
);

// Превью ссылки: знак и слово стоят между метками, остальное не трогаем.
const lockup = `<!-- знак -->
  <g transform="translate(72 56)">${centered(64, 1)}</g>
  <path transform="translate(133.3 106.5) scale(0.52)" d="${mark.word}" fill="#1B1E23"/>
  <!-- /знак -->`;
const og = readFileSync(file("public/og.svg"), "utf8").replace(
  /<!-- знак -->[\s\S]*<!-- \/знак -->/,
  () => lockup,
);
writeFileSync(file("public/og.svg"), og);

const font = (set) => readFileSync(file(`public/fonts/medeo-sans-${set}.woff2`)).toString("base64");
const faces = ["cyrillic", "latin"]
  .map(
    (set) =>
      `@font-face{font-family:Medeo-${set};src:url(data:font/woff2;base64,${font(set)});font-weight:100 900}`,
  )
  .join("");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
async function shoot(markup, width, height, transparent = false) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<style>${faces}body{margin:0}svg{display:block}text{font-family:Medeo-cyrillic,Medeo-latin}</style>${markup}`,
  );
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ omitBackground: transparent });
  await page.close();
  return png;
}

// Иконку айфона скругляет сама система: углы закрашены, фон белый.
writeFileSync(
  file("public/apple-touch-icon.png"),
  await shoot(
    svg(180, `<rect width="180" height="180" fill="#FFFFFF"/>${centered(180, 0.64)}`),
    180,
    180,
  ),
);
writeFileSync(file("public/og.png"), await shoot(og, 1200, 630));

// ICO — заголовок из 22 байт и PNG 32×32 внутри.
const png = await shoot(favicon, 32, 32, true);
const head = Buffer.alloc(22);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(1, 4);
head.writeUInt8(32, 6);
head.writeUInt8(32, 7);
head.writeUInt16LE(1, 10);
head.writeUInt16LE(32, 12);
head.writeUInt32LE(png.length, 14);
head.writeUInt32LE(22, 18);
writeFileSync(file("public/favicon.ico"), Buffer.concat([head, png]));

await browser.close();
