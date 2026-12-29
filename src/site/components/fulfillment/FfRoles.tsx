import { ru, useT, type Copy } from "../../lib/copy";
import { Reveal } from "../Reveal";

const T = {
  pack: ru("Алексей, упаковка"),
  desk: ru("стол 2"),
  scan: ru("Сканируйте посылку"),
  dest: ru("WB · 30.12"),
  count: ru("3 из 5 посылок"),
};

/** Пример на карточке — нарисованные строки, не живые данные. */
const ROLES: {
  kicker: Copy;
  title: Copy;
  body: Copy;
  sample: [Copy, Copy][];
  points: Copy[];
}[] = [
  {
    kicker: ru("Склад"),
    title: ru("Рабочее место по бейджу"),
    body: ru("Сотрудник сканирует бейдж и сразу видит своё задание. На экране один следующий шаг."),
    sample: [],
    points: [
      ru("Сборка, упаковка, сортировка и погрузка со сканера"),
      ru("Честный знак сканируется на приёмке"),
      ru("Выработка сотрудников по фактам"),
    ],
  },
  {
    kicker: ru("Продавец"),
    title: ru("Кабинет вместо переписки"),
    body: ru(
      "Продавец сам видит свои остатки и заказы, отменяет заказ и пишет в чат. Чужие товары ему не видны.",
    ),
    sample: [
      [ru("Футболка базовая, M"), ru("118 шт")],
      [ru("Заказы сегодня"), ru("42 · собрано 31")],
      [ru("Услуги за декабрь"), ru("счёт и акт")],
    ],
    points: [
      ru("Ключи площадок хранятся зашифрованными"),
      ru("Счёт и акт за услуги склада собираются из фактов"),
      ru("Услуга без цены в счёт не попадёт"),
    ],
  },
];

/** Две стороны одной системы: сотрудник склада и продавец. */
export function FfRoles() {
  const t = useT();
  return (
    <section className="border-y border-[var(--wh-line)] bg-[var(--wh-soft)]">
      <div className="mx-auto grid max-w-[1280px] gap-6 px-5 py-20 sm:px-10 sm:py-28 lg:grid-cols-2">
        {ROLES.map((r) => (
          <Reveal
            key={r.kicker.ru}
            className="flex flex-col gap-4 rounded-[20px] border border-[var(--wh-line)] bg-[var(--wh-tile)] p-8"
          >
            <span className="font-mono text-[13px] uppercase tracking-[0.06em] text-[var(--wh-blue)]">
              {t(r.kicker)}
            </span>
            <h3 className="text-[28px] font-medium leading-tight tracking-[-0.02em]">
              {t(r.title)}
            </h3>
            <p className="wh-muted leading-relaxed">{t(r.body)}</p>
            <div aria-hidden className="rounded-[14px] border border-[var(--wh-line)] text-[15px]">
              {r.sample.length === 0 ? (
                <div className="flex flex-col gap-2.5 p-4">
                  <div className="flex justify-between">
                    <span className="wh-muted">{t(T.pack)}</span>
                    <span className="font-mono">{t(T.desk)}</span>
                  </div>
                  <div className="text-xl font-medium">{t(T.scan)}</div>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-md bg-[var(--wh-blue)] px-2.5 py-1 font-medium text-white">
                      {t(T.dest)}
                    </span>
                    <span className="rounded-md border border-[var(--wh-line)] px-2.5 py-1">
                      {t(T.count)}
                    </span>
                  </div>
                </div>
              ) : (
                r.sample.map(([k, v], i) => (
                  <div
                    key={k.ru}
                    className={
                      "flex justify-between px-4 py-3" +
                      (i < r.sample.length - 1 ? " border-b border-[var(--wh-line)]" : "")
                    }
                  >
                    <span>{t(k)}</span>
                    <span className="tabular-nums">{t(v)}</span>
                  </div>
                ))
              )}
            </div>
            <ul className="list-disc space-y-1 pl-5 text-[15px]">
              {r.points.map((p) => (
                <li key={p.ru}>{t(p)}</li>
              ))}
            </ul>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
