import { liveReceipts } from "./recvUndo";
import { normalizeCode, PALLET_PREFIX } from "./barcode";
import { enabledAt, loggedUnitAt, priceAt, priceMoment } from "./servicePrices";
import type {
  Box,
  ExpectedShipment,
  FulfillmentRequest,
  OperationEntry,
  OutboundBox,
  Pallet,
  Product,
  ReceivingEvent,
  CustomService,
  CustomServiceKind,
  ServiceKind,
  ServiceSettings,
  ServiceUnit,
  Shipment,
  StaffMember,
  WarehouseTask,
} from "./types";

/**
 * Учёт услуг склада: какие операции бывают, как из фактов собирается журнал
 * и как журнал превращается в отчёт для счёта продавцу. Чистые функции — о
 * хранилище не знают, стор только подаёт им данные.
 */

export interface ServiceSpec {
  kind: ServiceKind;
  unit: ServiceUnit;
  /** Считается системой по фактам, а не заданием. */
  auto: boolean;
  /** Включена ли у склада по умолчанию — то, что есть на любом складе. */
  defaultOn: boolean;
}

/**
 * Каталог услуг в порядке пути товара: от ворот до машины. Порядок здесь и
 * есть порядок строк в настройке и в отчёте — человек читает их как маршрут.
 */
export const SERVICES: ServiceSpec[] = [
  { kind: "unloading", unit: "vehicle", auto: false, defaultOn: false },
  { kind: "cargo_pallet", unit: "pallet", auto: true, defaultOn: true },
  { kind: "cargo_box", unit: "box", auto: true, defaultOn: true },
  { kind: "item_receiving", unit: "unit", auto: true, defaultOn: true },
  // Хранение — сутки занятого места с размещения до ухода с полки (`storage.ts`).
  { kind: "storage_pallet", unit: "pallet_day", auto: true, defaultOn: true },
  { kind: "storage_box", unit: "box_day", auto: true, defaultOn: true },
  { kind: "quality_check", unit: "unit", auto: false, defaultOn: false },
  { kind: "marking", unit: "unit", auto: false, defaultOn: true },
  { kind: "honest_sign", unit: "unit", auto: false, defaultOn: false },
  { kind: "repacking", unit: "unit", auto: false, defaultOn: false },
  { kind: "kitting", unit: "unit", auto: false, defaultOn: false },
  { kind: "picking", unit: "unit", auto: true, defaultOn: true },
  // Упаковка — по факту стола (`packedAt`), заказ площадки один раз, сколько
  // бы строк в нём ни было (прогон FBS 04.12: заданием её никто не заводил,
  // и упакованный заказ в счёт не попадал).
  { kind: "packing", unit: "order", auto: true, defaultOn: true },
  { kind: "fbo_box", unit: "box", auto: false, defaultOn: false },
  { kind: "palletizing", unit: "pallet", auto: false, defaultOn: false },
  { kind: "ship_parcel", unit: "order", auto: true, defaultOn: true },
  { kind: "ship_box", unit: "box", auto: true, defaultOn: true },
  { kind: "ship_pallet", unit: "pallet", auto: true, defaultOn: true },
  { kind: "loading", unit: "trip", auto: true, defaultOn: false },
  { kind: "returns", unit: "unit", auto: false, defaultOn: true },
  { kind: "inventory", unit: "cell", auto: false, defaultOn: false },
  { kind: "photo", unit: "unit", auto: false, defaultOn: false },
];

const SPEC = new Map<ServiceKind, ServiceSpec>(SERVICES.map((s) => [s.kind, s]));

export function isCustomKind(kind: ServiceKind): kind is CustomServiceKind {
  return kind.startsWith("custom:");
}

/** Своя услуга как строка каталога: ручная, включена с момента добавления. */
function customSpec(c: CustomService): ServiceSpec {
  return { kind: c.kind, unit: c.unit, auto: false, defaultOn: true };
}

/**
 * Каталог склада: встроенные услуги и свои — в конце. Убранные свои услуги —
 * только по `withArchived`: отчёту за прошлое они нужны, настройке и новым
 * заданиям — нет.
 */
