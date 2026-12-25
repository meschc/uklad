import { test, expect, type Page } from "@playwright/test";
import { rememberCopy, reopenedOn } from "./copy";

/**
 * Руководитель и стол двигают один и тот же товар в одну минуту — в двух
 * живых браузерах. Запись руководителя уходит на сервер через несколько
 * секунд, стол за это время успевает сканировать. Было: товар задваивался, а
 * отмена заявки молча пропадала.
 */
interface World {
  password: string;
  goods: { email: string; org: string; badge: string };
}
interface Cabinet {
  boxes: { id: string; lines: { productId: string; qty: number }[] }[];
  requests: { id: string; status: string; pickedQty?: number }[];
}

// Компания одна на оба сценария: рядом они сдвигали бы друг другу версию.
test.describe.configure({ mode: "serial" });

let world: World;
test.beforeAll(async ({ request }) => {
  world = await (await request.get("/api/__stand/world")).json();
});

async function signIn(page: Page) {
  await rememberCopy(page);
  await page.goto("/app/");
  await page.locator('input[type="email"]').fill(world.goods.email);
  await page.locator('input[type="password"]').fill(world.password);
  await page.locator('button[type="submit"]').click();
  await reopenedOn(page, world.goods);
  await page.waitForLoadState("networkidle");
}

async function scan(page: Page, code: string) {
  const field = page.getByRole("textbox").first();
  await field.fill(code);
  await field.press("Enter");
}

const cabinet = async (page: Page): Promise<Cabinet> =>
  (
    await (
      await page.request.get("/api/cabinet/snapshot", {
        headers: { "X-Uklad-Org": world.goods.org },
      })
    ).json()
  ).snapshot.data;
const stock = (c: Cabinet) =>
  Object.fromEntries(c.boxes.map((b) => [b.id, b.lines.reduce((n, l) => n + l.qty, 0)]));

/** Отменить новую заявку направления, как это делает руководитель. */
async function cancelOrder(page: Page, to = "Тула") {
  await page.getByRole("button", { name: /^Все активные/ }).click();
  await page.getByText(to).first().click();
  await page.getByRole("button", { name: "Отменить заявку" }).click();
}

const startNext = (page: Page) =>
  page
    .getByRole("button", { name: /Начать|Собирать/ })
    .last()
    .click();

test("правка руководителя во время сборки товар не задваивает, отмена не теряется", async ({
  browser,
}) => {
  const boss = await (await browser.newContext()).newPage();
  const desk = await (await browser.newContext()).newPage();

  // Стол сборки: привязка, бейдж, смена, тара и место.
  await signIn(desk);
  await desk.goto("/app/?role=warehouse&view=workstation");
  await desk.locator("form input").first().fill("ТСД сборки");
  await desk.getByRole("combobox").first().click();
  await desk.getByRole("option", { name: "Сборка", exact: true }).click();
  await desk.getByRole("button", { name: "Привязать", exact: true }).click();
  await reopenedOn(desk, "desk");
  await desk.waitForLoadState("networkidle");
  await scan(desk, world.goods.badge);
  await desk.getByRole("button", { name: "Начать смену" }).last().click();
  await startNext(desk);
  await scan(desk, "UK-BOX-000002");
  await scan(desk, "UK-BOX-000001");

  // Руководитель открыл кабинет до первого скана.
  await signIn(boss);
  await boss.goto("/app/?role=warehouse&view=tasks");
  await boss.getByRole("button", { name: /^Подтверждения/ }).click();
  await boss.getByRole("button", { name: /^Переложить/ }).click();
  await boss.locator("form").getByRole("combobox").click();
  await boss.getByRole("option", { name: "UK-BOX-000003" }).click();
  await boss.locator("form button[type=submit]").click();

  // Запись уйдёт через несколько секунд, стол успевает раньше.
  await scan(desk, "4600000000059");
  await expect
    .poll(async () => (await cabinet(boss)).requests.find((r) => r.id === "g-r1")?.pickedQty ?? 0)
    .toBe(1);
  await expect(boss.getByText(/Движение\sтовара\sне\sзаписано/)).toBeVisible({ timeout: 15_000 });
  // Скан остался, перекладка не легла ни наполовину: десять штук и открытое спорное.
  await expect(boss.getByRole("button", { name: /^Переложить/ })).toBeVisible();
  expect(stock(await cabinet(boss))).toEqual({ "g-shelf": 9, "g-tote": 1, "g-side": 0 });

  // Первая заявка собрана, стол берёт вторую — руководитель в эту минуту её
  // отменяет: отмена остаётся, снятая штука лежит в таре.
  await scan(desk, "4600000000059");
  await scan(desk, "4600000000059");
  await startNext(desk);
  await scan(desk, "UK-BOX-000001");
  await expect.poll(async () => stock(await cabinet(boss))["g-tote"]).toBe(3);
  await cancelOrder(boss);
  await scan(desk, "4600000000059");
  await expect.poll(async () => stock(await cabinet(boss))["g-tote"]).toBe(4);
  await expect
    .poll(async () => (await cabinet(boss)).requests.find((r) => r.id === "g-r2")?.status, {
      timeout: 15_000,
    })
    .toBe("cancelled");
  expect(stock(await cabinet(boss))).toEqual({ "g-shelf": 6, "g-tote": 4, "g-side": 0 });
  // Иначе обе страницы живут и во втором сценарии и двигают версию компании.
  await Promise.all([boss.context().close(), desk.context().close()]);
});

