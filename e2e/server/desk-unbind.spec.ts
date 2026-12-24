import { test, expect, type Page } from "@playwright/test";

/**
 * Отвязка стола на самом столе (Кирилл 10.12: «выкидывает и не возвращает в
 * кабинет»). Привязка гасит вход руководителя в этом браузере, поэтому:
 * паролем — сразу кабинет того же склада; бейджем — вход с объяснением, и
 * после пароля тот же склад. Один бейдж кабинет не открывает: он напечатан.
 */
interface World {
  password: string;
  desk: { email: string; badge: string };
}

let world: World;
test.beforeAll(async ({ request }) => {
  world = await (await request.get("/api/__stand/world")).json();
});

// Обе проверки правят кабинет одной компании — по очереди.
test.describe.configure({ mode: "default" });

const nav = (page: Page) => page.getByRole("navigation", { name: "Разделы" });

async function signIn(page: Page) {
  await page.locator('input[type="email"]').fill(world.desk.email);
  await page.locator('input[type="password"]').fill(world.password);
  await page.locator('button[type="submit"]').click();
}

/** Руководитель вошёл, открыл второй склад и сделал этот компьютер столом. */
async function bindDesk(page: Page, name: string) {
  await page.goto("/app/");
  await signIn(page);
  await page.waitForFunction(
    (email) => (localStorage.getItem("uklad-sync-v1") ?? "").includes(`"${email}"`),
    world.desk.email,
  );
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Все склады" }).click();
  await page.getByText("Склад Юг").first().click();
  await expect(nav(page).getByText("Склад Юг")).toBeVisible();
  await page.goto("/app/?role=warehouse&view=workstation");
  await page.locator("form input").first().fill(name);
  await page.getByRole("button", { name: "Привязать", exact: true }).click();
  await expect(page.getByRole("button", { name: "Отвязать устройство" })).toBeVisible();
  // Копия кабинета сменилась копией стола (с перезагрузкой страницы).
  await page.waitForFunction(() =>
    (localStorage.getItem("uklad-sync-v1") ?? "").includes('"desk"'),
  );
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Отвязать устройство" }).click();
}

/** Кабинет склада, где стоял стол: меню на месте, формы входа нет. */
async function insideSouth(page: Page) {
  await expect(nav(page)).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(
    () => !(localStorage.getItem("uklad-sync-v1") ?? '"desk"').includes('"desk"'),
  );
  await page.waitForLoadState("networkidle");
  await expect(nav(page)).toBeVisible();
  await expect(page.getByText("Склад Юг").first()).toBeVisible();
}

test("паролем руководителя — сразу кабинет того же склада", async ({ page }) => {
  await bindDesk(page, "Стол паролем");
  await page.getByRole("button", { name: /Ввести пароль/ }).click();
  await page.locator('input[type="email"]').fill(world.desk.email);
  await page.locator('input[type="password"]').fill(world.password);
  await page.locator('button[type="submit"]').click();
  await insideSouth(page);
});

test("бейджем — вход с объяснением, после пароля тот же склад", async ({ page }) => {
  await bindDesk(page, "Стол бейджем");
  await page.getByPlaceholder("UK-STF-…").fill(world.desk.badge);
  await page.getByPlaceholder("UK-STF-…").press("Enter");
  // Бейдж не вход: кабинета нет ни на экране, ни у сервера.
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(nav(page)).toHaveCount(0);
  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  await expect(page.getByText("Устройство отвязано")).toBeVisible();
  await signIn(page);
  await insideSouth(page);
});
