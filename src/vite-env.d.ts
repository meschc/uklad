/// <reference types="vite/client" />

/**
 * Переменные окружения проекта — те, что перечислены в `.env.example`.
 *
 * Объявление дописывается к типу из `vite/client` (слияние интерфейсов), а не
 * заменяет его: `BASE_URL`, `DEV` и прочее остаётся на месте. Все поля
 * необязательные, потому что переменной в сборке может не оказаться вовсе —
 * пустой `VITE_LEADS_ENDPOINT` для форм витрины это штатное состояние, а не
 * ошибка настройки.
 */
interface ImportMetaEnv {
  /**
   * Адрес API кабинета (`src/lib/data/api.ts`). Образ сервера ставит `/api`.
   * Пусто — сервера нет (демо на GitHub Pages): вход и данные в браузере.
   */
  readonly VITE_API_URL?: string;
  /** Канонический домен витрины для canonical, hreflang и sitemap. */
  readonly VITE_SITE_ORIGIN?: string;
  /** Приёмник заявок с форм витрины (`src/site/lib/leads.ts`). */
  readonly VITE_LEADS_ENDPOINT?: string;
  /** Адрес API дорожной карты (`docs/roadmap-api.md`). Пусто — работает локально. */
  readonly VITE_ROADMAP_API?: string;
  /** Номер счётчика Яндекс.Метрики. Пусто — счётчик не подключается. */
  readonly VITE_METRIKA_ID?: string;
  /** «1» — собрать витрину складов открытой, несмотря на паузу (`src/lib/features.ts`). */
  readonly VITE_MARKET_OPEN?: string;
}

/**
 * Журнал обновлений витрины, разобранный по дням при сборке (`vite.config.ts`,
 * `changelogPlugin`; правила — `src/site/lib/changes.ts`).
 */
declare module "virtual:changelog" {
  const days: import("./site/lib/changes").ChangeDay[];
  export default days;
}
