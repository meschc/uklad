import { hasDims } from "./address";
import { dockQueue, holdsOrders, orderedInTote } from "./crossDock";
import { requestTarget } from "./destination";
import { orderKey } from "./packing";
import type {
  Box,
  ExpectedShipment,
  FulfillmentRequest,
  GuideTote,
  Product,
  ReceivingEvent,
  ToteKind,
} from "./types";

/**
 * Приёмка с подсказкой (Кирилл 01.01.2027): приёмщик сканирует товар, а в какую
 * тару его класть, говорит программа. Ждёт заказ — на упаковку: мультизаказ,
 * крупный или мелкий товар отдельно. Не ждёт — на хранение.
 *
 * Тара — любая пустая: приёмщик сканирует её под тип, когда такой товар пришёл
 * впервые, и она остаётся за этим типом, пока её не закроют. У тары на упаковку
 * одно назначение — иначе на столе упаковки её не разложить (`dockQueue`).
 *
 * Здесь только правила; запись — операция `recv_unit` с заявкой (`requestId`),
 * и сервер проверяет её сам (`guidedPlan` в `cabinet/deskReceive.js`).
 */

/** Ящик, в который мелкий товар ещё влезает, см: стороны по убыванию. */
const SMALL_BOX_CM = [60, 40, 40] as const;
/** Тяжелее одному человеку в ящике не носить, кг. */
const SMALL_MAX_KG = 15;

/**
 * Крупный ли товар: не влезает в ящик 60 × 40 × 40 см или тяжелее 15 кг.
 * Размеры не заданы — считаем мелким: крупное приёмщик видит сам.
 */
export function isLarge(p: Product): boolean {
  if ((p.weightKg ?? 0) > SMALL_MAX_KG) return true;
  if (!hasDims(p)) return false;
  const sides = [p.widthCm, p.heightCm, p.depthCm].sort((a, b) => b - a);
  return sides.some((side, i) => side > SMALL_BOX_CM[i]);
}

/** Куда положить штуку. */
export interface ToteHint {
  kind: ToteKind;
  /** Назначение заказа: у тары на упаковку оно одно. */
  target?: string;
  /** Заявка, ради которой штука едет на упаковку. */
  requestId?: string;
  /** Тара, уже назначенная под такой товар; нет — просим пустую. */
  boxId?: string;
}

interface GuideData {
  shipment: ExpectedShipment;
  requests: readonly FulfillmentRequest[];
  boxes: readonly Box[];
  totes: readonly GuideTote[];
}

const units = (b: Box) => b.lines.reduce((n, l) => n + l.qty, 0);

/** В таре есть штуки, не закреплённые за заказами. */
const hasLoose = (requests: readonly FulfillmentRequest[], b: Box) =>
  b.lines.some((l) => l.qty > orderedInTote(requests, b.id, l.productId));

/**
 * Тары приёмщика, в которые ещё можно класть: этой поставки, на рампе, с
 * составом по своему типу. Уехавшую или занятую другим делом тару молча
 * забываем — экран попросит пустую.
 */
export function openTotes({ shipment, requests, boxes, totes }: GuideData): GuideTote[] {
  return totes.filter((t) => {
    const b = boxes.find((x) => x.id === t.boxId);
    if (!b || b.address || b.sealed || t.shipmentId !== shipment.id) return false;
    return t.kind === "store" ? !holdsOrders(requests, b.id) : !hasLoose(requests, b);
  });
}

/**
 * Сколько штук во всём заказе площадки: больше одной — мультизаказ. Заявка без
 * номера (FBO, ручная) — не заказ покупателя, её раскладываем по размеру.
 */
function orderUnits(requests: readonly FulfillmentRequest[], r: FulfillmentRequest): number {
  if (!r.externalId) return 1;
  const key = orderKey(r);
  return requests
    .filter((x) => x.status !== "cancelled" && orderKey(x) === key)
    .reduce((n, x) => n + x.qty, 0);
}

/**
 * В какую тару класть штуку. `held` — брак или нет кода ЧЗ: такую штуку в заказ
 * не отдают, она ждёт старшего на хранении. Туда же всё сверх поставки.
 */
