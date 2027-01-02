import { holdsOrders } from "@/lib/crossDock";
import { guideUnit } from "@/lib/receivingGuide";
import type { EditorState } from "@/lib/store/state";
import type { ToteKind } from "@/lib/types";
import type { Act, ShotGroup } from "./types";

/** Приёмка: поставка дня, на часть товара уже есть заказы Ozon (посев). */

const due = (s: EditorState) => s.expectedShipments.find((x) => x.status === "pending");
/** Товар поставки, который сейчас поедет в тару такого типа. */
const dueItem = (kind: ToteKind) => (s: EditorState) => {
  const shipment = due(s) ?? s.expectedShipments.find((x) => x.id === s.receiving.shipmentId);
  if (!shipment) return undefined;
  const data = { shipment, requests: s.requests, boxes: s.boxes, totes: [] };
  return shipment.lines
    .map((l) => s.products.find((p) => p.id === l.productId))
    .find((p) => p && !p.marked && guideUnit(p, data).kind === kind)?.barcode;
};
const freeTotes = (s: EditorState) =>
  s.boxes.filter(
    (b) => !b.address && !b.sealed && b.lines.length === 0 && !holdsOrders(s.requests, b.id),
  );
const freeTote = (s: EditorState) => freeTotes(s)[0]?.barcode;
const smallTote = (s: EditorState) =>
  s.boxes.find((b) => b.id === s.receiving.totes?.find((x) => x.kind === "small")?.boxId)?.barcode;

const receiving: Act[] = [
  { bind: "receiving" },
  { badge: "Кладовщик" },
  { tap: "ws.mark.shift_start" },
  { tap: (s) => due(s)?.title },
];
const firstSmall: Act[] = [...receiving, { scan: dueItem("small") }];
const smallIn: Act[] = [...firstSmall, { scan: freeTote }];

export const RECEIVE: ShotGroup = {
  id: "receiving",
  title: "Приёмка",
  sub: "Приёмщик, ТСД",
  ops: ["recv_unit"],
  shots: [
    {
      id: "start",
      title: "Ждёт товар",
      note: "Поставка выбрана. Тары заранее не сканируют.",
      acts: receiving,
      see: "recv.scan.label",
    },
    {
      id: "first",
      title: "Первый мелкий товар",
      note: "Есть заказ: на упаковку. Тары под мелкий товар ещё нет, нужна пустая.",
      acts: firstSmall,
      see: "recv.guide.takeEmpty",
    },
    {
      id: "accepted",
      title: "Тара верная",
      note: "Штука принята, экран снова ждёт товар.",
      acts: smallIn,
      see: "recv.guide.in.small",
    },
    {
      id: "next",
      title: "Следующий мелкий товар",
      note: "Тара уже назначена: экран называет её номер.",
      acts: [...smallIn, { scan: dueItem("small") }],
      see: "recv.guide.putAndScan",
    },
    {
      id: "large",
      title: "Крупный товар",
      note: "Не влезает в ящик 60 × 40 × 40 см или тяжелее 15 кг.",
      acts: [...receiving, { scan: dueItem("large") }],
      see: "recv.guide.kind.large",
    },
    {
      id: "multi",
      title: "Мультизаказ",
      note: "В заказе больше одной штуки: у таких заказов своя тара.",
      acts: [...receiving, { scan: dueItem("multi") }],
      see: "recv.guide.kind.multi",
    },
    {
      id: "store",
      title: "Заказов нет",
      note: "Товар никто не ждёт: на хранение.",
      acts: [...receiving, { scan: dueItem("store") }],
      see: "recv.guide.kind.store",
    },
    {
      id: "wrong",
      title: "Не та тара",
      note: "Красное поле держится до верной тары, штука не принята.",
      acts: [...smallIn, { scan: dueItem("store") }, { scan: smallTote }],
      see: "recv.guide.wrongKind",
    },
    {
      id: "close",
      title: "Закрыть тару",
      note: "Тары на упаковку отдают упаковщику, хранение ставят в ячейку.",
      acts: [...smallIn, { tap: "recv.guide.close" }],
      see: "recv.guide.closeWhich",
    },
  ],
};
