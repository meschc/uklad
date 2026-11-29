import { defineConfig, devices } from "@playwright/test";

/**
 * Кабинет в браузере с настоящим сервером (п. 2.7 «До запуска»): Postgres,
 * весь кабинет из `server/api` и мир проверки прав — две компании, у первой
 * два склада и все роли (`e2e/server/stand.mjs`). Обычный прогон
 * (`playwright.config.ts`) ходит только в демо и сервера не видит.
 *
 *   PG_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:e2e:server
 *
 * Сборка — как в бою (`deploy/web.Dockerfile`): `VITE_API_URL=/api`, кабинет
 * на `/app/`; предрендер витрины здесь не нужен. `vite preview` отдаёт её и
 * проксирует `/api` на стенд (`server.proxy` в vite.config.ts, порт 8080).
 * Порт 4175 — не 4174 обычного прогона и не 5174 дев-сервера.
 */
const PORT = 4175;

export default defineConfig({
  testDir: "./e2e/server",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "line" : [["list"]],
  timeout: 120_000,

  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1440, height: 900 },
  },

  webServer: [
    {
      command: "node e2e/server/stand.mjs",
      url: "http://127.0.0.1:8080/api/__stand/world",
      env: { STAND_ORIGIN: `http://localhost:${PORT}`, STAND_PORT: "8080" },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: "pipe",
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
    {
      command: `vite build --outDir dist-e2e-server && vite preview --outDir dist-e2e-server --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/app/`,
      env: { VITE_API_URL: "/api" },
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      stdout: "pipe",
    },
  ],
});
