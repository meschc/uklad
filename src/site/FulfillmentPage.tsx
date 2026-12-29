import { SiteBar } from "./components/frame/SiteNav";
import { FfFlow } from "./components/fulfillment/FfFlow";
import { FfHero } from "./components/fulfillment/FfHero";
import { FfFamiliar, FfPlatforms } from "./components/fulfillment/FfPlatforms";
import { FfRoles } from "./components/fulfillment/FfRoles";
import { ConnectPath } from "./components/warehouses/ConnectPath";
import { FinalConnect } from "./components/warehouses/FinalConnect";
import { Offer } from "./components/warehouses/Offer";
import { Questions } from "./components/warehouses/Questions";
import { Tariffs } from "./components/warehouses/Tariffs";
import { WarehousesFooter } from "./components/warehouses/WarehousesFooter";

/**
 * Главная с 29.12 — для FBS-фулфилмента (Кирилл выбрал: «Сделать её
 * главной»). Нынешний лендинг складов хранения живёт на `/warehouses/`.
 *
 * Говорит с тем, кто собирает заказы маркетплейсов: площадки, срок
 * отгрузки, путь заказа, отмены. Условия, подключение, тарифы, вопросы и
 * форма — общие блоки страницы складов, без изменений. Факты — из
 * docs/domain/fbs.md, часть 2; сменился код — правится и эта страница.
 */
export function FulfillmentPage() {
  return (
    <div className="wh">
      <SiteBar route={{ page: "landing" }} />
      <main>
        <FfHero />
        <FfPlatforms />
        <FfFamiliar />
        <FfFlow />
        <FfRoles />
        <Offer />
        <ConnectPath />
        <Tariffs />
        <Questions />
        <FinalConnect />
      </main>
      <WarehousesFooter />
    </div>
  );
}
