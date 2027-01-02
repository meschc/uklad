// Собрано из src/lib/billing.ts: `npm run billing`. Руками не править.
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/lib/billing.ts
var billing_exports = {};
__export(billing_exports, {
  BILLING_LISTS: () => BILLING_LISTS,
  buildInvoiceDoc: () => buildInvoiceDoc,
  isClosed: () => isClosed,
  sellerBills: () => sellerBills
});
module.exports = __toCommonJS(billing_exports);

// src/lib/data/guards.ts
var isRec = (v) => typeof v === "object" && v !== null;
var isStr = (v) => typeof v === "string";
var isNum = (v) => typeof v === "number" && Number.isFinite(v);
var hasId = (v) => isRec(v) && isStr(v.id) && v.id !== "";
var isCellAddress = (v) => isRec(v) && isStr(v.floorId) && isStr(v.moduleId) && isNum(v.shelfIndex) && isNum(v.cellIndex);
var isBoxLine = (v) => isRec(v) && isStr(v.productId) && v.productId !== "" && Number.isInteger(v.qty);
var isProduct = (v) => hasId(v) && isStr(v.name) && isStr(v.sku);
var isBox = (v) => hasId(v) && isStr(v.barcode) && Array.isArray(v.lines) && v.lines.every(isBoxLine) && (v.address === void 0 || isCellAddress(v.address));
var isPallet = (v) => hasId(v) && isStr(v.barcode) && Array.isArray(v.boxIds) && v.boxIds.every(isStr) && (v.address === void 0 || isCellAddress(v.address));
var isExpectedShipment = (v) => hasId(v) && isStr(v.source) && Array.isArray(v.lines) && v.lines.every((l) => hasId(l) && isStr(l.productId) && isNum(l.expectedQty));
var isReceivingEvent = (v) => hasId(v) && isStr(v.productId) && isNum(v.qty) && isNum(v.timestamp);
var isRequest = (v) => hasId(v) && isStr(v.productId) && isNum(v.qty) && isStr(v.status);
var isDispute = (v) => {
  if (!hasId(v) || !isStr(v.kind) || !isStr(v.raisedBy) || !isNum(v.raisedAt) || !isNum(v.qty))
    return false;
  if (v.resolution === void 0) return true;
  return isStr(v.resolution) && isStr(v.resolvedBy) && isNum(v.resolvedAt);
};
var isOutboundBox = (v) => hasId(v) && isStr(v.code) && Array.isArray(v.lines) && v.lines.every(isBoxLine) && Array.isArray(v.requestIds) && Array.isArray(v.packedBy) && isNum(v.createdAt);
var isDocRecord = (v) => {
  if (!hasId(v) || !isStr(v.sourceId) || !isRec(v.edits)) return false;
  if (v.kind !== "receiving" && v.kind !== "shipment") return false;
  if (v.status === "draft") return true;
  return v.status === "confirmed" && isRec(v.snapshot) && Array.isArray(v.snapshot.lines) && isStr(v.confirmedBy) && isNum(v.confirmedAt);
};
var isStaffEvent = (v) => hasId(v) && isStr(v.staffId) && isStr(v.type) && isNum(v.at);
var isTask = (v) => hasId(v) && isStr(v.kind) && isNum(v.qty) && isStr(v.status) && isNum(v.createdAt);
function keepValid(value, guard, label) {
  if (!Array.isArray(value)) return { items: [], dropped: 0 };
  const items = value.filter(guard);
  const dropped = value.length - items.length;
  if (dropped > 0) {
    console.warn(`[uklad] ${label}: отброшено записей неверной формы — ${dropped}`);
  }
  return { items, dropped };
}

