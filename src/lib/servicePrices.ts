import type {
  EnabledStep,
  PriceStep,
  ServiceKind,
  ServiceSettings,
  ServiceUnit,
  UnitStep,
} from "./types";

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
  return valueAt(
    priceSteps(settings, kind).map((st) => ({ from: st.from, v: st.price })),
    at,
  );
}

/** Значение ступенчатой истории в момент `at`; до первой ступени — `null`. */
function valueAt<T>(steps: readonly { from: number; v: T }[], at: number): T | null {
  let value: T | null = null;
  for (const step of steps) {
    if (step.from > at) break;
    value = step.v;
  }
  return value;
}

/**
 * Ступени после смены значения в момент `now`: новая ступень, а если
 * последней меньше `PRICE_FIX_MS` — правка её на месте (опечатка, лишний
 * щелчок). Совпало с предыдущей — ступени нет вовсе. То же значение, что
 * сейчас, — `null`: история не меняется.
 */
function stepTo<T>(
  steps: readonly { from: number; v: T }[],
  value: T,
  now: number,
): { from: number; v: T }[] | null {
  const out = [...steps];
  const last = out.at(-1);
  if (last && last.v === value) return null;
  if (last && last.from > 0 && now - last.from < PRICE_FIX_MS) {
    out.pop();
    if (out.at(-1)?.v !== value) out.push({ from: last.from, v: value });
  } else {
    out.push({ from: now, v: value });
  }
  return out;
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

  const cur = priceSteps(settings, kind).map((st) => ({ from: st.from, v: st.price }));
  // До первой ступени цены нет: явная ступень `null` с нуля — только на время
  // расчёта, в историю она не пишется.
  const base = cur[0]?.from === 0 ? cur : [{ from: 0, v: null as number | null }, ...cur];
  const next = stepTo(base, price, now);
  if (!next) return { ...settings, prices };
  const steps: PriceStep[] = next.map((st) => ({ from: st.from, price: st.v }));
  if (steps[0]?.from === 0 && steps[0].price === null) steps.shift();
  const priceLog = { ...settings.priceLog };
  if (steps.length > 0) priceLog[kind] = steps;
  else delete priceLog[kind];
  return { ...settings, prices, priceLog };
}

/** Единица услуги в момент `at` по истории; `null` — своя из каталога. */
export function loggedUnitAt(
  settings: ServiceSettings,
  kind: ServiceKind,
  at: number,
): ServiceUnit | null {
  return valueAt(
    (settings.unitLog?.[kind] ?? []).map((st) => ({ from: st.from, v: st.unit })),
    at,
  );
}

/**
 * Когда брать цену операции. Обычно — в её момент. Но задание, заведённое до
 * смены единицы, а закрытое после, посчитано в прежней единице — и цена его
 * последняя из прежних: 10 штук по цене паллеты были бы чужим счётом.
 */
export function priceMoment(
  settings: ServiceSettings,
  kind: ServiceKind,
  at: number,
  createdAt = at,
): number {
  const changed = settings.unitLog?.[kind]?.find((st) => st.from > createdAt);
  return changed ? Math.min(at, changed.from - 1) : at;
}

/**
 * Настройка, где с момента `now` услуга считается в другой единице и по
 * другой цене. Цена — всегда новой ступенью, без окна опечатки: иначе правка
 * свежей цены сменила бы её и у заданий в прежней единице.
 */
export function withUnit(
  settings: ServiceSettings,
  kind: ServiceKind,
  unit: ServiceUnit,
  price: number | null,
  now: number,
): ServiceSettings {
  const units = settings.unitLog?.[kind] ?? [];
  // Две смены в одну миллисекунду или часы, ушедшие назад: ступени по возрастанию.
  const from = Math.max(
    now,
    (units.at(-1)?.from ?? 0) + 1,
    (settings.priceLog?.[kind]?.at(-1)?.from ?? 0) + 1,
  );
  const prices = { ...settings.prices };
  if (price == null) delete prices[kind];
  else prices[kind] = price;
  const unitSteps: UnitStep[] = [...units, { from, unit }];
  return {
    ...settings,
    prices,
    priceLog: {
      ...settings.priceLog,
      [kind]: [...priceSteps(settings, kind), { from, price }],
    },
    unitLog: { ...settings.unitLog, [kind]: unitSteps },
  };
}

/**
 * Ступени включения услуги. Нет истории — сегодняшний флаг на всё время, с
 * нуля: так считали до истории (`null` — флага нет, как по умолчанию).
 */
function enabledSteps(settings: ServiceSettings, kind: ServiceKind): EnabledStep[] {
  const log = settings.enabledLog?.[kind];
  if (log && log.length > 0) return log;
  return [{ from: 0, on: settings.enabled?.[kind] ?? null }];
}

/**
 * Включена ли услуга в момент `at` по истории: `true`/`false` — явный флаг,
 * `null` — как по умолчанию у каталога (решает `isServiceOnAt`).
 */
export function enabledAt(
  settings: ServiceSettings,
  kind: ServiceKind,
  at: number,
): boolean | null {
  return valueAt(
    enabledSteps(settings, kind).map((st) => ({ from: st.from, v: st.on })),
    at,
  );
}

/**
 * Настройка, где услуга включена или выключена с момента `now`: флаг — новый,
 * история — новая ступень (лишний щелчок в пределах `PRICE_FIX_MS` правит
 * последнюю). Прошлые операции остаются при том флаге, что был тогда.
 */
export function withEnabled(
  settings: ServiceSettings,
  kind: ServiceKind,
  on: boolean,
  now: number,
): ServiceSettings {
  const enabled = { ...settings.enabled, [kind]: on };
  const cur = enabledSteps(settings, kind).map((st) => ({ from: st.from, v: st.on }));
  const next = stepTo(cur, on as boolean | null, now);
  if (!next) return { ...settings, enabled };
  const enabledLog = { ...settings.enabledLog };
  enabledLog[kind] = next.map((st) => ({ from: st.from, on: st.v }));
  return { ...settings, enabled, enabledLog };
}
