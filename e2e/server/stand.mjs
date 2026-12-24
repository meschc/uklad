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

/**
 * Своя компания для привязки и отвязки стола (`desk-unbind.spec.ts`): два
 * склада, на втором — начальник с бейджем. Отдельно от мира ролей: привязка
 * дописывает в кабинет устройство, а роли сверяются параллельно.
 */
async function buildDeskCompany() {
  const boss = await stand.owner("own-desk@example.com", "10.9.3.1");
  const wh = (id, name, staff) => ({
    id,
    name,
    floors: [{ id: `fl-${id}`, name: "Этаж 1", modules: [] }],
    staff,
    partners: [],
  });
  await stand.writeCabinet(boss, {
    warehouse: wh("d1", "Склад Север", []),
    otherWarehouses: [
      wh("d2", "Склад Юг", [{ id: "st-desk", name: "Ольга", role: "Начальник склада" }]),
    ],
    activeFloorId: "fl-d1",
    account: { name: "ООО Столы", inn: "7900000000" },
    products: [],
    placements: {},
  });
  const { roles } = (await stand.call("GET", "/api/team", boss)).json;
  const chief = roles.find((r) => r.name === "Начальник склада" && r.warehouseRef === "d2");
  const role = { staffRef: "st-desk", roleId: chief.id };
  const set = await stand.post("/api/team/desk-role", { ...boss, body: role });
  if (set.status !== 200) throw new Error(`роль за столом: ${set.status} ${set.text}`);
  const badge = await stand.post("/api/cabinet/badges/issue", {
    ...boss,
    body: { staffRef: "st-desk" },
  });
  return { email: boss.email, badge: badge.json.code };
}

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
const desk = await buildDeskCompany();
const pick = ({ email, org }) => ({ email, org });
world = {
  password: PW,
  sees: SEES,
  marks: MARKS,
  invite: w.pendingInvite,
  desk,
  people: Object.fromEntries(
    [...Object.entries(w.people), ["ownB", w.ownB]].map(([k, v]) => [k, pick(v)]),
  ),
};
console.log(`[stand] мир готов, сервер на ${stand.base}`);

const stop = () => stand.stop().finally(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