/** Испортить записи кабинета: в пустой таре — пять штук из ниоткуда. */
async function spoil(page: Page, times: number) {
  const sent = { count: 0 };
  await page.route("**/api/cabinet/snapshot/changes", async (route) => {
    sent.count += 1;
    if (sent.count > times) return route.continue();
    const body = route.request().postDataJSON();
    const side = { w: "g-wh", d: "boxes" };
    const lines = [{ productId: "g1", qty: 5 }];
    const data = { id: "g-side", barcode: "UK-BOX-000003", createdAt: 1, lines };
    body.slots.push(side);
    body.upsert.push({ ...side, ref: "g-side", pos: 2, data });
    return route.continue({ postData: JSON.stringify(body) });
  });
  return sent;
}

test("браузер прислал лишний товар: сервер не принял, остальная правка записалась", async ({
  browser,
}) => {
  const boss = await (await browser.newContext()).newPage();
  await signIn(boss);
  await boss.goto("/app/?role=warehouse&view=tasks");
  await boss.waitForLoadState("networkidle");
  const before = stock(await cabinet(boss));
  const status = async (id: string) =>
    (await cabinet(boss)).requests.find((r) => r.id === id)?.status;

  await spoil(boss, 1);
  await cancelOrder(boss, "Казань");
  await expect(boss.getByText(/количество\sне\sсошлось/)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => status("g-r3"), { timeout: 15_000 }).toBe("cancelled");
  expect(stock(await cabinet(boss))).toEqual(before);

  // Браузер портит каждую запись: кабинет берёт данные с сервера и не шлёт
  // отклонённое по кругу.
  await boss.unroute("**/api/cabinet/snapshot/changes");
  const sent = await spoil(boss, Infinity);
  // Склад сканирует и двигает версию, пока страница перезагружается: первый
  // снимок уже не свежий, загрузок две. Сообщение обязано дожить до второй.
  let stale = true;
  await boss.route("**/api/cabinet/snapshot", async (route) => {
    if (route.request().method() !== "GET" || !stale) return route.continue();
    stale = false;
    const response = await route.fetch();
    const json = await response.json();
    json.snapshot.version -= 1;
    return route.fulfill({ response, json });
  });
  // Пока старая страница уходит, на ней ещё что-то меняется (человек нажал на
  // раздел): причина отказа не должна подмениться общей.
  await boss.evaluate(() =>
    window.addEventListener("pagehide", () => {
      const items = [...document.querySelectorAll<HTMLElement>("nav button, nav a")];
      items.find((b) => b.textContent?.includes("Журнал"))?.click();
    }),
  );
  await cancelOrder(boss, "Пермь");
  await expect(boss.getByText(/Сервер\sне\sпринял\sдвижение/)).toBeVisible({ timeout: 20_000 });
  await boss.waitForTimeout(6_000);
  expect(sent.count).toBe(2);
  expect(await status("g-r4")).toBe("new");
  expect(stock(await cabinet(boss))).toEqual(before);
});
