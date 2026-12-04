import { test, expect, type Page } from "@playwright/test";
import { APP_VIEWS } from "../../src/lib/appViews";
import { unpackText } from "../../src/lib/storeCodec";

/**
 * Права ролей в браузере (п. 2.7 «До запуска»). Тот же мир, что у матрицы на
 * HTTP (`server/api/test/roleWorld.mjs`): у компании А два склада и все
 * роли, компания Б — отдельно, в данных метки складов, другого продавца и
 * чужой компании. Матрица проверяет маршруты по одному; здесь — что видит
 * человек: экран, ответы сервера, которые получил его браузер, и то, что
 * кабинет оставил на устройстве. Метка не того склада в любом из трёх — дыра.
 */

type Who = "owner" | "chief" | "shift" | "area" | "keeper" | "seller" | "chief2" | "ownB";
interface World {
  password: string;
  sees: Record<Who, string[]>;
  marks: string[];
  invite: string;
  people: Record<Who, { email: string; org: string }>;
}

let world: World;
test.beforeAll(async ({ request }) => {
  world = await (await request.get("/api/__stand/world")).json();
});

/** Всё, что прошло через браузер: ответы `/api`, сбои сервера, ошибки страницы. */
function watch(page: Page) {
  const seen = { api: [] as string[], failures: [] as string[], errors: [] as string[] };
  page.on("response", async (r) => {
    const url = new URL(r.url());
    if (!url.pathname.startsWith("/api/")) return;
    // Отчёты об ошибках стенд не принимает (у него нет приёмника) — не сервер кабинета.
    if (url.pathname.startsWith("/api/support/")) return;
    if (r.status() >= 500) seen.failures.push(`${r.status()} ${url.pathname}`);
    const text = await r.text().catch(() => "");
    seen.api.push(`${url.pathname}${url.search} ${text}`);
  });
  page.on("pageerror", (e) => seen.errors.push(e.message));
  // Упавший экран ловит ErrorBoundary — до `pageerror` такое не доходит.
  page.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("упал")) seen.errors.push(m.text());
  });
  return seen;
}

/** Вошёл: есть меню или шапка списка складов (там меню нет), а формы входа нет. */
async function inside(page: Page) {
  const nav = page.getByRole("navigation", { name: "Разделы" });
  await expect(nav.or(page.getByRole("banner")).first()).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
}

async function login(page: Page, who: Who) {
  await page.goto("/app/");
  await page.locator('input[type="email"]').fill(world.people[who].email);
  await page.locator('input[type="password"]').fill(world.password);
  await page.locator('button[type="submit"]').click();
  // Кабинет кладёт снимок сервера и перезагружается: ждём, пока копия на
  // устройстве станет копией этого человека (`uklad-sync-v1`, serverSync.ts).
  await page.waitForFunction(
    (email) => (localStorage.getItem("uklad-sync-v1") ?? "").includes(`"${email}"`),
    world.people[who].email,
  );
  await page.waitForLoadState("networkidle");
  await inside(page);
}

/**
 * Что кабинет держит на устройстве: всё хранилище origin одной строкой.
 * Копия кабинета лежит сжатой (`storeCodec.ts`) — меток в ней не видно,
 * пока не распаковать.
 */
async function stored(page: Page): Promise<string> {
  const raw = await page.evaluate(() => ({ ...localStorage, ...sessionStorage }));
  return Object.entries(raw)
    .map(([k, v]) => `${k}=${unpackText(v) ?? v}`)
    .join("\n");
}

/** Метки, которых этому человеку видеть нельзя, — где нашлись. */
function leaks(who: Who, where: string, text: string): string[] {
  return world.marks
    .filter((m) => !world.sees[who].includes(m) && text.includes(m))
    .map((m) => `${who} видит ${m}: ${where}`);
}

async function open(page: Page, role: string, view: string) {
  await page.goto(`/app/?role=${role}&view=${view}`);
  await inside(page);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Этот экран не открылся"), `${role}/${view}`).toHaveCount(0);
}

// Экраны — все, а не только из меню роли: экран, который роли не положен,
// открывают и по ссылке. Вход — отдельно, его проверяет `login`.
const VIEWS = APP_VIEWS.filter((v) => v !== "login");
const STAFF: Who[] = ["owner", "chief", "shift", "area", "keeper", "chief2", "ownB"];

