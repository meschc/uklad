// Руководитель перекладывает товар в живом браузере, а стол в ту же минуту
// снимает штуку с той же полки (#405). Товар не задваивается: скан остаётся,
// перекладка не ложится, руководитель видит почему.
import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";
import { ops, snapshot } from "../client.mjs";
import { cellOf } from "../world.mjs";
import { deskWithBoss } from "./setup.mjs";

const base = process.env.STG_URL ?? "https://staging.u-klad.ru";

/** Браузер облачной среды: своей версии Playwright там нет. */
const CLOUD_CHROME = "/opt/pw-browsers/chromium";

async function openCabinet(browser) {
  const page = await browser.newPage();
  await page.goto(`${base}/app/`);
  await page.locator('input[type="email"]').fill(process.env.STG_EMAIL);
  await page.locator('input[type="password"]').fill(process.env.STG_PASSWORD);
  await page.locator('button[type="submit"]').click();
  // Кабинет после входа перезагружает страницу на копии с сервера.
  await page.waitForFunction(() => localStorage.getItem("uklad-sync-v1"), null, {
    timeout: 30_000,
  });
  await page.waitForTimeout(4000);
  await page.goto(`${base}/app/?role=warehouse&view=tasks`);
  await page.getByRole("button", { name: /^Подтверждения/ }).click();
  return page;
}

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh, "dev-pick", (n) => ({
    boxes: [
      {
        id: `b-${n}`,
        barcode: `UK-BOX-8${n}`,
        address: cellOf(n),
        lines: [{ productId: "pr1", qty: 3 }],
      },
      { id: `t-${n}`, barcode: `UK-BOX-9${n}`, lines: [] },
      { id: `side-${n}`, barcode: `UK-BOX-7${n}`, lines: [] },
    ],
    disputes: [
      {
        id: `d-${n}`,
        kind: "not_packable",
        boxId: `b-${n}`,
        toteCode: `UK-BOX-8${n}`,
        productId: "pr1",
        qty: 1,
        raisedBy: "stf-ivan",
        raisedAt: Date.now(),
      },
    ],
  }));
  const proxy = process.env.HTTPS_PROXY;
  const browser = await chromium.launch({
    ...(proxy ? { proxy: { server: proxy } } : {}),
    ...(existsSync(CLOUD_CHROME) ? { executablePath: CLOUD_CHROME } : {}),
  });
  let page;
  try {
    page = await openCabinet(browser);
    await page.getByPlaceholder("Поиск").first().fill(`UK-BOX-8${n}`);
    await page.getByRole("button", { name: /^Переложить/ }).click();
    page.setDefaultTimeout(10_000);
    await page.locator("form").getByRole("combobox").click();
    await page.getByRole("option", { name: `UK-BOX-7${n}` }).click();
    await page.locator("form button[type=submit]").click();
    // Запись кабинета уходит через несколько секунд — стол успевает раньше.
    const r = await ops(desk, [
      {
        key: `run-race-${n}`,
        kind: "pick_unit",
        body: {
          eventId: `ev-race-${n}`,
          staffId: "stf-boss",
          at: Date.now() - 300,
          requestId: `r-${n}`,
          productId: "pr1",
          toteId: `t-${n}`,
          cell: cellOf(n),
        },
      },
    ]);
    check("скан стола принят", r?.results?.[0]?.status === "applied", r);
    const said = await page
      .getByText(/Движение\sтовара\sне\sзаписано/)
      .first()
      .waitFor({ timeout: 25_000 })
      .then(
        () => true,
        () => false,
      );
    check("руководитель видит, что перекладка не записана", said);
    const data = (await snapshot(await fresh())).data;
    const qty = (id) =>
      data.boxes.find((b) => b.id === id).lines.reduce((sum, l) => sum + l.qty, 0);
    const got = [qty(`b-${n}`), qty(`t-${n}`), qty(`side-${n}`)];
    check("три штуки остались тремя: 2 на полке, 1 в таре", String(got) === "2,1,0", got);
    const open = data.disputes.find((d) => d.id === `d-${n}`);
    check("спорное осталось открытым", Boolean(open) && !open.resolution, open);
  } catch (e) {
    if (process.env.STG_SHOT && page) await page.screenshot({ path: process.env.STG_SHOT });
    throw e;
  } finally {
    await browser.close();
  }
}
