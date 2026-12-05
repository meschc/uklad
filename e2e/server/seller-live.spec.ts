import { test, expect } from "@playwright/test";

/**
 * Кабинет продавца видит работу склада без перезагрузки (прогон FBS 04.12,
 * п. 4 и 16). Продавец — кабинет только для чтения: раньше он ходил за
 * версией к столу (`/api/desk/version` — 404 на каждом заходе) и отбрасывал
 * снимок без пометки стола, так что ни сборки, ни своей отмены не видел, пока
 * не перезагрузит страницу.
 */

interface World {
  password: string;
  people: Record<string, { email: string; org: string }>;
}

let world: World;
test.beforeAll(async ({ request }) => {
  world = await (await request.get("/api/__stand/world")).json();
});

test("продавец: новое на сервере видно без перезагрузки, закрытые маршруты не трогает", async ({
  page,
}) => {
  const paths: string[] = [];
  page.on("request", (r) => paths.push(new URL(r.url()).pathname));
  const me = world.people.seller;

  await page.goto("/app/");
  await page.locator('input[type="email"]').fill(me.email);
  await page.locator('input[type="password"]').fill(world.password);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(
    (email) => (localStorage.getItem("uklad-sync-v1") ?? "").includes(`"${email}"`),
    me.email,
  );
  // Кабинет кладёт снимок и перезагружается сам — ждём, пока успокоится.
  await page.waitForLoadState("networkidle");
  await page.goto("/app/?role=seller&view=seller");
  await page.waitForLoadState("networkidle");
  await page.getByText("Мои заявки", { exact: true }).first().click();

  // «Везу товар» появилось на сервере мимо этой вкладки (другая вкладка,
  // другой человек продавца): экран должен подтянуть его сам. Поставка, а не
  // заявка: заявке нужен свободный товар, а его в общем мире тратят другие
  // тесты. Путь тот же — номер версии кабинета ушёл вперёд.
  const title = `Живая проверка ${Date.now()}`;
  const made = await page.evaluate(
    async ({ org, title }) => {
      const r = await fetch("/api/supplies", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-Uklad-Org": org },
        body: JSON.stringify({
          key: `live-${Date.now()}`,
          items: [{ productId: "p1", qty: 1 }],
          title,
        }),
      });
      return `${r.status} ${await r.text()}`;
    },
    { org: me.org, title },
  );
  expect(made).toMatch(/^200 /);
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 15_000 });

  // Закрытые продавцу маршруты кабинет не трогает: 403/404 на каждой
  // загрузке засоряли журнал ошибок (прогон FBS 04.12, п. 16).
  expect(paths.filter((p) => p === "/api/desk/version" || p === "/api/company/features")).toEqual(
    [],
  );
});
