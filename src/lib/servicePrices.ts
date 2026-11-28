import type { PriceStep, ServiceKind, ServiceSettings } from "./types";

/**
 * Цена услуги в момент услуги (пункт 2.9 до запуска).
 *
 * Журнал операций не хранится — он собирается из фактов (`operationLog`),
 * поэтому цену не пишем в каждый факт: видов фактов десять, часть пишут столы
 * и сервер, и забытая строка молча стала бы «0 ₽». Вместо этого у услуги
 * история «с этого момента стоит столько», и операция берёт ступень,
 * действовавшую в её момент. Итог тот же, что у цены в строке: поменяли
 * прайс — прошлый месяц не сдвинулся.
 *
 * Правила (их же сторожит сервер, `server/api/src/cabinet/servicePrices.js`):
 *  — новая цена действует с момента сохранения, задним числом не ставится;
 *  — опечатку правят `PRICE_FIX_MS` после сохранения: правка заменяет
 *    последнюю ступень, а не добавляет ещё одну;
 *  — убранная цена — ступень с `null`: дальше услуга идёт «—», а не «0».
 */

/** Сколько после сохранения цену можно поправить на месте, как опечатку. */
export const PRICE_FIX_MS = 10 * 60 * 1000;

/**
 * Ступени цены услуги. Нет истории — цена каталога на всё время, с нуля:
 * так считали до истории, и прошлые отчёты от её появления не меняются.
 */
function priceSteps(settings: ServiceSettings, kind: ServiceKind): PriceStep[] {
  const log = settings.priceLog?.[kind];
  if (log && log.length > 0) return log;
  const price = settings.prices?.[kind];
  return price == null ? [] : [{ from: 0, price }];
}

/** Цена услуги в момент `at`; `null` — тогда цены не было. */
export function priceAt(settings: ServiceSettings, kind: ServiceKind, at: number): number | null {
  let price: number | null = null;
  for (const step of priceSteps(settings, kind)) {
    if (step.from > at) break;
    price = step.price;
  }
  return price;
}

/**
 * Настройка с новой ценой услуги с момента `now`: каталог — новая цена,
 * история — новая ступень (или правка последней, если ей меньше
 * `PRICE_FIX_MS`). Та же цена — история не меняется.
 */
export function withPrice(
  settings: ServiceSettings,
  kind: ServiceKind,
  price: number | null,
  now: number,
): ServiceSettings {
  const prices = { ...settings.prices };
  if (price == null) delete prices[kind];
  else prices[kind] = price;

  const steps = [...priceSteps(settings, kind)];
  const last = steps.at(-1);
  if ((last?.price ?? null) === price) return { ...settings, prices };
  if (last && last.from > 0 && now - last.from < PRICE_FIX_MS) {
    // Опечатка: правим ступень на месте. Совпала с предыдущей — ступени нет.
    steps.pop();
    if ((steps.at(-1)?.price ?? null) !== price) steps.push({ from: last.from, price });
  } else {
    steps.push({ from: now, price });
  }
  const priceLog = { ...settings.priceLog };
  if (steps.length > 0) priceLog[kind] = steps;
  else delete priceLog[kind];
  return { ...settings, prices, priceLog };
}
