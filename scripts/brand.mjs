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
/** Каёмка иконок с белым фоном: видна и на белой, и на чёрной вкладке. */
const EDGE = "#C3C9D2";
const [minX, minY, side] = mark.viewBox.split(" ").map(Number);

/** Знак по центру квадрата: `size` — сторона холста, `share` — доля под знак. */
function centered(size, share, path = mark.path, fill = BLUE) {
  const k = +((size * share) / side).toFixed(4);
  const shift = (min) => +(size / 2 - (min + side / 2) * k).toFixed(3);
  return `<path transform="translate(${shift(minX)} ${shift(minY)}) scale(${k})" d="${path}" fill="${fill}"/>`;
}

const svg = (size, body, attrs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"${attrs}>${body}</svg>`;
const NOTE = "<!-- Собрано `npm run brand` из src/components/brand/mark.json -->\n";

// Сетка 32×32: в ней рисует счётчик непрочитанного `src/lib/tabBadge.ts`.
// Мелкая форма — с широкими швами: обычные на 16 px слипаются.
// В таком размере градиент — грязь, поэтому фон белый, а чтобы белая плитка не
// пропадала на светлой вкладке, вокруг узкая серая каёмка (Кирилл 28 дек).
const favicon = svg(
  32,
  `<rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7.5" fill="#FFFFFF" stroke="${EDGE}" stroke-width="1.5"/>${centered(32, 0.72, mark.small)}`,
  ' width="32" height="32"',
);
writeFileSync(file("public/favicon.svg"), `${NOTE}${favicon}\n`);
// Админке — та же иконка вкладки своей копией: папку `public` её сервер не видит.
writeFileSync(file("server/api/src/admin/assets/favicon.svg"), `${NOTE}${favicon}\n`);

// Логотип админки — та же иконка, что `UkladAppTile`: белый знак на градиенте.
// Админка отдаёт его картинкой и стилей сайта не видит, поэтому `.brand-glow`
// пересказан здесь градиентами SVG. Сменили его в `index.css` — правим и тут.
const shape = /\.brand-icon \{[\s\S]*?d='(M[^']+Z)'/.exec(
  readFileSync(file("src/index.css"), "utf8"),
)[1];
const admin = svg(
  36,
  `<defs><linearGradient id="a" x1=".342" y1="-.091" x2=".658" y2="1.091"><stop offset=".14" stop-color="#1536A8"/><stop offset=".5" stop-color="#2563EB"/><stop offset=".78" stop-color="#1F55DE"/></linearGradient><radialGradient id="b" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(70 104) rotate(-13) scale(92 38)"><stop stop-color="#D3ECFF"/><stop offset=".45" stop-color="#5CB2FF"/><stop offset="1" stop-color="#5CB2FF" stop-opacity="0"/></radialGradient></defs><g transform="scale(.36)"><path d="${shape}" fill="url(#a)"/><path d="${shape}" fill="url(#b)"/></g>${centered(36, 0.62, mark.path, "#FFFFFF")}`,
  ' width="36" height="36"',
);
writeFileSync(file("server/api/src/admin/assets/logo.svg"), `${admin}\n`);

// Превью ссылки: знак и слово стоят между метками, остальное не трогаем.
const lockup = `<!-- знак -->
  <g transform="translate(72 56)">${centered(64, 1, mark.path, "#FFFFFF")}</g>
  <path transform="translate(133.3 106.5) scale(0.52)" d="${mark.word}" fill="#FFFFFF"/>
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
  .join("")
  // Адрес ячейки на превью набран моноширинным, как в кабинете.
  .concat(
    `@font-face{font-family:Medeo-mono;src:url(data:font/woff2;base64,${readFileSync(file("public/fonts/medeo-mono-latin.woff2")).toString("base64")});font-weight:100 900}`,
  );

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

// Иконка телефона — белый знак на фирменном градиенте. Углы закрашены: их
// скругляет сама система. Стили берём из `index.css`, второй копии градиента нет.
const glow = /\.brand-glow \{[\s\S]*?\n\}\n\.brand-glow::before \{[\s\S]*?\n\}/.exec(
  readFileSync(file("src/index.css"), "utf8"),
)[0];
writeFileSync(
  file("public/apple-touch-icon.png"),
  await shoot(
    `<style>${glow}</style><div class="brand-glow" style="width:180px;height:180px">${svg(180, centered(180, 0.62, mark.path, "#FFFFFF"))}</div>`,
    180,
    180,
  ),
);
writeFileSync(
  file("public/og.png"),
  await shoot(
    `<style>${glow}</style><div class="brand-glow" style="width:1200px;height:630px">${og}</div>`,
    1200,
    630,
  ),
);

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