export function guideUnit(
  product: Product,
  data: GuideData,
  opts: { held?: boolean } = {},
): ToteHint {
  const { shipment, requests } = data;
  const totes = openTotes(data);
  const store: ToteHint = {
    kind: "store",
    boxId: totes.find((t) => t.kind === "store")?.boxId,
  };
  const line = shipment.lines.find((l) => l.productId === product.id);
  if (opts.held || !line || line.receivedQty >= line.expectedQty) return store;

  const mine = (r: FulfillmentRequest) => (r.reservedShipmentId === shipment.id ? 0 : 1);
  const open = requests
    .filter((r) => r.productId === product.id)
    .filter((r) => r.status === "new" || r.status === "in_progress")
    .filter((r) => r.qty > (r.pickedQty ?? 0))
    // Начатую в чужой таре не трогаем: заказ лежал бы в двух местах.
    .filter((r) => (r.toteId ? totes.some((t) => t.boxId === r.toteId) : !r.pickedQty))
    .sort((a, b) => mine(a) - mine(b) || a.createdAt - b.createdAt);
  const r = open[0];
  if (!r) return store;

  const kind: ToteKind =
    orderUnits(requests, r) > 1 ? "multi" : isLarge(product) ? "large" : "small";
  const target = requestTarget(r);
  const boxId =
    r.toteId ?? totes.find((t) => t.kind === kind && (t.target ?? "") === target)?.boxId;
  return { kind, target, requestId: r.id, boxId };
}

/** Почему отсканированная тара не та. */
export type ToteScanProblem =
  | { key: "recv.guide.wrongKind"; kind: ToteKind }
  | { key: "recv.guide.wrongTote"; code: string }
  | { key: "recv.guide.notEmpty" | "recv.box.picking" | "recv.box.placed" };

/**
 * Та ли тара отсканирована. Назначенная — только она; если под такой товар тары
 * ещё нет, подойдёт пустая. Непустую берём, только когда она этой же поставки и
 * того же рода: сменился приёмщик и продолжает начатую напарником.
 */
export function checkToteScan(
  box: Box,
  hint: ToteHint,
  data: GuideData & { events: readonly ReceivingEvent[] },
): ToteScanProblem | null {
  const { requests, boxes, shipment, events } = data;
  if (box.id === hint.boxId) return null;
  const other = openTotes(data).find((t) => t.boxId === box.id);
  if (other && other.kind !== hint.kind) return { key: "recv.guide.wrongKind", kind: other.kind };
  const own = boxes.find((b) => b.id === hint.boxId);
  if (own) return { key: "recv.guide.wrongTote", code: own.barcode };
  if (box.address) return { key: "recv.box.placed" };
  const orders = holdsOrders(requests, box.id);
  if (!box.sealed && units(box) === 0 && !orders) return null;

  const lines = new Set(shipment.lines.map((l) => l.id));
  const ours =
    !box.sealed &&
    events.some((e) => e.boxId === box.id && lines.has(e.expectedShipmentLineId ?? ""));
  if (orders) {
    const r = requests.find((x) => x.id === hint.requestId);
    const fits = !!r && dockQueue(requests, box, r.productId, shipment.id, r.id).length > 0;
    return ours && fits ? null : { key: "recv.box.picking" };
  }
  return ours && hint.kind === "store" ? null : { key: "recv.guide.notEmpty" };
}

/** Сколько штук ещё не хватает заказам этой тары: её рано отдавать на упаковку. */
export function missingUnits(requests: readonly FulfillmentRequest[], boxId: string): number {
  const keys = new Set(requests.filter((r) => r.toteId === boxId && !r.packedAt).map(orderKey));
  return requests
    .filter((r) => keys.has(orderKey(r)) && (r.status === "new" || r.status === "in_progress"))
    .reduce((n, r) => n + Math.max(0, r.qty - (r.pickedQty ?? 0)), 0);
}

/**
 * Цвет рамки и звук типа тары — из меток дизайн-системы (набор выбрал Кирилл
 * 01.01.2027). Зелёный, жёлтый и красный не берём: ими говорит скан.
 */
export const TOTE_MARK: Record<
  ToteKind,
  { token: string; darkInk: boolean; notes: [number, number] }
> = {
  small: { token: "--primary", darkInk: false, notes: [880, 1175] },
  large: { token: "--tag-fulfillment", darkInk: true, notes: [523, 392] },
  multi: { token: "--tag-staff", darkInk: false, notes: [1319, 1760] },
  store: { token: "--tag-platform", darkInk: false, notes: [440, 440] },
};