export function allServices(
  settings?: ServiceSettings,
  { withArchived = false }: { withArchived?: boolean } = {},
): ServiceSpec[] {
  const custom = (settings?.custom ?? []).filter((c) => withArchived || c.archivedAt == null);
  return [...SERVICES, ...custom.map(customSpec)].map((s) => withUnitNow(s, settings));
}

/** Строка каталога с сегодняшней единицей. У автоуслуг она своя навсегда. */
function withUnitNow(s: ServiceSpec, settings?: ServiceSettings): ServiceSpec {
  const unit = s.auto ? undefined : settings?.unitLog?.[s.kind]?.at(-1)?.unit;
  return unit ? { ...s, unit } : s;
}

/** Единица услуги в момент `at` — для счёта и карточки задания. */
export function unitAt(settings: ServiceSettings, kind: ServiceKind, at: number): ServiceUnit {
  const own = settings.custom?.find((c) => c.kind === kind);
  const spec = SPEC.get(kind);
  const logged = spec?.auto ? null : loggedUnitAt(settings, kind, at);
  return logged ?? own?.unit ?? spec?.unit ?? "unit";
}

/** За что и почём считается операция журнала: одно правило экрану и выгрузке. */
export function entryRate(
  settings: ServiceSettings,
  e: Pick<OperationEntry, "kind" | "at" | "createdAt">,
): { unit: ServiceUnit; price: number | null } {
  return {
    unit: unitAt(settings, e.kind, e.createdAt ?? e.at),
    price: priceAt(settings, e.kind, priceMoment(settings, e.kind, e.at, e.createdAt)),
  };
}

export function serviceSpec(
  kind: ServiceKind,
  settings?: ServiceSettings,
): ServiceSpec | undefined {
  const own = settings?.custom?.find((c) => c.kind === kind);
  const spec = own ? customSpec(own) : SPEC.get(kind);
  return spec && withUnitNow(spec, settings);
}

/** Название своей услуги; у встроенной — `undefined`, подпись берётся из словаря. */
export function customServiceName(
  settings: ServiceSettings | undefined,
  kind: ServiceKind,
): string | undefined {
  return isCustomKind(kind) ? settings?.custom?.find((c) => c.kind === kind)?.name : undefined;
}

/** Включена ли услуга у склада: явная настройка, иначе — значение по умолчанию. */
export function isServiceOn(settings: ServiceSettings, kind: ServiceKind): boolean {
  return settings.enabled?.[kind] ?? serviceSpec(kind, settings)?.defaultOn ?? false;
}

/**
 * Была ли услуга включена в момент `at` — для счёта за прошлое. Сегодняшний
 * флаг тут врёт: включили сегодня — в прошлый месяц попали бы операции, за
 * которые не договаривались; выключили — выставленный счёт похудел бы.
 */
export function isServiceOnAt(settings: ServiceSettings, kind: ServiceKind, at: number): boolean {
  return enabledAt(settings, kind, at) ?? serviceSpec(kind, settings)?.defaultOn ?? false;
}

/** Услуги, на которые можно завести задание: включённые и не авто. */
export function taskKinds(settings: ServiceSettings): ServiceKind[] {
  return allServices(settings)
    .filter((s) => !s.auto && isServiceOn(settings, s.kind))
    .map((s) => s.kind);
}

/**
 * Кто из персонала склада — вошедший человек: по почте, иначе по имени.
 * Пусто — вошедшего нет в списке персонала, «Взять себе» не показываем.
 */
export function myStaffId(
  staff: StaffMember[] | undefined,
  user: { email?: string; name?: string },
): string | undefined {
  const mail = user.email?.trim().toLowerCase();
  const byMail = mail ? staff?.find((m) => m.email?.trim().toLowerCase() === mail) : undefined;
  if (byMail) return byMail.id;
  const name = user.name?.trim();
  return name ? staff?.find((m) => m.name.trim() === name)?.id : undefined;
}

/**
 * Чья это работа для выработки и сдельной оплаты. Строка из загруженной
 * резервной копии (`restored`, «Безопасность» 27.11) на сотрудника не
 * считается: файл можно поправить руками, а оплату по нему — нет.
 */
export const workedBy = (x: { staffId?: string; restored?: boolean }): string | undefined =>
  x.restored ? undefined : x.staffId;