// src/lib/data/archiveLists.ts
function isTrip(v) {
  if (typeof v !== "object" || v === null) return false;
  const t = v;
  return typeof t.id === "string" && Array.isArray(t.requestIds) && typeof t.shippedAt === "number";
}
var GUARDS = {
  requests: isRequest,
  expectedShipments: isExpectedShipment,
  receivingEvents: isReceivingEvent,
  shipments: isTrip,
  tasks: isTask,
  disputes: isDispute,
  outboundBoxes: isOutboundBox,
  docRecords: isDocRecord,
  staffEvents: isStaffEvent
};
var NEWEST_FIRST = /* @__PURE__ */ new Set([
  "expectedShipments",
  "requests",
  "shipments",
  "tasks",
  "disputes"
]);
function groupArchive(rows) {
  const sorted = [...rows].sort((a, b) => a.pos - b.pos);
  const out = {};
  for (const r of sorted) {
    if (!(r.d in GUARDS)) continue;
    ((out[r.w] ??= {})[r.d] ??= []).push(r.data);
  }
  for (const [w, lists] of Object.entries(out)) {
    for (const [d, list] of Object.entries(lists)) {
      const guard = GUARDS[d];
      lists[d] = keepValid(list, guard, `archive.${w || "company"}.${d}`).items;
    }
  }
  return out;
}
var keepList = (key, value) => keepValid(value, GUARDS[key], key).items;
function mergeArchive(key, live, archived) {
  if (!archived || archived.length === 0) return live;
  const ids = new Set(live.map((x) => x.id));
  const old = archived.filter((x) => !ids.has(x.id));
  if (old.length === 0) return live;
  return NEWEST_FIRST.has(key) ? [...live, ...old] : [...old, ...live];
}

