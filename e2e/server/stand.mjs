// Сервер для прогона кабинета в браузере (`playwright.server.config.ts`):
// настоящий Postgres, весь кабинет и мир проверки прав — тот же, что у
// матрицы `server/api/test/roleMatrix.pg.test.mjs`. Мир строится сразу после
// запуска; пока он не готов, `/api/__stand/world` отвечает 503 — Playwright
// ждёт 2xx, а тесты берут оттуда почты людей и
// правило «кто какие метки видит». Пароль у всех один (`PW`
// стенда), база — своя на прогон.
//
//   PG_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres node e2e/server/stand.mjs
/* global process, console */
import { startStand, PW } from "../../server/api/test/stand.mjs";
import { buildWorld, SEES, MARKS } from "../../server/api/test/roleWorld.mjs";

const ORIGIN = process.env.STAND_ORIGIN ?? "http://localhost:4175";
const PORT = Number(process.env.STAND_PORT ?? 8080);

let world = null;
const stand = await startStand({
  origin: ORIGIN,
  port: PORT,
  extra: async (req, res, url) => {
    if (url.pathname !== "/api/__stand/world") return false;
    res.writeHead(world ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify(world ?? { ready: false }));
    return true;
  },
});
const w = await buildWorld(stand);
const pick = ({ email, org }) => ({ email, org });
world = {
  password: PW,
  sees: SEES,
  marks: MARKS,
  invite: w.pendingInvite,
  people: Object.fromEntries(
    [...Object.entries(w.people), ["ownB", w.ownB]].map(([k, v]) => [k, pick(v)]),
  ),
};
console.log(`[stand] мир готов, сервер на ${stand.base}`);

const stop = () => stand.stop().finally(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