for (const who of [...STAFF, "seller"] as Who[]) {
  test(`${who}: на каждом экране только своё`, async ({ page }) => {
    const seen = watch(page);
    await login(page, who);
    const found: string[] = [];
    // Продавец подставляет в адрес роль склада — кабинет склада ему не открывается.
    const roles = who === "seller" ? ["seller", "warehouse"] : ["warehouse"];
    for (const role of roles) {
      for (const view of VIEWS) {
        await open(page, role, view);
        const where = `?role=${role}&view=${view}`;
        found.push(...leaks(who, `экран ${where}`, await page.locator("body").innerText()));
        found.push(...leaks(who, `устройство после ${where}`, await stored(page)));
        if (who === "seller") {
          const nav = page.getByRole("navigation", { name: "Разделы" });
          await expect(nav.getByText("Журнал действий"), where).toHaveCount(0);
          await expect(nav.getByText("Рабочее место"), where).toHaveCount(0);
        }
      }
    }
    for (const r of seen.api) found.push(...leaks(who, `ответ ${r.slice(0, 80)}`, r));
    expect(found).toEqual([]);
    expect(seen.failures, "сбой сервера вместо отказа").toEqual([]);
    expect(seen.errors, "ошибка страницы").toEqual([]);
    // Проверка не пустая: свой склад браузер получил и показал.
    const own = who === "chief2" ? "MARKW2" : who === "ownB" ? "MARKB" : "MARKW1";
    expect(seen.api.some((r) => r.includes(own))).toBe(true);
  });
}

/**
 * Подменённая компания: человек правит запросы своего браузера и ставит в
 * `X-Uklad-Org` чужую. Сервер решает по членству, а не по заголовку, — данных
 * Б браузер получить не должен. Вход (`/api/auth/`) не трогаем: иначе кабинет
 * не узнал бы, кто вошёл, и проверять было бы нечего.
 */
for (const who of ["owner", "chief", "keeper", "seller"] as Who[]) {
  test(`${who}: чужая компания в запросах не открывается`, async ({ page, context }) => {
    const seen = watch(page);
    const cabinetCalls: string[] = [];
    await login(page, who);
    await context.route(/\/api\/(?!auth\/)/, (route) =>
      route.continue({
        headers: { ...route.request().headers(), "x-uklad-org": world.people.ownB.org },
      }),
    );
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/api/cabinet/")) cabinetCalls.push(`${r.status()} ${path}`);
    });
    for (const view of ["editor", "dashboard", "staff", "integrations", "chat", "journal"]) {
      await page.goto(`/app/?role=${who === "seller" ? "seller" : "warehouse"}&view=${view}`);
      // Без `networkidle`: кабинет, которому сервер отказал, переспрашивает вход.
      await page.waitForTimeout(1_500);
      const text = (await page.locator("body").innerText()) + (await stored(page));
      expect(text, view).not.toContain("MARKB");
    }
    expect(seen.api.filter((r) => r.includes("MARKB"))).toEqual([]);
    expect(seen.failures).toEqual([]);
    // Запросы кабинета с чужой компанией были. Отвечает сервер по-разному —
    // отказом или снимком своей компании, — но данных Б нет ни в одном (выше).
    expect(cabinetCalls.length).toBeGreaterThan(0);
  });
}

/**
 * Один компьютер на складе, люди меняются: следующий не должен увидеть, что
 * осталось от предыдущего, — ни на экране, ни в хранилище браузера. Вышел
 * сам или сессия кончилась (куку стёрли) — не важно.
 */
