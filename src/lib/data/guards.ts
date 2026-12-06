import type {
  Box,
  CellAddress,
  ChatMessage,
  ExpectedShipment,
  FulfillmentRequest,
  Pallet,
  Product,
  ReceivingEvent,
  Device,
  DocRecord,
  PayAdjustment,
  StaffEvent,
  StaffMember,
  WarehouseTask,
  Dispute,
  OutboundBox,
} from "../types";

/**
 * Проверка формы данных на границе хранилища (п.0.4).
 *
 * Это НЕ схема на каждое поле: задача — отличить «это вообще похоже на
 * Product/Box/Pallet» от мусора. Сегодня она страхует от испорченного
 * localStorage одного домена (не роняя приложение целиком), завтра встретит
 * первый неожиданный ответ настоящего backend. Полная валидация каждого поля
 * тут была бы вторым описанием типов, которое разъедется с первым.
 */

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const hasId = (v: unknown): v is Rec => isRec(v) && isStr(v.id) && v.id !== "";

export type Guard<T> = (value: unknown) => value is T;

export const isCellAddress: Guard<CellAddress> = (v): v is CellAddress =>
  isRec(v) && isStr(v.floorId) && isStr(v.moduleId) && isNum(v.shelfIndex) && isNum(v.cellIndex);

/**
 * Строка тары или короба: товар и целое число штук. То же правило у сервера
 * (`cabinet/moves.js`): строку с «1.5» или без товара он не запишет, и вся
 * синхронизация встала бы на ней. Поэтому такая запись теряется здесь, с
 * предупреждением в консоль, а не на сервере молча.
 */
const isBoxLine = (v: unknown): boolean =>
  isRec(v) && isStr(v.productId) && v.productId !== "" && Number.isInteger(v.qty);

export const isProduct: Guard<Product> = (v): v is Product =>
  hasId(v) && isStr(v.name) && isStr(v.sku);

/**
 * Товар без штрихкода или категории — живая запись, а не мусор: так его
 * пишут старый архив, сторонний клиент API или ручная правка. Выкидывать его
 * нельзя (пропал бы товар с остатками), а экраны зовут `barcode.toLowerCase()`
 * и `category.localeCompare()` без проверки. Поэтому строковые поля, которых
 * нет, становятся пустой строкой — «кода нет» в смысле типа `Product`.
 * Сервер такой товар принимает: снимок кабинета он не разбирает по полям.
 */
export function fixProduct(v: unknown): unknown {
  if (!isRec(v)) return v;
  const codesOk = v.codes === undefined || (Array.isArray(v.codes) && v.codes.every(isStr));
  if (isStr(v.barcode) && isStr(v.category) && codesOk) return v;
  const out: Rec = {
    ...v,
    barcode: isStr(v.barcode) ? v.barcode : "",
    category: isStr(v.category) ? v.category : "",
  };
  if (Array.isArray(v.codes)) out.codes = v.codes.filter(isStr);
  else delete out.codes;
  return out;
}

export const isBox: Guard<Box> = (v): v is Box =>
  hasId(v) &&
  isStr(v.barcode) &&
  Array.isArray(v.lines) &&
  v.lines.every(isBoxLine) &&
  (v.address === undefined || isCellAddress(v.address));

export const isPallet: Guard<Pallet> = (v): v is Pallet =>
  hasId(v) &&
  isStr(v.barcode) &&
  Array.isArray(v.boxIds) &&
  v.boxIds.every(isStr) &&
  (v.address === undefined || isCellAddress(v.address));

export const isExpectedShipment: Guard<ExpectedShipment> = (v): v is ExpectedShipment =>
  hasId(v) &&
  isStr(v.source) &&
  Array.isArray(v.lines) &&
  v.lines.every((l) => hasId(l) && isStr((l as Rec).productId) && isNum((l as Rec).expectedQty));

export const isReceivingEvent: Guard<ReceivingEvent> = (v): v is ReceivingEvent =>
  hasId(v) && isStr(v.productId) && isNum(v.qty) && isNum(v.timestamp);

export const isRequest: Guard<FulfillmentRequest> = (v): v is FulfillmentRequest =>
  hasId(v) && isStr(v.productId) && isNum(v.qty) && isStr(v.status);

