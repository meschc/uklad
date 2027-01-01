import { cn } from "@/lib/utils";
import { ru, useT, type Copy } from "../../lib/copy";
import { Reveal } from "../Reveal";

const T = {
  title: ru("Что Уклад делает с каждой площадкой"),
  lead: ru(
    "Продавец подключает ключ API в своём кабинете. Дальше сервер работает сам, без открытой вкладки.",
  ),
  caption: ru("Работа с площадками по шагам FBS"),
  platform: ru("Площадка"),
  familiar: ru("Знакомо?"),
};

const COLS: Copy[] = [
  ru("Заказы FBS"),
  ru("Срок отгрузки"),
  ru("«Собран» в площадке"),
  ru("Ярлык на упаковке"),
  ru("Остатки на площадку"),
];

const EVERY = ru("каждые 90 с");
const AUTO = ru("сам");
const FREE = ru("свободный остаток");
const FROM_ORDER = ru("из заказа");

/**
 * Строки — по коду сервера, а не по обещаниям (docs/domain/fbs.md, часть 2):
 * подкачка раз в 90 с (`orderPull.js`), срок WB — 120 ч от заказа, остатки WB
 * не передаём (`stockPush.js` — Ozon и Маркет). `null` — ячейка «в дорожной
 * карте», серым. Поменялся код — правится строка здесь.
 */
const ROWS: { name: string; cells: (Copy | null)[] }[] = [
  { name: "Ozon", cells: [EVERY, FROM_ORDER, AUTO, ru("58×40, PDF"), FREE] },
  {
    name: "Wildberries",
    cells: [EVERY, ru("120 ч от заказа"), ru("задание в поставку дня"), ru("стикер 58×40"), null],
  },
  { name: "Яндекс Маркет", cells: [EVERY, FROM_ORDER, AUTO, ru("ярлык площадки"), FREE] },
];

const LATER = ru("в дорожной карте");

const PAINS: { title: Copy; body: Copy }[] = [
  {
    title: ru("Заказы выгружают из трёх кабинетов"),
    body: ru("Каждое утро кто-то собирает списки Ozon, WB и Маркета в одну таблицу."),
  },
  {
    title: ru("Ярлыки печатают отдельно"),
    body: ru("Пачку ярлыков сверяют с посылками вручную, и ярлык уезжает на чужой заказ."),
  },
  {
    title: ru("Об отмене узнают после упаковки"),
    body: ru("Посылка уже в коробе отгрузки, а заказ площадка отменила час назад."),
  },
  {
    title: ru("Остатки спрашивают в мессенджере"),
    body: ru("Продавец пишет менеджеру, менеджер идёт смотреть на полку."),
  },
];

/** Таблица «площадка × шаг FBS»: главный факт страницы, сразу под первым экраном. */
export function FfPlatforms() {
  const t = useT();
  const th = "px-5 py-4 text-left text-sm font-normal wh-muted";
  const td = "px-5 py-4 tabular-nums";

  return (
    <section className="border-y border-[var(--wh-line)] bg-[var(--wh-soft)]">
      <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-10 sm:py-20">
        <Reveal>
          <h2 className="wh-h2 max-w-[18ch]">{t(T.title)}</h2>
          <p className="wh-muted mt-4 max-w-[620px] text-[17px] leading-[1.55]">{t(T.lead)}</p>
        </Reveal>
        <div className="mt-10 overflow-x-auto rounded-2xl border border-[var(--wh-line)] bg-[var(--wh-tile)]">
          <table className="w-full min-w-[760px] border-collapse text-base">
            <caption className="sr-only">{t(T.caption)}</caption>
            <thead>
              <tr className="border-b border-[var(--wh-line)]">
                <th scope="col" className={th}>
                  {t(T.platform)}
                </th>
                {COLS.map((c) => (
                  <th key={c.ru} scope="col" className={th}>
                    {t(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r, i) => (
                <tr
                  key={r.name}
                  className={cn(i < ROWS.length - 1 && "border-b border-[var(--wh-line)]")}
                >
                  <th scope="row" className="px-5 py-4 text-left font-medium">
                    {r.name}
                  </th>
                  {r.cells.map((c, j) => (
                    <td key={j} className={cn(td, !c && "wh-muted")}>
                      {t(c ?? LATER)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/** «Знакомо?» для фулфилмента: четыре боли FBS вместо общих болей склада. */
export function FfFamiliar() {
  const t = useT();
  return (
    <section className="mx-auto mt-20 max-w-[1280px] px-5 sm:mt-28 sm:px-10">
      <Reveal>
        <h2 className="wh-h2 text-center">{t(T.familiar)}</h2>
      </Reveal>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PAINS.map((p, i) => (
          <Reveal
            key={p.title.ru}
            delay={i * 60}
            className="flex flex-col gap-2.5 rounded-2xl border border-[var(--wh-line)] p-6"
          >
            <span className="font-mono text-sm text-[var(--wh-blue)]">0{i + 1}</span>
            <h3 className="wh-h3">{t(p.title)}</h3>
            <p className="wh-muted text-[15px] leading-relaxed">{t(p.body)}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
