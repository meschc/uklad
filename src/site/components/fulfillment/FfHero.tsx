import mark from "@/components/brand/mark.json";
import { Button } from "@/components/ui/button";
import { freeMonthsTitle } from "../../data/offer";
import { ru, useT } from "../../lib/copy";
import { CtaLink } from "../CtaLink";
import { Reveal } from "../Reveal";
import { DEMO_HREF } from "../warehouses/HeroScreens";

const T = {
  eyebrow: ru("FBS-фулфилмент · Ozon · Wildberries · Маркет"),
  title: ru("Внедрим WMS, которая собирает FBS-заказы к сроку площадки"),
  lead: ru(
    "Заказы приходят из кабинетов продавцов сами и встают в очередь по сроку отгрузки. Сборка идёт по адресам ячеек, ярлык площадки печатается на столе упаковки.",
  ),
  connect: ru("Подключить склад"),
  demo: ru("Демо-кабинет"),
  free: ru(`${freeMonthsTitle()}.`),
  order: ru("Заказ 4471-0932-1"),
  ship: ru("Отгрузка 30.12 до 14:00"),
  cell: ru("Ячейка"),
  picked: ru("Собрано"),
  pickedVal: ru("2 из 2 шт"),
  label: ru("Ярлык 58×40"),
  labelVal: ru("напечатан"),
};

/**
 * Первый экран главной для фулфилмента. Белый, с крупным синим знаком —
 * своя композиция, а не синее поле страницы складов (Кирилл 22.10: у каждой
 * страницы свой первый экран; идея белого экрана со знаком — узел brand-sajt).
 * Карточка заказа — нарисованный пример того, что видит склад, не живые данные.
 */
export function FfHero() {
  const t = useT();
  const rows = [
    [T.cell, "B-01-02-03"],
    [T.picked, t(T.pickedVal)],
  ] as const;

  return (
    <section className="mx-auto grid max-w-[1280px] gap-12 px-5 pb-16 pt-12 sm:px-10 sm:pt-20 lg:grid-cols-[1.15fr_1fr] lg:items-center">
      <Reveal className="flex min-w-0 flex-col gap-6">
        <p className="font-mono text-[13px] uppercase tracking-[0.06em] text-[var(--wh-blue)]">
          {t(T.eyebrow)}
        </p>
        <h1 className="wh-h1 max-w-[17ch]">{t(T.title)}</h1>
        <p className="wh-muted max-w-[560px] text-[17px] leading-[1.55]">{t(T.lead)}</p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <CtaLink href="#connect" className="w-full sm:w-auto">
            {t(T.connect)}
          </CtaLink>
          <Button asChild size="lg" variant="outline" className="w-full sm:w-auto">
            <a href={DEMO_HREF}>{t(T.demo)}</a>
          </Button>
        </div>
        <p className="wh-muted text-sm">{t(T.free)}</p>
      </Reveal>

      <div aria-hidden className="relative min-h-[320px] sm:min-h-[420px]">
        <svg
          viewBox={mark.viewBox}
          className="absolute right-0 top-0 h-auto w-[82%] max-w-[420px] text-[var(--wh-blue)]"
        >
          <path d={mark.path} fill="currentColor" />
        </svg>
        <div className="absolute bottom-0 left-0 flex w-[290px] max-w-[88%] flex-col gap-2.5 rounded-2xl border border-[var(--wh-line)] bg-[var(--wh-tile)] p-5 shadow-[0_12px_32px_rgba(13,14,17,0.10)]">
          <div className="wh-muted flex items-center justify-between text-[13px]">
            <span className="font-mono">{t(T.order)}</span>
            <span className="rounded-md bg-[var(--wh-blue)] px-2 py-0.5 font-medium text-white">
              Ozon
            </span>
          </div>
          <div className="text-lg font-medium">{t(T.ship)}</div>
          <dl className="flex flex-col gap-1.5 text-sm">
            {rows.map(([k, v]) => (
              <div key={k.ru} className="flex justify-between gap-4">
                <dt className="wh-muted">{t(k)}</dt>
                <dd className="font-mono tabular-nums">{v}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4">
              <dt className="wh-muted">{t(T.label)}</dt>
              <dd className="font-medium text-success">{t(T.labelVal)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