export interface OperationFacts {
  tasks: WarehouseTask[];
  pallets: Pallet[];
  boxes: Box[];
  receivingEvents: ReceivingEvent[];
  requests: FulfillmentRequest[];
  shipments: Shipment[];
  products: Product[];
  /** Короба отгрузки: по ним погруженное место знает свои заказы и продавца. */
  outboundBoxes?: OutboundBox[];
  /** Поставки со сверкой: по строке приёмки тара знает, какую поставку приняла. */
  expectedShipments?: ExpectedShipment[];
}

/**
 * Журнал операций: все оказанные услуги одним списком.
 *
 * Собирается из фактов, которые система и так пишет, плюс закрытых заданий.
 * Не хранится отдельно — иначе два источника правды разъехались бы на первой
 * же отменённой приёмке. Продавец определяется по товару: паллета товара не
 * знает и остаётся без продавца, короб берёт продавца первой строки.
 * Отгрузку продавец оплачивает местами (`shipmentPlaces`), рейс — расход склада.
 */
export function operationLog(f: OperationFacts): OperationEntry[] {
  const partnerOf = new Map(f.products.map((p) => [p.id, p.partnerId]));
  const requestById = new Map(f.requests.map((r) => [r.id, r]));
  const out: OperationEntry[] = [];
  // Отменённый скан и сама отмена — не приёмка: ни в счёт, ни в выработку,
  // ни в первое принятое место (`liveReceipts`).
  const receipts = liveReceipts(f.receivingEvents);

  // Принятое место — то, что прошло грузовую приёмку (`shipmentId`) или в
  // которое приняли товар. Тара и паллеты, под которые ярлык напечатали
  // заранее, услугой не считаются: иначе пачка ярлыков уходила бы продавцу в
  // счёт как принятые короба. Продавца берём по принятому, а не по тому, что
  // лежит сейчас: упакованный короб пуст, а приёмку оплатить всё равно надо.
  const firstInto = new Map<string, ReceivingEvent>();
  for (const e of receipts) {
    const seen = firstInto.get(e.boxId);
    if (!seen || e.timestamp < seen.timestamp) firstInto.set(e.boxId, e);
  }
  // Тара служит много раз: каждая приёмка в неё — своя услуга (Сломать Уклад
  // 24.12: приняли поставку в тару, освободили, через месяц приняли снова —
  // в счёт ушёл один короб на всю жизнь тары). Одна приёмка — одна поставка
  // со сверкой; без сверки — один день: два захода в тот же день — одна тара.
  const supplyOfLine = new Map<string, string>();
  for (const sh of f.expectedShipments ?? [])
    for (const l of sh.lines) supplyOfLine.set(l.id, sh.id);
  const visits = new Map<string, ReceivingEvent>();
  for (const e of receipts) {
    const supply = e.expectedShipmentLineId ? supplyOfLine.get(e.expectedShipmentLineId) : null;
    const key = `${e.boxId}:${supply ? `s-${supply}` : `d-${localDay(e.timestamp)}`}`;
    const seen = visits.get(key);
    if (!seen || e.timestamp < seen.timestamp) visits.set(key, e);
  }
  const cargoBoxes = new Set<string>();
  const boxIds = new Set(f.boxes.map((b) => b.id));
  for (const b of f.boxes) {
    // Место грузовой приёмки (`shipmentId`) принято один раз — у ворот.
    if (!b.shipmentId) continue;
    cargoBoxes.add(b.id);
    const productId = firstInto.get(b.id)?.productId ?? b.lines[0]?.productId;
    out.push({
      id: `box:${b.id}`,
      kind: "cargo_box",
      qty: 1,
      at: b.createdAt,
      partnerId: productId ? partnerOf.get(productId) : undefined,
      source: "auto",
    });
  }
  for (const [key, e] of visits) {
    if (!boxIds.has(e.boxId) || cargoBoxes.has(e.boxId)) continue;
    out.push({
      id: `box:${key}`,
      kind: "cargo_box",
      qty: 1,
      at: e.timestamp,
      partnerId: partnerOf.get(e.productId),
      source: "auto",
    });
  }
  for (const id of firstInto.keys()) if (boxIds.has(id)) cargoBoxes.add(id);
  for (const p of f.pallets) {
    const used = p.boxIds.filter((id) => cargoBoxes.has(id));
    if (!p.shipmentId && used.length === 0) continue;
    const productId = used.map((id) => firstInto.get(id)?.productId).find(Boolean);
    out.push({
      id: `pal:${p.id}`,
      kind: "cargo_pallet",
      qty: 1,
      at: p.createdAt,
      partnerId: productId ? partnerOf.get(productId) : undefined,
      source: "auto",
    });
  }
  for (const e of receipts) {
    out.push({
      id: `rcv:${e.id}`,
      kind: "item_receiving",
      qty: e.qty,
      at: e.timestamp,
      staffId: workedBy(e),
      partnerId: partnerOf.get(e.productId),
      source: "auto",
    });
  }
  // Сборка: собранное количество, а не заказанное — частично собранная заявка
  // оплачивается по факту. Отменённая до сборки не стоила складу ничего.
  // В счёт идёт закрытая сборка — собрана, уехала или отменена после первой
  // штуки, — одной строкой и одной датой, которая потом не сдвигается. Заявка
  // в работе ждёт закрытия: иначе 3 штуки 30 ноября попадали в ноябрь, а все 5
  // после добора 2 декабря — ещё и в декабрь (Сломать Уклад 24.12), а
  // отменённая переезжала в месяц своей последней правки (`updatedAt`).
  for (const r of f.requests) {
    const closed = r.status === "done" || r.status === "shipped" || r.status === "cancelled";
    if (!closed) continue;
    const picked = r.pickedQty ?? (r.status === "done" || r.status === "shipped" ? r.qty : 0);
    if (picked <= 0) continue;
    out.push({
      id: `pick:${r.id}`,
      kind: "picking",
      qty: picked,
      at: r.pickedAt ?? r.startedAt ?? r.createdAt,
      partnerId: partnerOf.get(r.productId),
      source: "auto",
    });
  }
  out.push(...packedOrders(f.requests, partnerOf));
  for (const s of f.shipments) out.push(...shipmentPlaces(s, f, partnerOf, requestById));
  for (const t of f.tasks) {
    if (t.status !== "done" || t.doneAt == null) continue;
    // Услугу, которую система считает сама, заданием не задваиваем: старое
    // задание «Упаковка» плюс упакованный заказ — два счёта за одну работу.
    if (SPEC.get(t.kind)?.auto) continue;
    out.push({
      id: `task:${t.id}`,
      kind: t.kind,
      qty: t.qty,
      at: t.doneAt,
      createdAt: t.createdAt,
      staffId: workedBy(t),
      partnerId: t.partnerId,
      source: "task",
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Сутки по Москве (UTC+3, без летнего времени) — ключ приёмки без сверки и
 *  строка расшифровки: у склада пока нет своего часового пояса, а от пояса
 *  браузера счёт зависеть не должен. */
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
function localDay(ms: number): string {
  return new Date(ms + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

interface ReportRow {
  /** Вид, единица и цена: у одной услуги строк столько, сколько их было. */
  key: string;
  kind: ServiceKind;
  unit: ServiceUnit;
  qty: number;
  price: number | null;
  /** null — цена не задана: «0 ₽» здесь соврал бы, что услуга бесплатная. */
  sum: number | null;
  /** Из чего набралось количество: сутки по Москве → сколько, по порядку. */
  days: DayQty[];
}

/** Сколько услуги оказано за сутки (`YYYY-MM-DD` по Москве). */
export interface DayQty {
  day: string;
  qty: number;
}

export interface ServiceReport {
  rows: ReportRow[];
  /** Сумма по строкам с заданной ценой. */
  total: number;
  /** Есть строки без цены — итог неполный, и экран обязан это сказать. */
  unpriced: boolean;
}

export interface ReportFilter {
  from: number;
  to: number;
  /** Только этот продавец. Пусто — все. */
  partnerId?: string;
}

/**
 * Отчёт по услугам за период: строка на вид услуги и цену в порядке каталога.
 * Цена — та, что действовала в момент операции (`priceAt`), а не сегодняшняя:
 * поменяли прайс — прошлый месяц не сдвинулся. Сменилась внутри периода —
 * две строки: «100 шт × 10 ₽» и «50 шт × 12 ₽», от старой цены к новой.
 * Сменилась единица («за что») — тоже две строки: штуки с паллетами не сложить.
 * Операция по услуге, выключенной в её момент (`isServiceOnAt`), в отчёт не
 * попадает, даже если факт был, — склад её тогда не продавал. Включили или
 * выключили позже — прошлый период не меняется.
 */
export function serviceReport(
  log: OperationEntry[],
  settings: ServiceSettings,
  filter: ReportFilter,
): ServiceReport {
  // Вид услуги → единица и цена → сколько и когда впервые (порядок строк услуги).
  type Part = {
    unit: ServiceUnit;
    price: number | null;
    n: number;
    first: number;
    days: Map<string, number>;
  };
  const qty = new Map<ServiceKind, Map<string, Part>>();
  for (const e of log) {
    // Наоборот, а не `e.at < from`: операция без даты иначе вошла бы в каждый месяц.
    if (!(e.at >= filter.from && e.at <= filter.to)) continue;
    if (filter.partnerId && e.partnerId !== filter.partnerId) continue;
    if (!isServiceOnAt(settings, e.kind, e.at)) continue;
    const rate = entryRate(settings, e);
    const byRate = qty.get(e.kind) ?? new Map<string, Part>();
    const key = `${rate.unit}@${rate.price ?? "-"}`;
    const cur = byRate.get(key) ?? { ...rate, n: 0, first: e.at, days: new Map() };
    const day = localDay(e.at);
    cur.days.set(day, (cur.days.get(day) ?? 0) + e.qty);
    byRate.set(key, { ...cur, n: cur.n + e.qty, first: Math.min(cur.first, e.at) });
    qty.set(e.kind, byRate);
  }
  const rows: ReportRow[] = [];
  let total = 0;
  let unpriced = false;
  for (const s of allServices(settings, { withArchived: true })) {
    const byRate = qty.get(s.kind);
    if (!byRate) continue;
    const parts = [...byRate.values()].filter((v) => v.n > 0).sort((a, b) => a.first - b.first);
    for (const { unit, price, n, days } of parts) {
      const sum = price == null ? null : Math.round(price * n * 100) / 100;
      if (sum == null) unpriced = true;
      else total += sum;
      rows.push({
        key: `${s.kind}@${unit}@${price ?? "-"}`,
        kind: s.kind,
        unit,
        qty: n,
        price,
        sum,
        days: [...days]
          .map(([day, q]) => ({ day, qty: q }))
          .sort((a, b) => (a.day < b.day ? -1 : 1)),
      });
    }
  }
  return { rows, total: Math.round(total * 100) / 100, unpriced };
}

/**
 * Упаковка заказа: строка на заказ площадки, упакованный на столе. Заказ Ozon
 * из двух товаров — две заявки, но одна посылка и одна упаковка. Дата — первая
 * упакованная строка. Заявка без номера площадки (поставка FBO) сюда не идёт:
 * она пакуется в короб поставки, это услуга «Короб FBO». Упаковали, а потом
 * отменили — работа сделана и оплачивается, как и сборка.
 */
function packedOrders(
  requests: readonly FulfillmentRequest[],
  partnerOf: Map<string, string | undefined>,
): OperationEntry[] {
  const orders = new Map<string, OperationEntry>();
  for (const r of requests) {
    const key = orderKey(r);
    if (!key || r.packedAt == null) continue;
    const seen = orders.get(key);
    if (seen && seen.at <= r.packedAt) continue;
    orders.set(key, {
      id: `pack:${key}`,
      kind: "packing",
      qty: 1,
      at: r.packedAt,
      staffId: r.packedBy,
      partnerId: partnerOf.get(r.productId),
      source: "auto",
    });
  }
  return [...orders.values()];
}

/** Заказ площадки: у него есть источник и номер — он едет отдельной посылкой. */
function orderKey(r: FulfillmentRequest): string | null {
  return r.source && r.source !== "manual" && r.externalId
    ? `${r.source}:${r.externalId.trim().toLowerCase()}`
    : null;
}

/**
 * Отгрузка для счёта продавцу — по местам, а не долей рейса (решение 10.11).
 * Долю рейса продавец не может посчитать заранее: она зависит от того, кто
 * ещё поехал в машине. Место — может: «посылка — N ₽, короб — M ₽».
 *
 *  — **посылка**: каждый заказ площадки (FBS, ПВЗ) — сколько бы штук в нём ни
 *    было. Короб отгрузки, в котором едут только такие заказы, отдельно не
 *    считается: продавец уже платит за посылки;
 *  — **короб** и **паллета**: места, отсканированные на погрузке. Продавец —
 *    по составу места, а если состав неизвестен — по рейсу, когда в нём товар
 *    одного продавца. Иначе место остаётся без продавца, а не уходит первому.
 *
 * Сам рейс — строка без продавца: это расход склада, по умолчанию выключен.
 */
function shipmentPlaces(
  s: Shipment,
  f: OperationFacts,
  partnerOf: Map<string, string | undefined>,
  requestById: Map<string, FulfillmentRequest>,
): OperationEntry[] {
  const base = { at: s.shippedAt, staffId: workedBy(s), source: "auto" as const };
  const out: OperationEntry[] = [{ ...base, id: `trip:${s.id}`, kind: "loading", qty: 1 }];
  const reqs = s.requestIds.flatMap((id) => requestById.get(id) ?? []);
  const sellers = new Set(reqs.map((r) => partnerOf.get(r.productId)));
  const onlySeller = sellers.size === 1 ? [...sellers][0] : undefined;
  const sellerOfLines = (lines: readonly { productId: string }[]) =>
    lines.map((l) => partnerOf.get(l.productId)).find(Boolean) ?? onlySeller;

  const parcels = new Map<string, string | undefined>();
  for (const r of reqs) {
    const key = orderKey(r);
    if (key && !parcels.has(key)) parcels.set(key, partnerOf.get(r.productId));
  }
  for (const [key, partnerId] of parcels)
    out.push({ ...base, id: `parcel:${s.id}:${key}`, kind: "ship_parcel", qty: 1, partnerId });

  const outbound = new Map(
    (f.outboundBoxes ?? [])
      .filter((b) => b.shipmentId === s.id)
      .map((b) => [normalizeCode(b.code), b]),
  );
  const boxByCode = new Map(f.boxes.map((b) => [normalizeCode(b.barcode), b]));
  const palletByCode = new Map(f.pallets.map((p) => [normalizeCode(p.barcode), p]));
  const boxById = new Map(f.boxes.map((b) => [b.id, b]));
  const codes = new Set([...(s.units ?? []).map(normalizeCode), ...outbound.keys()]);
  for (const code of codes) {
    const id = `place:${s.id}:${code}`;
    const pallet = palletByCode.get(code);
    if (pallet || code.startsWith(PALLET_PREFIX)) {
      const lines = (pallet?.boxIds ?? []).flatMap((b) => boxById.get(b)?.lines ?? []);
      out.push({ ...base, id, kind: "ship_pallet", qty: 1, partnerId: sellerOfLines(lines) });
      continue;
    }
    const ob = outbound.get(code);
    if (ob) {
      if (ob.place) {
        // Грузовое место закрытой сортировки своих строк не знает: в нём едут
        // посылки и короба этого места сортировки, и каждый из них уже в счёте
        // своим видом (посылка, короб). Место сверху — второй счёт за тот же
        // груз (прогон FBS 04.12: «Отгрузка посылки 1» и «Отгрузка короба 1»).
        // Место сортировки служит каждый день, поэтому состав — только эта
        // машина, а не вся история места («Безопасность» #364).
        const inside = (f.outboundBoxes ?? []).some(
          (b) =>
            !b.place &&
            b.shipmentId === s.id &&
            b.sortCode &&
            normalizeCode(b.sortCode) === normalizeCode(ob.sortCode ?? ""),
        );
        if (inside) continue;
        // Состав неизвестен — место считаем само, своим видом.
        const kind = ob.place === "pallet" ? "ship_pallet" : "ship_box";
        out.push({ ...base, id, kind, qty: 1, partnerId: onlySeller });
        continue;
      }
      const onlyParcels =
        ob.requestIds.length > 0 &&
        ob.requestIds.every((r) => {
          const req = requestById.get(r);
          return req ? orderKey(req) !== null : false;
        });
      if (onlyParcels) continue;
      out.push({ ...base, id, kind: "ship_box", qty: 1, partnerId: sellerOfLines(ob.lines) });
      continue;
    }
    const box = boxByCode.get(code);
    out.push({ ...base, id, kind: "ship_box", qty: 1, partnerId: sellerOfLines(box?.lines ?? []) });
  }
  return out;
}