// src/lib/i18n/operations.ts
var ru = {
  "ops.title": "Услуги и цены",
  "ops.subtitle": "Какие услуги оказывает склад, почём и сколько их набралось для счёта",
  "ops.svc.removed": "Услуга удалена",
  "ops.custom.name": "Название услуги",
  "ops.custom.example": "Например: фото на манекене",
  "ops.custom.add": "Добавить услугу",
  "ops.custom.remove": "Убрать из каталога",
  "ops.custom.removed": "Услуга «{name}» убрана",
  "ops.tab.services": "Услуги",
  "ops.tab.report": "Отчёт",
  "ops.svc.unloading": "Разгрузка машины",
  "ops.svc.cargo_pallet": "Приёмка паллеты",
  "ops.svc.cargo_box": "Приёмка короба",
  "ops.svc.item_receiving": "Потоварная приёмка",
  "ops.svc.storage_pallet": "Хранение паллеты",
  "ops.svc.storage_box": "Хранение короба",
  "ops.svc.quality_check": "Проверка качества",
  "ops.svc.marking": "Маркировка штрихкодом",
  "ops.svc.honest_sign": "Маркировка «Честный знак»",
  "ops.svc.repacking": "Переупаковка",
  "ops.svc.kitting": "Комплектация набора",
  "ops.svc.picking": "Сборка",
  "ops.svc.packing": "Упаковка заказа",
  "ops.svc.fbo_box": "Короб для маркетплейса",
  "ops.svc.palletizing": "Паллетизация",
  "ops.svc.ship_parcel": "Отгрузка посылки",
  "ops.svc.ship_box": "Отгрузка короба",
  "ops.svc.ship_pallet": "Отгрузка паллеты",
  "ops.svc.loading": "Рейс (расход склада)",
  "ops.svc.returns": "Приёмка возврата",
  "ops.svc.inventory": "Инвентаризация",
  "ops.svc.photo": "Фотофиксация",
  "ops.unit.pallet": "паллета",
  "ops.unit.box": "короб",
  "ops.unit.unit": "шт.",
  "ops.unit.order": "заказ",
  "ops.unit.trip": "рейс",
  "ops.unit.vehicle": "машина",
  "ops.unit.cell": "ячейка",
  "ops.unit.pallet_day": "паллето-место в сутки",
  "ops.unit.box_day": "короб в сутки",
  "ops.services.hint": "Включите то, что делает ваш склад. Выключенное не появится в заданиях и в отчёте.",
  "ops.services.price": "Цена за {unit}, ₽",
  "ops.services.noPrice": "без цены",
  "ops.services.col.name": "Услуга",
  "ops.services.col.price": "Цена, ₽",
  "ops.services.col.unit": "За что",
  "ops.task.new": "Новое задание",
  "ops.task.kind": "Операция",
  "ops.task.qty": "Объём",
  "ops.task.partner": "Продавец",
  "ops.task.staff": "Исполнитель",
  "ops.task.note": "Комментарий",
  "ops.task.create": "Создать",
  "ops.task.none": "—",
  "ops.task.start": "В работу",
  "ops.task.done": "Готово",
  "ops.task.cancel": "Отменить",
  "ops.task.reopen": "Вернуть",
  "ops.task.status.open": "Ждёт",
  "ops.task.status.in_progress": "В работе",
  "ops.task.status.done": "Сделано",
  "ops.task.status.cancelled": "Отменено",
  "ops.task.filter.active": "В работе",
  "ops.task.filter.done": "Сделанные",
  "ops.task.empty": "Заданий нет",
  "ops.task.emptyBody": "Заведите задание на маркировку, переупаковку или возврат. Приёмку, сборку, упаковку заказа и отгрузку система считает сама.",
  "ops.task.noKinds": "Все операции, которые выполняются заданием, выключены — включите нужные на вкладке «Услуги».",
  "ops.report.period.7": "7 дней",
  "ops.report.period.30": "30 дней",
  "ops.report.period.all": "Всё время",
  "ops.report.period.custom": "Свой период",
  "ops.report.allPartners": "Все продавцы",
  "ops.report.service": "Услуга",
  "ops.report.qty": "Количество",
  "ops.report.price": "Цена",
  "ops.report.sum": "Сумма",
  "ops.report.total": "Итого",
  "ops.export.title": "Отчёт по услугам",
  "ops.export.period": "Период",
  "ops.export.seller": "Продавец",
  "ops.export.unit": "Ед.",
  "ops.export.date": "Дата",
  "ops.export.staff": "Исполнитель",
  "ops.export.sheetReport": "Отчёт",
  "ops.export.sheetOps": "Операции",
  "ops.export.pdfHint": "Откроется печать — выберите «Сохранить как PDF»",
  "ops.export.made": "Сформирован",
  "ops.report.unpriced": "У части услуг не задана цена — итог без них.",
  "ops.report.toServices": "Задать цены в «Услугах»",
  "ops.edit.title": "Изменить услугу",
  "ops.edit.note": "Описание",
  "ops.edit.price": "Цена, ₽",
  "ops.edit.unitFixed": "Эту услугу Уклад считает сам по сканам, поэтому единица одна. Нужен другой расчёт — добавьте свою услугу.",
  "ops.edit.unitChanged": "Прежняя цена была за «{unit}», укажите новую. Прошлые отчёты и уже созданные задания останутся по прежней.",
  "ops.edit.notePlaceholder": "Что входит в услугу и как она считается",
  "ops.svcNote.storage_pallet": "Сутки с размещения на место до ухода с полки. Паллето-место — ячейка с отметкой «паллетное место» на плане.",
  "ops.svcNote.storage_box": "Сутки с размещения на место до ухода с полки. Всё, что не на паллетном месте, — короба.",
  "ops.report.empty": "За этот период услуг не было",
  "ops.report.storageLoading": "Считаем сутки хранения…",
  "ops.report.storageFailed": "Сутки хранения не загрузились — итог пока без хранения.",
  "ops.services.twoStage": "Приёмка в два этапа",
  "ops.services.twoStageHint": "Сначала места при водителе: сколько паллет и коробов по накладной и сколько приехало. Потом, когда удобно, — вскрыть и пересчитать штуки.",
  "cargo.stage.cargo": "Грузовая",
  "cargo.stage.items": "Товарная",
  "cargo.empty": "Нет открытых поставок — заведите поставку на вкладке «Товарная»",
  "cargo.rejected": "Сервер не принял места: проверьте, что вы вошли по бейджу и поставка не закрыта",
  "cargo.shipment": "Поставка",
  "cargo.declared": "По накладной",
  "cargo.fact": "Приехало",
  "cargo.pallets": "Паллет",
  "cargo.boxes": "Коробов",
  "cargo.boxesLoose": "Коробов без паллеты",
  "cargo.accept": "Принять места",
  "cargo.total": "Принято мест: паллет {p}, коробов без паллеты {b}",
  "cargo.diff": "Расхождение с накладной: {list} — составьте акт при водителе",
  "cargo.match": "Места сходятся с накладной",
  "cargo.waiting": "Ждут вскрытия: паллет {p}, коробов {b}",
  "cargo.labels": "Ярлыки принятых мест — наклейте до того, как места уедут с рампы:",
  "recv.sealed.title": "Ждут вскрытия по этой поставке",
  "recv.sealed.opened": "Вскрыто: {code}"
};

