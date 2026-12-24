import type { Page } from "@playwright/test";

/**
 * Кабинет сначала пишет пометку копии (`uklad-sync-v1`) и только потом
 * перезагружает страницу (`replaceWith`, serverSync.ts). Тест, увидевший
 * пометку сразу, шёл дальше до перезагрузки — и она обрывала его `goto`.
 * Поэтому смотрим пометку, с которой страница открылась: есть нужная —
 * перезагрузка уже позади.
 */
export async function rememberCopy(page: Page) {
  await page.addInitScript(() => {
    (window as { copyAtStart?: string }).copyAtStart = localStorage.getItem("uklad-sync-v1") ?? "";
  });
}

/** Страница открылась на копии: стола (`desk`) или кабинета этого человека. */
export async function reopenedOn(page: Page, whose: { email: string } | "desk") {
  await page.waitForFunction(
    (email) => {
      const meta = (window as { copyAtStart?: string }).copyAtStart ?? "";
      const desk = meta.includes('"desk"');
      return email === null ? desk : !desk && meta.includes(`"${email}"`);
    },
    whose === "desk" ? null : whose.email,
  );
}
