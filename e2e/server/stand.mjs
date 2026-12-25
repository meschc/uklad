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

/**
 * Компания с товаром для гонки кабинета и стола (`goods-race.spec.ts`): короб
 * с десятью штуками на полке, одна из них — в «Спорном», и заявки на сборку.
 */
async function buildGoodsCompany() {
  const boss = await stand.owner("own-goods@example.com", "10.9.4.1");
  const shelves = [{ id: "sh1", cells: 2 }];
  const modules = [{ id: "m1", type: "section", x: 0, y: 0, w: 2, h: 1, shelves }];
  const box = (id, n, lines, address) => ({
    id,
    barcode: `UK-BOX-00000${n}`,
    createdAt: 1,
    lines,
    ...(address ? { address } : {}),
  });
  const request = (id, qty, truckDate, note = "Тула") => ({
    id,
    productId: "g1",
    qty,
    truckDate,
    status: "new",
    note,
    createdAt: 1,
    updatedAt: 1,
  });
  await stand.writeCabinet(boss, {
    warehouse: {
      id: "g-wh",
      name: "Склад Товар",
      floors: [{ id: "g-fl", name: "Этаж 1", modules }],
      staff: [{ id: "g-st", name: "Пётр", role: "Кладовщик" }],
      partners: [{ id: "g-p", name: "Ромашка" }],
    },
    activeFloorId: "g-fl",
    account: { name: "ООО Товар", inn: "7900000001" },
    products: [
      {
        id: "g1",
        name: "Кружка",
        sku: "CUP-1",
        barcode: "4600000000059",
        warehouseId: "g-wh",
        partnerId: "g-p",
      },
    ],
    placements: {},
    boxes: [
      box("g-shelf", 1, [{ productId: "g1", qty: 10 }], {
        floorId: "g-fl",
        moduleId: "m1",
        shelfIndex: 0,
        cellIndex: 0,
      }),
      box("g-tote", 2, []),
      box("g-side", 3, []),
    ],
    requests: [
      request("g-r1", 3, 1),
      request("g-r2", 2, 2),
      request("g-r3", 1, 3, "Казань"),
      request("g-r4", 1, 4, "Пермь"),
    ],
    disputes: [
      {
        id: "g-d1",
        kind: "not_packable",
        boxId: "g-shelf",
        toteCode: "UK-BOX-000001",
        productId: "g1",
        qty: 1,
        raisedBy: "g-st",
        raisedAt: 1,
      },
    ],
  });
  const badge = await stand.post("/api/cabinet/badges/issue", {
    ...boss,
    body: { staffRef: "g-st" },
  });
  if (badge.status !== 200) throw new Error(`бейдж: ${badge.status} ${badge.text}`);
  return { email: boss.email, org: boss.org, badge: badge.json.code };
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
const goods = await buildGoodsCompany();
const pick = ({ email, org }) => ({ email, org });
world = {
  password: PW,
  sees: SEES,
  marks: MARKS,
  invite: w.pendingInvite,
  desk,
  goods,
  people: Object.fromEntries(
    [...Object.entries(w.people), ["ownB", w.ownB]].map(([k, v]) => [k, pick(v)]),
  ),
};
console.log(`[stand] мир готов, сервер на ${stand.base}`);

const stop = () => stand.stop().finally(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