// src/lib/recvUndo.ts
function liveReceipts(events) {
  const gone = new Set(events.filter((e) => e.undoes).map((e) => e.undoes));
  if (gone.size === 0 && !events.some((e) => e.opening)) return events;
  return events.filter((e) => !e.undoes && !e.opening && !gone.has(e.id));
}

// src/lib/emailTyping.ts
var RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
var EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
var KEYS = /* @__PURE__ */ new Map();
for (let i = 0; i < RU.length; i++) {
  KEYS.set(RU[i], EN[i]);
  KEYS.set(RU[i].toUpperCase(), EN[i].toUpperCase());
}

// src/lib/barcode.ts
var BOX_PREFIX = "T-";
var PALLET_PREFIX = "P-";
var TARE_LETTER = {
  T: BOX_PREFIX,
  Т: BOX_PREFIX,
  Е: BOX_PREFIX,
  N: BOX_PREFIX,
  P: PALLET_PREFIX,
  Р: PALLET_PREFIX,
  П: PALLET_PREFIX,
  З: PALLET_PREFIX,
  H: PALLET_PREFIX,
  G: PALLET_PREFIX
};
function tareCode(raw) {
  const m = /^([A-ZА-Я])-0*([1-9]\d*)$/.exec(normalizeCode(raw));
  const prefix = m && TARE_LETTER[m[1]];
  return prefix ? prefix + m[2] : null;
}
var isPalletCode = (raw) => !!tareCode(raw)?.startsWith(PALLET_PREFIX);
function normalizeCode(raw) {
  return raw.trim().toUpperCase().replace(/\s+/g, "").replace(/^УК-/, "UK-").replace(/^УK-/, "UK-").replace(/^YK-/, "UK-");
}

// src/lib/servicePrices.ts
var PRICE_FIX_MS = 10 * 60 * 1e3;
function priceSteps(settings, kind) {
  const log = settings.priceLog?.[kind];
  if (log && log.length > 0) return log;
  const price = settings.prices?.[kind];
  return price == null ? [] : [{ from: 0, price }];
}
function priceAt(settings, kind, at) {
  return valueAt(
    priceSteps(settings, kind).map((st) => ({ from: st.from, v: st.price })),
    at
  );
}
function valueAt(steps, at) {
  let value = null;
  for (const step of steps) {
    if (step.from > at) break;
    value = step.v;
  }
  return value;
}
function loggedUnitAt(settings, kind, at) {
  return valueAt(
    (settings.unitLog?.[kind] ?? []).map((st) => ({ from: st.from, v: st.unit })),
    at
  );
}
function priceMoment(settings, kind, at, createdAt = at) {
  const changed = settings.unitLog?.[kind]?.find((st) => st.from > createdAt);
  return changed ? Math.min(at, changed.from - 1) : at;
}
function enabledSteps(settings, kind) {
  const log = settings.enabledLog?.[kind];
  if (log && log.length > 0) return log;
  return [{ from: 0, on: settings.enabled?.[kind] ?? null }];
}
function enabledAt(settings, kind, at) {
  return valueAt(
    enabledSteps(settings, kind).map((st) => ({ from: st.from, v: st.on })),
    at
  );
}

