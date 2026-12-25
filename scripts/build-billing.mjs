// Расчёт услуг продавцам для сервера: `src/lib/billing.ts` со всеми правилами
// одним файлом CommonJS. Сервер собирается в образ без `src/`, поэтому файл
// лежит в репозитории; что он свежий, проверяет `billing.bundle.test.ts`.
//
//   npm run billing
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
export const OUT = `${root}server/api/src/generated/billing.js`;

export async function bundleBilling() {
  const out = await build({
    absWorkingDir: root,
    entryPoints: ["src/lib/billing.ts"],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    target: "node22",
    charset: "utf8",
    legalComments: "none",
    banner: { js: "// Собрано из src/lib/billing.ts: `npm run billing`. Руками не править." },
  });
  return out.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, await bundleBilling());
  console.log("server/api/src/generated/billing.js собран");
}