/** Спорное: вид, кто нашёл и когда; решённое обязано знать, кто и что решил. */
export const isDispute: Guard<Dispute> = (v): v is Dispute => {
  if (!hasId(v) || !isStr(v.kind) || !isStr(v.raisedBy) || !isNum(v.raisedAt) || !isNum(v.qty))
    return false;
  if (v.resolution === undefined) return true;
  return isStr(v.resolution) && isStr(v.resolvedBy) && isNum(v.resolvedAt);
};
/** Короб отгрузки: код, состав и заявки списками, дата создания. */
export const isOutboundBox: Guard<OutboundBox> = (v): v is OutboundBox =>
  hasId(v) &&
  isStr(v.code) &&
  Array.isArray(v.lines) &&
  v.lines.every(isBoxLine) &&
  Array.isArray(v.requestIds) &&
  Array.isArray(v.packedBy) &&
  isNum(v.createdAt);
/** Устройство склада: имя, вид места и дата привязки. */
export const isDevice: Guard<Device> = (v): v is Device =>
  hasId(v) && isStr(v.name) && isStr(v.station) && isNum(v.createdAt);
/** Документ склада: вид, источник, статус и правки. */
export const isDocRecord: Guard<DocRecord> = (v): v is DocRecord => {
  if (!hasId(v) || !isStr(v.sourceId) || !isRec(v.edits)) return false;
  if (v.kind !== "receiving" && v.kind !== "shipment") return false;
  if (v.status === "draft") return true;
  // Подтверждённый без снимка, автора или даты — не подтверждённый: такую
  // запись можно было бы подложить через резервную копию.
  return (
    v.status === "confirmed" &&
    isRec(v.snapshot) &&
    Array.isArray((v.snapshot as Rec).lines) &&
    isStr(v.confirmedBy) &&
    isNum(v.confirmedAt)
  );
};
const PAY_KINDS = new Set(["deduction", "bonus", "allowance"]);
/** Поправка часов: минуты со знаком, не ноль и не больше суток. */
const isHoursFix = (v: Record<string, unknown>) =>
  v.kind === "hours" &&
  Number.isInteger(v.minutes) &&
  v.minutes !== 0 &&
  Math.abs(v.minutes as number) <= 24 * 60;
/** Корректировка оплаты: вид из трёх, сумма больше нуля. */
export const isPayAdjustment: Guard<PayAdjustment> = (v): v is PayAdjustment =>
  hasId(v) &&
  isStr(v.staffId) &&
  isNum(v.at) &&
  (isHoursFix(v) ||
    (PAY_KINDS.has(v.kind as string) && isNum(v.amount) && (v.amount as number) > 0));
export const isStaffEvent: Guard<StaffEvent> = (v): v is StaffEvent =>
  hasId(v) && isStr(v.staffId) && isStr(v.type) && isNum(v.at);
/** Задание на операцию: вид, объём, статус и дата заведения. */
export const isTask: Guard<WarehouseTask> = (v): v is WarehouseTask =>
  hasId(v) && isStr(v.kind) && isNum(v.qty) && isStr(v.status) && isNum(v.createdAt);

export const isStaffMember: Guard<StaffMember> = (v): v is StaffMember => hasId(v) && isStr(v.name);

/**
 * Сообщение переписки. `from` проверяется только на «строка»: список ролей
 * живёт в `UserRole` и меняется вместе с продуктом, а здесь важно отличить
 * реплику от мусора, а не пересказать перечисление вторым списком, который
 * разъедется с первым.
 */
export const isChatMessage: Guard<ChatMessage> = (v): v is ChatMessage =>
  hasId(v) && isStr(v.from) && isStr(v.text) && isNum(v.at);

/**
 * Отфильтровать список по проверке формы. Возвращает и сами записи, и число
 * выброшенных: молча терять данные нельзя — про потерю нужно хотя бы сказать
 * в консоль, чтобы её было видно при разборе жалобы «пропала коробка».
 */
export function keepValid<T>(
  value: unknown,
  guard: Guard<T>,
  label: string,
): { items: T[]; dropped: number } {
  if (!Array.isArray(value)) return { items: [], dropped: 0 };
  const items = value.filter(guard);
  const dropped = value.length - items.length;
  if (dropped > 0) {
    console.warn(`[uklad] ${label}: отброшено записей неверной формы — ${dropped}`);
  }
  return { items, dropped };
}