// src/lib/operations.ts
var SERVICES = [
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
  { kind: "photo", unit: "unit", auto: false, defaultOn: false }
];
var SPEC = new Map(SERVICES.map((s) => [s.kind, s]));
function isCustomKind(kind) {
  return kind.startsWith("custom:");
}
function customSpec(c) {
  return { kind: c.kind, unit: c.unit, auto: false, defaultOn: true };
}
function allServices(settings, { withArchived = false } = {}) {
  const custom = (settings?.custom ?? []).filter((c) => withArchived || c.archivedAt == null);
  return [...SERVICES, ...custom.map(customSpec)].map((s) => withUnitNow(s, settings));
}
function withUnitNow(s, settings) {
  const unit = s.auto ? void 0 : settings?.unitLog?.[s.kind]?.at(-1)?.unit;
  return unit ? { ...s, unit } : s;
}
function unitAt(settings, kind, at) {
  const own = settings.custom?.find((c) => c.kind === kind);
  const spec = SPEC.get(kind);
  const logged = spec?.auto ? null : loggedUnitAt(settings, kind, at);
  return logged ?? own?.unit ?? spec?.unit ?? "unit";
}
function entryRate(settings, e) {
  return {
    unit: unitAt(settings, e.kind, e.createdAt ?? e.at),
    price: priceAt(settings, e.kind, priceMoment(settings, e.kind, e.at, e.createdAt))
  };
}
function serviceSpec(kind, settings) {
  const own = settings?.custom?.find((c) => c.kind === kind);
  const spec = own ? customSpec(own) : SPEC.get(kind);
  return spec && withUnitNow(spec, settings);
}
function customServiceName(settings, kind) {
  return isCustomKind(kind) ? settings?.custom?.find((c) => c.kind === kind)?.name : void 0;
}
function isServiceOnAt(settings, kind, at) {
  return enabledAt(settings, kind, at) ?? serviceSpec(kind, settings)?.defaultOn ?? false;
}
var workedBy = (x) => x.restored ? void 0 : x.staffId;
function operationLog(f) {
  const partnerOf = new Map(f.products.map((p) => [p.id, p.partnerId]));
  const requestById = new Map(f.requests.map((r) => [r.id, r]));
  const out = [];
  const receipts = liveReceipts(f.receivingEvents);
  const firstInto = /* @__PURE__ */ new Map();
  for (const e of receipts) {
    const seen = firstInto.get(e.boxId);
    if (!seen || e.timestamp < seen.timestamp) firstInto.set(e.boxId, e);
  }
  const supplyOfLine = /* @__PURE__ */ new Map();
  for (const sh of f.expectedShipments ?? [])
    for (const l of sh.lines) supplyOfLine.set(l.id, sh.id);
  const visits = /* @__PURE__ */ new Map();
  for (const e of receipts) {
    const supply = e.expectedShipmentLineId ? supplyOfLine.get(e.expectedShipmentLineId) : null;
    const key = `${e.boxId}:${supply ? `s-${supply}` : `d-${localDay(e.timestamp)}`}`;
    const seen = visits.get(key);
    if (!seen || e.timestamp < seen.timestamp) visits.set(key, e);
  }
  const cargoBoxes = /* @__PURE__ */ new Set();
  const boxIds = new Set(f.boxes.map((b) => b.id));
  for (const b of f.boxes) {
    if (!b.shipmentId) continue;
    cargoBoxes.add(b.id);
    const productId = firstInto.get(b.id)?.productId ?? b.lines[0]?.productId;
    out.push({
      id: `box:${b.id}`,
      kind: "cargo_box",
      qty: 1,
      at: b.createdAt,
      partnerId: productId ? partnerOf.get(productId) : void 0,
      source: "auto"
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
      source: "auto"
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
      partnerId: productId ? partnerOf.get(productId) : void 0,
      source: "auto"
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
      source: "auto"
    });
  }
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
      source: "auto"
    });
  }
  out.push(...packedOrders(f.requests, partnerOf));
  for (const s of f.shipments) out.push(...shipmentPlaces(s, f, partnerOf, requestById));
  for (const t of f.tasks) {
    if (t.status !== "done" || t.doneAt == null) continue;
    if (SPEC.get(t.kind)?.auto) continue;
    out.push({
      id: `task:${t.id}`,
      kind: t.kind,
      qty: t.qty,
      at: t.doneAt,
      createdAt: t.createdAt,
      staffId: workedBy(t),
      partnerId: t.partnerId,
      source: "task"
    });
  }
  return out.sort((a, b) => b.at - a.at);
}
var MSK_OFFSET_MS = 3 * 60 * 60 * 1e3;
function localDay(ms) {
  return new Date(ms + MSK_OFFSET_MS).toISOString().slice(0, 10);
}
function serviceReport(log, settings, filter) {
  const qty = /* @__PURE__ */ new Map();
  for (const e of log) {
    if (!(e.at >= filter.from && e.at <= filter.to)) continue;
    if (filter.partnerId && e.partnerId !== filter.partnerId) continue;
    if (!isServiceOnAt(settings, e.kind, e.at)) continue;
    const rate = entryRate(settings, e);
    const byRate = qty.get(e.kind) ?? /* @__PURE__ */ new Map();
    const key = `${rate.unit}@${rate.price ?? "-"}`;
    const cur = byRate.get(key) ?? { ...rate, n: 0, first: e.at, days: /* @__PURE__ */ new Map() };
    const day = localDay(e.at);
    cur.days.set(day, (cur.days.get(day) ?? 0) + e.qty);
    byRate.set(key, { ...cur, n: cur.n + e.qty, first: Math.min(cur.first, e.at) });
    qty.set(e.kind, byRate);
  }
  const rows = [];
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
        days: [...days].map(([day, q]) => ({ day, qty: q })).sort((a, b) => a.day < b.day ? -1 : 1)
      });
    }
  }
  return { rows, total: Math.round(total * 100) / 100, unpriced };
}
function packedOrders(requests, partnerOf) {
  const orders = /* @__PURE__ */ new Map();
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
      source: "auto"
    });
  }
  return [...orders.values()];
}
function orderKey(r) {
  return r.source && r.source !== "manual" && r.externalId ? `${r.source}:${r.externalId.trim().toLowerCase()}` : null;
}
function shipmentPlaces(s, f, partnerOf, requestById) {
  const base = { at: s.shippedAt, staffId: workedBy(s), source: "auto" };
  const out = [{ ...base, id: `trip:${s.id}`, kind: "loading", qty: 1 }];
  const reqs = s.requestIds.flatMap((id) => requestById.get(id) ?? []);
  const sellers = new Set(reqs.map((r) => partnerOf.get(r.productId)));
  const onlySeller = sellers.size === 1 ? [...sellers][0] : void 0;
  const sellerOfLines = (lines) => lines.map((l) => partnerOf.get(l.productId)).find(Boolean) ?? onlySeller;
  const parcels = /* @__PURE__ */ new Map();
  for (const r of reqs) {
    const key = orderKey(r);
    if (key && !parcels.has(key)) parcels.set(key, partnerOf.get(r.productId));
  }
  for (const [key, partnerId] of parcels)
    out.push({ ...base, id: `parcel:${s.id}:${key}`, kind: "ship_parcel", qty: 1, partnerId });
  const outbound = new Map(
    (f.outboundBoxes ?? []).filter((b) => b.shipmentId === s.id).map((b) => [normalizeCode(b.code), b])
  );
  const boxByCode = new Map(f.boxes.map((b) => [normalizeCode(b.barcode), b]));
  const palletByCode = new Map(f.pallets.map((p) => [normalizeCode(p.barcode), p]));
  const boxById = new Map(f.boxes.map((b) => [b.id, b]));
  const codes = /* @__PURE__ */ new Set([...(s.units ?? []).map(normalizeCode), ...outbound.keys()]);
  for (const code of codes) {
    const id = `place:${s.id}:${code}`;
    const pallet = palletByCode.get(code);
    if (pallet || isPalletCode(code)) {
      const lines = (pallet?.boxIds ?? []).flatMap((b) => boxById.get(b)?.lines ?? []);
      out.push({ ...base, id, kind: "ship_pallet", qty: 1, partnerId: sellerOfLines(lines) });
      continue;
    }
    const ob = outbound.get(code);
    if (ob) {
      if (ob.place) {
        const inside = (f.outboundBoxes ?? []).some(
          (b) => !b.place && b.shipmentId === s.id && b.sortCode && normalizeCode(b.sortCode) === normalizeCode(ob.sortCode ?? "")
        );
        if (inside) continue;
        const kind = ob.place === "pallet" ? "ship_pallet" : "ship_box";
        out.push({ ...base, id, kind, qty: 1, partnerId: onlySeller });
        continue;
      }
      const onlyParcels = ob.requestIds.length > 0 && ob.requestIds.every((r) => {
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

// src/lib/sellerInvoices.ts
var VAT_RATES = [5, 7, 22];
var MSK_MS = 3 * 36e5;
var mskMonth = (ms) => new Date(ms + MSK_MS).toISOString().slice(0, 7);
function monthRange(period) {
  const [y, m] = period.split("-").map(Number);
  return { from: Date.UTC(y, m - 1, 1) - MSK_MS, to: Date.UTC(y, m, 1) - MSK_MS - 1 };
}
var isClosed = (period, now) => period < mskMonth(now);
function priceLines(lines, vatRate) {
  if (lines.some((l) => l.price === null)) return "unpriced";
  const priced = lines.map((l) => {
    const priceKopecks = Math.round((l.price ?? 0) * 100);
    return {
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      priceKopecks,
      amountKopecks: Math.round(l.qty * priceKopecks),
      days: l.days
    };
  });
  const total = priced.reduce((s, l) => s + l.amountKopecks, 0);
  if (total <= 0) return "empty";
  const vat = vatRate ? Math.round(total * vatRate / (100 + vatRate)) : 0;
  return { lines: priced, totalKopecks: total, vatKopecks: vat };
}
var str = (v) => typeof v === "string" ? v.trim().slice(0, 300) : "";
function executorOf(a) {
  const name = str(a.org) || str(a.name);
  const [inn, bik, bankName, account] = [a.inn, a.bik, a.bankName, a.bankAccount].map(str);
  if (!name || !inn || !bik || !bankName || !account) return null;
  return {
    name,
    inn,
    kpp: str(a.kpp) || void 0,
    ogrn: str(a.ogrn) || void 0,
    legalAddress: str(a.legalAddress) || void 0,
    bank: {
      bik,
      name: bankName,
      correspondentAccount: str(a.correspondentAccount) || void 0,
      account
    }
  };
}
function customerOf(p) {
  const name = str(p.legalName) || str(p.name);
  if (!name || !str(p.inn)) return null;
  return {
    name,
    inn: str(p.inn),
    kpp: str(p.kpp) || void 0,
    ogrn: str(p.ogrn) || void 0,
    legalAddress: str(p.legalAddress) || void 0
  };
}
function termsOf(a) {
  const rate = VAT_RATES.includes(a.vatRate ?? -1);
  const name = str(a.signerName);
  return {
    vatRate: rate ? a.vatRate : null,
    signer: name ? { name, title: str(a.signerTitle) || void 0 } : null
  };
}
function buildInvoiceDoc(input) {
  const executor = executorOf(input.account);
  if (!executor) return "requisites";
  const customer = customerOf(input.partner);
  if (!customer) return "customer_requisites";
  const terms = termsOf(input.account);
  const priced = priceLines(input.lines, terms.vatRate);
  if (typeof priced === "string") return priced;
  return {
    v: 1,
    number: input.number,
    period: input.period,
    warehouse: { name: str(input.warehouseName) },
    executor,
    customer,
    ...terms,
    ...priced
  };
}

// src/lib/storage.ts
var DAY_MS = 864e5;
var MSK_MS2 = 3 * 36e5;
function storageDay(ms) {
  return new Date(ms + MSK_MS2).toISOString().slice(0, 10);
}
function noonOf(day) {
  return Date.parse(`${day}T12:00:00+03:00`);
}
var nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
function storageEntries(rows, from, to, today) {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
  const start = [storageDay(from), sorted[0].day].sort()[1];
  const end = [storageDay(to), today].sort()[0];
  const out = [];
  const now = /* @__PURE__ */ new Map();
  let i = 0;
  for (let day = start; day <= end; day = nextDay(day)) {
    while (i < sorted.length && sorted[i].day <= day) {
      now.set(sorted[i].partner, sorted[i]);
      i++;
    }
    for (const r of now.values()) {
      const base = { at: noonOf(day), partnerId: r.partner || void 0, source: "auto" };
      if (r.pallets > 0) {
        out.push({
          ...base,
          id: `stor:p:${day}:${r.partner}`,
          kind: "storage_pallet",
          qty: r.pallets
        });
      }
      if (r.boxes > 0) {
        out.push({ ...base, id: `stor:b:${day}:${r.partner}`, kind: "storage_box", qty: r.boxes });
      }
    }
  }
  return out;
}

// src/lib/billing.ts
var BILLING_LISTS = [
  "tasks",
  "receivingEvents",
  "requests",
  "shipments",
  "outboundBoxes",
  "expectedShipments"
];
function factsOf(view, archive) {
  const old = Object.values(groupArchive(archive))[0] ?? {};
  const lists = Object.fromEntries(
    BILLING_LISTS.map((key) => [key, mergeArchive(key, keepList(key, view[key]), old[key])])
  );
  return {
    ...lists,
    boxes: keepValid(view.boxes, isBox, "billing.boxes").items,
    pallets: keepValid(view.pallets, isPallet, "billing.pallets").items,
    products: keepValid(view.products, isProduct, "billing.products").items
  };
}
function serviceTitle(settings, kind) {
  const title = kind.startsWith("custom:") ? customServiceName(settings, kind) : settings.names?.[kind] ?? ru[`ops.svc.${kind}`];
  return (title ?? ru["ops.svc.removed"]).slice(0, 200);
}
function sellerBills(input) {
  const { view, period, now } = input;
  const settings = view.serviceSettings ?? { enabled: {}, prices: {} };
  const range = monthRange(period);
  const log = [
    ...operationLog(factsOf(view, input.archive)),
    ...storageEntries(input.storage, range.from, range.to, storageDay(now))
  ];
  return (view.warehouse?.partners ?? []).flatMap(({ id }) => {
    const lines = serviceReport(log, settings, { ...range, partnerId: id }).rows.map((r) => ({
      name: serviceTitle(settings, r.kind),
      unit: r.unit,
      qty: r.qty,
      price: r.price,
      days: r.days
    }));
    return lines.length > 0 ? [{ partnerId: id, lines }] : [];
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BILLING_LISTS,
  buildInvoiceDoc,
  isClosed,
  sellerBills
});