const AFTER: [Who, Who, "logout" | "expired"][] = [
  ["owner", "keeper", "logout"],
  ["owner", "chief2", "expired"],
  ["owner", "ownB", "logout"],
  ["chief", "seller", "expired"],
];
for (const [first, next, how] of AFTER) {
  test(`${first} → ${next} на одном устройстве (${how === "logout" ? "вышел" : "сессия кончилась"})`, async ({
    page,
    context,
  }) => {
    await login(page, first);
    // Первый побывал везде, где видно больше всего.
    for (const view of ["dashboard", "editor", "staff", "integrations"]) {
      await open(page, "warehouse", view);
    }
    if (how === "logout") {
      await page.getByRole("navigation", { name: "Разделы" }).getByText("Выйти").click();
      // Не всё записано — кабинет переспрашивает; выход всё равно стирает копию.
      const confirm = page.getByRole("button", { name: "Выйти и стереть" });
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
      await expect(page.locator('input[type="email"]')).toBeVisible();
    } else {
      await context.clearCookies();
      // Каждое изменение страницы — сюда: чужой кабинет не должен мелькнуть
      // и на миг, пока кабинет выясняет, что сессии нет.
      const flashes: string[] = [];
      await page.exposeFunction("__reportScreen", (text: string) => flashes.push(text));
      await page.addInitScript(() => {
        const report = () =>
          (window as unknown as { __reportScreen: (t: string) => void }).__reportScreen(
            document.body?.innerText ?? "",
          );
        new MutationObserver(report).observe(document, { subtree: true, childList: true });
      });
      await page.goto("/app/");
      await expect(page.locator('input[type="email"]')).toBeVisible();
      expect(flashes.flatMap((t) => leaks(next, "мелькнуло до входа", t))).toEqual([]);
    }
    // Вышел — копия стёрта. Сессия кончилась — кабинет, открытый без неё,
    // стирает копию до первой отрисовки (`orphanCopy.ts`, решение 29.11).
    expect(leaks(next, "устройство до входа", await stored(page))).toEqual([]);
    const seen = watch(page);
    await login(page, next);
    for (const view of ["dashboard", "editor", "staff"]) {
      await open(page, next === "seller" ? "seller" : "warehouse", view);
      expect(leaks(next, `экран ${view}`, await page.locator("body").innerText())).toEqual([]);
    }
    expect(leaks(next, "устройство", await stored(page))).toEqual([]);
    expect(seen.api.flatMap((r) => leaks(next, "ответ", r))).toEqual([]);
  });
}

// Чужая копия на компьютере, сессия кончилась, а пришёл новый человек по
// ссылке из письма: копия стирается, а приглашение открывается (не теряется
// при стирании, разбор #352).
test("сессия кончилась → ссылка-приглашение открывается, копии нет", async ({ page, context }) => {
  await login(page, "owner");
  await open(page, "warehouse", "dashboard");
  await context.clearCookies();
  await page.goto(`/app/#invite=${world.invite}`);
  await expect(page.getByText("Вас приглашают в Уклад")).toBeVisible();
  expect(leaks("keeper", "устройство по приглашению", await stored(page))).toEqual([]);
});

/**
 * Стол открыт: формы привязки нет, сеть затихла. Перезагрузка — как утром,
 * когда стол открывают заново: копия на устройстве к этому времени та, что
 * стол хранит, а не та, что была в памяти вкладки.
 */
async function deskReady(page: Page) {
  await expect(page.getByPlaceholder("Упаковка, стол 3")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Отвязать устройство" })).toBeVisible();
}

async function bindDesk(page: Page, name: string) {
  await page.goto("/app/?view=workstation");
  await page.getByPlaceholder("Упаковка, стол 3").fill(name);
  // Владелец только что вошёл паролем — сервер привязывает без бейджа.
  await page.getByRole("button", { name: "Привязать" }).click();
}

// Владелец привязал стол на складе 1 там же, где только что открывал весь
// кабинет, потом отвязал его паролем и привязал заново на склад 2. На столе
// не должно остаться ни его полной копии, ни работы первого склада.
test("стол: копия владельца и прежнего склада не остаются после привязки", async ({ page }) => {
  await login(page, "owner");
  await open(page, "warehouse", "dashboard");
  // Открытый склад общий на компанию: после прошлого прогона это может быть
  // склад 2. Стол заводится на открытом складе — выбираем склад 1 явно.
  await page.getByText("Склад MARKW1").first().click();
  await page.waitForLoadState("networkidle");
  await bindDesk(page, "Стол MARKW1");
  await deskReady(page);
  expect(leaks("keeper", "стол склада 1", await stored(page))).toEqual([]);

  await page.getByRole("button", { name: "Отвязать устройство" }).click();
  await page.getByText("Нет бейджа? Ввести пароль").click();
  await page.locator('input[type="email"]').fill(world.people.owner.email);
  await page.locator('input[type="password"]').fill(world.password);
  await page.getByRole("button", { name: "Отвязать устройство" }).last().click();
  // Отвязка открыла вход владельца: копия стола сменится его полной копией
  // (пометка без `desk`), и только тогда он увидит второй склад.
  await page.waitForFunction((email) => {
    const meta = localStorage.getItem("uklad-sync-v1") ?? "";
    return meta.includes(`"${email}"`) && !meta.includes('"desk"');
  }, world.people.owner.email);
  await page.waitForLoadState("networkidle");
  await open(page, "warehouse", "dashboard");
  await page.getByText("Склад MARKW2").first().click();
  await bindDesk(page, "Стол MARKW2");
  await deskReady(page);
  expect(leaks("chief2", "стол склада 2", await stored(page))).toEqual([]);
});
