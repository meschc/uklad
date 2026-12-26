import {
  isBox,
  isExpectedShipment,
  isPallet,
  isProduct,
  fixProduct,
  isReceivingEvent,
  isRequest,
  isDevice,
  isDocRecord,
  isStaffEvent,
  isPayAdjustment,
  isDispute,
  isOutboundBox,
  isTask,
  keepValid,
  type Guard,
} from "./guards";

/**
 * Разбор восстановленного состояния (п.0.4): каждый доменный список проходит
 * проверку формы ПЕРЕД тем, как попасть в стор.
 *
 * Раньше единственной защитой было «повезло, что localStorage не испортился».
 * Теперь битая запись одного домена стоит ровно себя: её выкидывают, остальное
 * приложение работает. Домены, которых в проверке нет, проходят как есть —
 * список сознательно короткий, только то, что реально ломает экраны.
 */

/**
 * Домены, которые проверяем: ключ состояния → проверка формы записи.
 * `fix` — до проверки: дописывает поля, без которых живая запись роняет экран.
 */
const CHECKED: { key: string; guard: Guard<unknown>; fix?: (v: unknown) => unknown }[] = [
  { key: "products", guard: isProduct as Guard<unknown>, fix: fixProduct },
  { key: "boxes", guard: isBox as Guard<unknown> },
  { key: "pallets", guard: isPallet as Guard<unknown> },
  { key: "expectedShipments", guard: isExpectedShipment as Guard<unknown> },
  { key: "receivingEvents", guard: isReceivingEvent as Guard<unknown> },
  { key: "requests", guard: isRequest as Guard<unknown> },
  { key: "staffEvents", guard: isStaffEvent as Guard<unknown> },
  { key: "payAdjustments", guard: isPayAdjustment as Guard<unknown> },
  { key: "devices", guard: isDevice as Guard<unknown> },
  { key: "docRecords", guard: isDocRecord as Guard<unknown> },
  { key: "tasks", guard: isTask as Guard<unknown> },
  { key: "disputes", guard: isDispute as Guard<unknown> },
  { key: "outboundBoxes", guard: isOutboundBox as Guard<unknown> },
];

function checkLists(obj: Record<string, unknown>, prefix: string) {
  for (const { key, guard, fix } of CHECKED) {
    if (!(key in obj)) continue;
    const list = fix && Array.isArray(obj[key]) ? (obj[key] as unknown[]).map(fix) : obj[key];
    obj[key] = keepValid(list, guard, prefix + key).items;
  }
}

function checkServiceSettings(obj: Record<string, unknown>, prefix: string) {
  if (!("serviceSettings" in obj)) return;
  const v = obj.serviceSettings as { enabled?: unknown; prices?: unknown } | null;
  const isObj = (x: unknown) => typeof x === "object" && x !== null && !Array.isArray(x);
  if (!isObj(v) || !isObj(v?.enabled) || !isObj(v?.prices)) {
    console.warn(`[sanitize] ${prefix}serviceSettings: неверная форма, сброшено`);
    delete obj.serviceSettings;
    return;
  }
  // История цен — словарь списков; битая не роняет отчёт, а пропадает
  // (настоящую хранит сервер и прошлое переписать не даст).
  // То же у истории включения и единиц.
  for (const key of ["priceLog", "enabledLog", "unitLog"] as const) {
    const log = (obj.serviceSettings as Record<string, unknown>)[key];
    if (log !== undefined && (!isObj(log) || !Object.values(log as object).every(Array.isArray))) {
      console.warn(`[sanitize] ${prefix}serviceSettings.${key}: неверная форма, сброшено`);
      obj.serviceSettings = { ...(obj.serviceSettings as object), [key]: undefined };
    }
  }
}

/**
 * Склад без этажей (`floors` нет или пустой список) ронял «Товары», «Журнал»
 * и «Подтверждения»: экраны берут `floors.find` и `floors[0].id`. Через
 * интерфейс такой склад не завести, но сервер принимает его от скрипта или
 * правленого архива. Такому складу дописываем пустой «Этаж 1» с id от id
 * склада — он один и тот же при каждой загрузке, ссылки на него не плывут.
 * Этаж без списка модулей получает пустой список.
 */
function withFloors(w: unknown): unknown {
  if (typeof w !== "object" || w === null) return w;
  const wh = w as { id?: unknown; floors?: unknown };
  const list = Array.isArray(wh.floors)
    ? wh.floors.filter((f) => typeof f === "object" && f !== null && "id" in f)
    : [];
  const floors = list.length
    ? list.map((f) => (Array.isArray(f.modules) ? f : { ...f, modules: [] }))
    : [{ id: `${String(wh.id ?? "wh")}-floor-1`, name: "Этаж 1", modules: [] }];
  if (
    Array.isArray(wh.floors) &&
    floors.length === wh.floors.length &&
    floors.every((f, i) => f === (wh.floors as unknown[])[i])
  )
    return w;
  console.warn(`[sanitize] склад ${String(wh.id)}: этажи дописаны`);
  return { ...wh, floors };
}

function checkWarehouses(out: Record<string, unknown>) {
  if ("warehouse" in out) out.warehouse = withFloors(out.warehouse);
  if (Array.isArray(out.otherWarehouses)) out.otherWarehouses = out.otherWarehouses.map(withFloors);
  // Активный этаж должен быть одним из этажей склада, иначе экраны плана пусты.
  const floors = (out.warehouse as { floors?: { id: string }[] } | undefined)?.floors;
  if (floors?.length && !floors.some((f) => f.id === out.activeFloorId))
    out.activeFloorId = floors[0].id;
}

export function sanitizeDomains(
  persisted: Record<string, unknown> | undefined | null,
): Record<string, unknown> {
  if (!persisted) return {};
  const out: Record<string, unknown> = { ...persisted };
  checkLists(out, "");
  checkWarehouses(out);
  // Работа неактивных складов (`warehouseData`) проходит те же проверки:
  // иначе битая запись спящего склада уронила бы экран при его открытии.
  const wd = out.warehouseData;
  if (wd !== undefined) {
    if (typeof wd !== "object" || wd === null || Array.isArray(wd)) {
      console.warn("[sanitize] warehouseData: неверная форма, сброшено");
      delete out.warehouseData;
    } else {
      const clean: Record<string, Record<string, unknown>> = {};
      for (const [id, bundle] of Object.entries(wd as Record<string, unknown>)) {
        if (typeof bundle !== "object" || bundle === null) continue;
        const b = { ...(bundle as Record<string, unknown>) };
        checkLists(b, `warehouseData.${id}.`);
        checkServiceSettings(b, `warehouseData.${id}.`);
        clean[id] = b;
      }
      out.warehouseData = clean;
    }
  }
  // Настройка услуг — не список, а один объект: битая форма заменяется
  // пустой настройкой (значения по умолчанию), а не роняет экран операций.
  checkServiceSettings(out, "");
  return out;
}
