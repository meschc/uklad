import { ROADMAP_ITEMS } from "../../data/roadmapItems";
import { STATUS_LABELS } from "../../data/roadmap";
import { href } from "../../lib/route";
import { ru, useT, type Copy } from "../../lib/copy";
import { Reveal } from "../Reveal";

const T = {
  pathTitle: ru("Путь FBS-заказа в Укладе"),
  pathLead: ru("Сотрудник сканирует, остальное система делает сама."),
  cancelTitle: ru("Отмена на любом шаге"),
  cancelBody: ru(
    "Отмену от площадки или продавца сервер снимает со сборки. Собранное возвращается на полку заданием, упакованное не пропустят сортировка и погрузка.",
  ),
  nextTitle: ru("Делаем дальше"),
  nextAll: ru("Вся дорожная карта →"),
};

/** Шаги — как в docs/domain/fbs.md (шаги 2, 3, 5, 6, 9, 10), словами склада. */
const STEPS: { title: Copy; body: Copy }[] = [
  {
    title: ru("Заказ пришёл"),
    body: ru("Сервер забирает заказ и ставит дату машины по сроку площадки."),
  },
  {
    title: ru("Сборка"),
    body: ru("Задание по адресам ячеек, ближний срок первым. Скан каждой штуки."),
  },
  {
    title: ru("«Собран»"),
    body: ru("Собранный целиком заказ сервер сам отмечает в площадке."),
  },
  {
    title: ru("Упаковка"),
    body: ru("Скан посылки, и стол печатает ярлык площадки именно для неё."),
  },
  { title: ru("Сортировка"), body: ru("Короба по площадке и дню: «Ozon · 30.12».") },
  {
    title: ru("Погрузка"),
    body: ru("Рейс сверяет короба. Неупакованное в машину не попадёт."),
  },
];

/**
 * Пункты «Делаем дальше» берутся из публичной дорожной карты, а не пишутся
 * здесь: статус следует за узлом хаба, и карточка переедет сама.
 */
const NEXT_IDS = ["marketplaces", "markirovka", "fbs-returns"];

export function FfFlow() {
  const t = useT();
  const next = NEXT_IDS.map((id) => ROADMAP_ITEMS.find((i) => i.id === id)).filter(
    (i) => i !== undefined,
  );

  return (
    <>
      <section className="mx-auto max-w-[1280px] px-5 py-20 sm:px-10 sm:py-28">
        <Reveal>
          <h2 className="wh-h2">{t(T.pathTitle)}</h2>
          <p className="wh-muted mt-4 text-[17px]">{t(T.pathLead)}</p>
        </Reveal>
        <ol className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-[var(--wh-line)] bg-[var(--wh-line)] sm:grid-cols-2 lg:grid-cols-6">
          {STEPS.map((s, i) => (
            <li key={s.title.ru} className="flex flex-col gap-3 bg-[var(--wh-tile)] p-6">
              <span className="flex size-9 items-center justify-center rounded-[10px] bg-[var(--wh-blue)] font-medium text-white">
                {i + 1}
              </span>
              <h3 className="text-lg font-medium">{t(s.title)}</h3>
              <p className="wh-muted text-sm leading-relaxed">{t(s.body)}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-col gap-2 rounded-2xl bg-[var(--wh-soft)] px-6 py-5 lg:flex-row lg:items-baseline lg:gap-6">
          <h3 className="shrink-0 text-[17px] font-medium">{t(T.cancelTitle)}</h3>
          <p className="wh-muted text-[15px] leading-relaxed">{t(T.cancelBody)}</p>
        </div>
      </section>

      <section className="mx-auto max-w-[1280px] px-5 pb-20 sm:px-10 sm:pb-28">
        <div className="flex flex-wrap items-baseline gap-x-10 gap-y-3">
          <h2 className="wh-h2">{t(T.nextTitle)}</h2>
          <a href={href("/roadmap")} className="text-[var(--wh-blue)] hover:underline">
            {t(T.nextAll)}
          </a>
        </div>
        <ul className="mt-10 grid gap-4 md:grid-cols-3">
          {next.map((i) => (
            <li
              key={i.id}
              className="flex flex-col gap-2 rounded-2xl border border-[var(--wh-line)] p-6"
            >
              <span className="wh-muted text-[13px]">{t(STATUS_LABELS[i.status])}</span>
              <h3 className="wh-h3">{t(i.title)}</h3>
              <p className="wh-muted text-[15px] leading-relaxed">{t(i.summary)}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
