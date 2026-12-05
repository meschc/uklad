import { create } from "zustand";
import { safeImageUrl } from "../image";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { isEmbed } from "../appViews";
import { uid } from "../utils";
import { hasLocal } from "../safeStorage";
import { buildCatalog } from "../catalog";
import { autoPlace } from "../autoPlace";
import { setAddressingConfig } from "../address";
import { PRODUCT_CATEGORIES } from "../types";
import type { CellAddress, Floor, Product, UserRole, Warehouse } from "../types";
import type { EditorState } from "./state";
import { fieldValueKey } from "./helpers";
import { SEED_FIELD_VALUES, seedOwnProducts, seedStaff } from "./seed";
import { seedHistory } from "./seedHistory";
import { seedMonth, seedSpareTare } from "./seedMonth";
import { seedWork } from "./seedWork";
import { createAccountSlice } from "./account.slice";
import { createIntegrationsSlice } from "./integrations.slice";
import { createLabelsSlice } from "./labels.slice";
import { createFloorsSlice } from "./floors.slice";
import { createCatalogSlice } from "./catalog.slice";
import { createPlacementSlice } from "./placement.slice";
import { createModulesSlice } from "./modules.slice";
import { createShelvesSlice } from "./shelves.slice";
import { createRowsSlice } from "./rows.slice";
import { createPrintSlice, createViewSlice } from "./view.slice";
import { createOnboardingSlice } from "./onboarding.slice";
import { createHistorySlice, installHistory } from "./history.slice";
import { createFulfillmentSlice } from "./fulfillment.slice";
import { createRequestsSlice } from "./requests.slice";
import { createSessionSlice, makeSession } from "./session.slice";
import { createChatSlice } from "./chat.slice";
import { createOperationsSlice } from "./operations.slice";
import { createDisputesSlice } from "./disputes.slice";
import { createDocsSlice } from "./docs.slice";
import { createStaffSlice } from "./staff.slice";
import { createSubscriptionSlice } from "./subscription.slice";
import { createWorkstationSlice } from "./workstation.slice";
import { sanitizeDomains } from "../data/sanitize";
import { PERSIST_KEY, persistStorage } from "./persistStorage";
import { refreshStaleDemo } from "./seedVersion";
import { guardReadOnly } from "./readOnlyGuard";

/**
 * Сборка стора из срезов (slices pattern). Каждый срез — отдельный файл рядом;
 * здесь только склейка, persist и разовая инициализация демо-данных.
 */

export { fieldValueKey, resolveFloor, FLOOR_MAX } from "./helpers";
export { selectCan, selectIsOwner, selectMayWrite, selectRole } from "./session.slice";
export { boundDevice } from "./workstation.slice";
export { countUnread, visibleChatPartners } from "./chat.slice";
export type { EditorState } from "./state";

/** Ключ автосохранения в localStorage (ТЗ: изменения сохраняются сами). */
export { PERSIST_KEY };

/** Версия персиста: её же пишет резервная копия (`lib/backup.ts`). */
export const PERSIST_VERSION = 8;

// Сохраняем только доменные данные. Транзиентное (инструмент, выделение,
// буфер, зум/пан, диалоги, поиск, экран) — не персистим. Тот же набор уходит
// в резервную копию: архив — это ровно то, что пережило бы перезагрузку.
export function persistedState(s: EditorState) {
  return {
    warehouse: s.warehouse,
    otherWarehouses: s.otherWarehouses,
    // Работа неактивных складов: без неё архив и перезагрузка теряли бы
    // поставки и заявки остальных складов.
    warehouseData: s.warehouseData,
    activeFloorId: s.activeFloorId,
    products: s.products,
    placements: s.placements,
    categories: s.categories,
    categoryFields: s.categoryFields,
    fieldValues: s.fieldValues,
    templates: s.templates,
    layoutTemplates: s.layoutTemplates,
    account: s.account,
    profile: s.profile,
    seenHints: s.seenHints,
    addressing: s.addressing,
    // Фулфилмент-контур. Новое доменное поле нужно добавлять сюда явно —
    // иначе оно просто не переживёт перезагрузку страницы.
    expectedShipments: s.expectedShipments,
    receivingEvents: s.receivingEvents,
    boxes: s.boxes,
    pallets: s.pallets,
    boxSeq: s.boxSeq,
    palletSeq: s.palletSeq,
    // Незакрытая приёмка. Сохранённый ход сверяется с данными при возврате
    // в мастер (`resumeReceiving`), поэтому устаревшие id здесь не страшны.
    receiving: s.receiving,
    requests: s.requests,
    shipments: s.shipments,
    session: s.session,
    // Переписка сохраняется, открытый на экране тред — нет: какой чат был
    // раскрыт вчера, к делу не относится, а вот сами сообщения потерять
    // нельзя (п.3).
    chats: s.chats,
    integrations: s.integrations,
    labelTemplates: s.labelTemplates,
    // Журнал сотрудников и вход по бейджу: вход живёт 12 часов и обязан
    // пережить перезагрузку экрана посреди смены.
    staffEvents: s.staffEvents,
    // Удержания и премии — деньги сотрудника, терять их нельзя.
    payAdjustments: s.payAdjustments,
    stationSession: s.stationSession,
    stationLock: s.stationLock,
    packSession: s.packSession,
    breakPolicy: s.breakPolicy,
    devices: s.devices,
    docRecords: s.docRecords,
    thisDeviceId: s.thisDeviceId,
    tasks: s.tasks,
    // Спорное ждёт решения старшего и обязано пережить перезагрузку.
    disputes: s.disputes,
    // Состав коробов отгрузки: без него погрузка после перезагрузки не
    // сверит, что все короба назначения в машине.
    outboundBoxes: s.outboundBoxes,
    serviceSettings: s.serviceSettings,
    // Тариф и настройки резервных копий: срок напоминания и дата последней
    // копии должны пережить перезагрузку, иначе напоминание врёт.
    subscription: s.subscription,
  };
}

/** Форма персиста (см. partialize ниже) — минимум, нужный миграции. */
type PersistedState = {
  warehouse?: Warehouse;
  otherWarehouses?: Warehouse[];
  [k: string]: unknown;
};

/**
 * Было ли сохранённое состояние на момент загрузки. Если да — демо-раздачу
 * размещений НЕ применяем (иначе она перезатёрла бы реальные данные польз.).
 */
/**
 * Превью кабинета на витрине (`?embed=1`) живёт в памяти, а не в хранилище
 * сайта: оно всегда показывает свежий демо-склад, не трогает сохранение
 * настоящего кабинета на этом же адресе и не показывает его данные, если
 * человек когда-то входил в кабинет из этого браузера.
 */
const EMBED = typeof window !== "undefined" && isEmbed(window.location.search);
const memory = new Map<string, string>();
const memoryStorage: StateStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
  removeItem: (k) => void memory.delete(k),
};

// Демо старой версии посева стирается до чтения сохранения (`seedVersion.ts`):
// стор тогда собирается как при первом запуске и посев применяется целиком.
if (!EMBED) refreshStaleDemo(hasLocal(PERSIST_KEY));
const HAD_PERSISTED = !EMBED && hasLocal(PERSIST_KEY);

export const useEditor = create<EditorState>()(
  persist(
    (set, get, api) => {
      // Ключи данных компании — то, что сохраняется; считаются один раз.
      let company: ReadonlySet<string> | null = null;
      const companyKeys = () => (company ??= new Set(Object.keys(persistedState(get()))));
      const a = [guardReadOnly(set, get, companyKeys), get, api] as const;
      return {
        ...createAccountSlice(...a),
        ...createIntegrationsSlice(...a),
        ...createLabelsSlice(...a),
        ...createFloorsSlice(...a),
        ...createCatalogSlice(...a),
        ...createPlacementSlice(...a),
        ...createModulesSlice(...a),
        ...createShelvesSlice(...a),
        ...createRowsSlice(...a),
        ...createViewSlice(...a),
        ...createPrintSlice(...a),
        ...createOnboardingSlice(...a),
        ...createHistorySlice(...a),
        ...createFulfillmentSlice(...a),
        ...createRequestsSlice(...a),
        ...createSessionSlice(...a),
        ...createChatSlice(...a),
        ...createStaffSlice(...a),
        ...createSubscriptionSlice(...a),
        ...createWorkstationSlice(...a),
        ...createOperationsSlice(...a),
        ...createDisputesSlice(...a),
        ...createDocsSlice(...a),
      };
    },
    {
      name: PERSIST_KEY,
      version: PERSIST_VERSION,
      // Сохранение сжато и пишется не чаще раза в секунду (`persistStorage.ts`).
      storage: createJSONStorage(() => (EMBED ? memoryStorage : persistStorage)),
      // v1 → v2: модель «проход как объект» заменена на «пол как проход».
      // Проходы больше нельзя ни создать, ни увидеть, но их прямоугольники
      // остаются в старых сохранениях — ловят наложение в overlap.ts и висят
      // в списке «Объекты». Вырезаем type === "aisle" из всех складов/этажей.
      // v2 → v3: демо-номенклатура расширена (варианты размеров/объёмов), а
      // раскладка стала осмысленной. Миграция только ДОБАВЛЯЕТ: дописывает
      // отсутствующие позиции каталога по артикулу и раскладывает товары без
      // места. Существующие товары и их размещения не трогаются.
      migrate: (persisted, version) => {
        let state = persisted as PersistedState;

        if (version < 2) {
          const stripFloor = (f: Floor): Floor => ({
            ...f,
            modules: f.modules.filter((m) => m.type !== "aisle"),
          });
          const stripWarehouse = (w: Warehouse): Warehouse => ({
            ...w,
            floors: w.floors.map(stripFloor),
          });
          state = {
            ...state,
            warehouse: state.warehouse ? stripWarehouse(state.warehouse) : state.warehouse,
            otherWarehouses: (state.otherWarehouses ?? []).map(stripWarehouse),
          };
        }

        if (version < 3) {
          const products = [...((state.products as Product[]) ?? [])];
          const known = new Set(products.map((p) => p.sku.toLowerCase()));
          for (const p of buildCatalog(() => uid("prod"))) {
            if (!known.has(p.sku.toLowerCase())) products.push(p);
          }
          const placements = {
            ...((state.placements as Record<string, CellAddress>) ?? {}),
          };
          if (state.warehouse) {
            Object.assign(placements, autoPlace(state.warehouse, products, placements));
          }
          state = { ...state, products, placements };
        }

        // v3 → v4: появился фулфилмент-контур. Складам из старых сохранений
        // дописываем пустой список персонала, чтобы экран «Склад и персонал»
        // открывался в рабочем виде, а не как незаполненная заглушка.
        if (version < 4) {
          const withStaff = (w: Warehouse): Warehouse =>
            w.staff ? w : { ...w, staff: seedStaff() };
          state = {
            ...state,
            warehouse: state.warehouse ? withStaff(state.warehouse) : state.warehouse,
            otherWarehouses: (state.otherWarehouses ?? []).map(withStaff),
          };
        }

        // v4 → v5: категории стали редактируемыми и переехали в стор; складам
        // из старых сохранений дописываем стартовый список.
        if (version < 5) {
          state = {
            ...state,
            categories: (state.categories as string[]) ?? [...PRODUCT_CATEGORIES],
          };
        }

        // v5 → v6: роль переехала из отдельного поля `currentRole` в сессию
        // (п.0.5). Форма данных теперь та же, что будет у настоящего логина;
        // сам вход с паролем по-прежнему не появился.
        if (version < 6) {
          const role = (state.currentRole as UserRole) ?? "warehouse";
          const warehouseId = (state.warehouse as Warehouse | undefined)?.id ?? "";
          const { currentRole: _dropped, ...rest } = state;
          state = { ...rest, session: makeSession(role, warehouseId) };
        }

        // v6 → v7: наборы убраны из продукта. Выкидываем и сам список, и
        // ссылку `kitId` в заявках — иначе на экране сборки осталась бы
        // подзадача, ведущая в никуда.
        if (version < 7) {
          const { kits: _kits, ...rest } = state;
          const requests = Array.isArray(rest.requests) ? rest.requests : [];
          state = {
            ...rest,
            requests: requests.map((r) => {
              const { kitId: _kitId, ...req } = r as Record<string, unknown>;
              return req;
            }),
          };
        }

        // v7 → v8: наклейка научилась ориентации, типу кода и логотипу, а доля
        // под код перестала быть «долей под QR». Старые шаблоны — вертикальные
        // с QR: ровно то, чем они и были.
        if (version < 8) {
          const list = Array.isArray(state.labelTemplates)
            ? (state.labelTemplates as Record<string, unknown>[])
            : [];
          state = {
            ...state,
            labelTemplates: list.map((tpl) => {
              const { qrScale, ...rest } = tpl;
              return {
                ...rest,
                layout: rest.layout ?? "vertical",
                codeType: rest.codeType ?? "qr",
                codeScale:
                  typeof rest.codeScale === "number"
                    ? rest.codeScale
                    : typeof qrScale === "number"
                      ? qrScale
                      : 0.6,
              };
            }),
          };
        }

        return state;
      },
      /**
       * Шов между хранилищем и приложением (п.0.4): всё, что пришло из
       * localStorage, проходит проверку формы. Испорченный домен теряет свои
       * битые записи, а не роняет приложение целиком — завтра здесь же
       * встретится первый неожиданный ответ настоящего backend.
       */
      merge: (persisted, current) => {
        const merged = {
          ...current,
          ...sanitizeDomains(persisted as Record<string, unknown>),
        };
        // Картинки профиля — только свой data-URL (см. `safeImageUrl`).
        const account = merged.account;
        return {
          ...merged,
          account: {
            ...account,
            avatar: safeImageUrl(account.avatar),
            orgLogo: safeImageUrl(account.orgLogo),
          },
        };
      },
      partialize: persistedState,
    },
  ),
);

// Пишем историю подпиской — см. installHistory.
installHistory(useEditor);

// Доступ к стору из консоли в дев-режиме: сценарии редактора (вставка в
// выбранное место, нумерация рядов, адресация) проверяются на реальном плане
// вызовом действий, а не долгой ручной пантомимой мышью. В сборку не попадает.
//
// Проверка на `window` не лишняя: в дев-режиме модуль грузится и там, где окна
// нет — в тестах на окружении node, — и без неё падал бы весь файл целиком
// из-за строки, которая нужна только человеку с открытой консолью.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __uklad: typeof useEditor }).__uklad = useEditor;
}

// Схема адресации могла восстановиться из хранилища — прокидываем её в address.ts,
// иначе адреса форматировались бы по значениям по умолчанию.
setAddressingConfig(useEditor.getState().addressing);

// Сессия создаётся до того, как склад собран, — привязываем её к активному
// складу на старте (и после миграции старых сохранений).
useEditor.setState((s) =>
  s.session.user.warehouseId === s.warehouse.id
    ? {}
    : {
        session: {
          ...s.session,
          user: { ...s.session.user, warehouseId: s.warehouse.id },
        },
      },
);

// Демо-раздача применяется только при первом запуске. Если состояние уже
// восстановлено из localStorage — оставляем данные пользователя как есть.
if (!HAD_PERSISTED)
  useEditor.setState((s) => {
    const floor = s.warehouse.floors[0];
    // Раскладываем каталог по складским правилам (категория → своя зона,
    // тяжёлое вниз, товар в самую тесную подходящую ячейку), а не по таблице
    // фиксированных адресов: она разъезжалась при любой правке плана.
    const placements = autoPlace(s.warehouse, s.products, {});

    const fieldValues: Record<string, string> = {};
    for (const fv of SEED_FIELD_VALUES) {
      const prod = s.products.find((p) => p.sku === fv.sku);
      const field = s.categoryFields.find(
        (f) => f.category === prod?.category && f.name === fv.field,
      );
      if (prod && field) fieldValues[fieldValueKey(prod.id, field.id)] = fv.value;
    }

    // Остальные демо-склады получают свои позиции и раскладывают их у себя:
    // без этого они показывали общий каталог при пустых полках («0%»).
    const catalog = s.products.filter((p) => !p.warehouseId);
    const own: Product[] = [];
    s.otherWarehouses.forEach((w, i) => {
      const prefix = ["КЛ", "ШР"][i] ?? `СК${i + 1}`;
      const items = seedOwnProducts(w, catalog, prefix, i === 0 ? 40 : 120, () => uid("prod"));
      Object.assign(placements, autoPlace(w, items, placements));
      own.push(...items);
    });

    return {
      activeFloorId: floor.id,
      products: [...s.products, ...own],
      placements,
      fieldValues,
    };
  });

// История работы склада — тоже только при первом запуске: поставки, приёмки,
// тара, заявки и рейсы за последние два месяца (п.8). Без неё аналитика,
// задания и документы открываются пустыми, и оценить их невозможно.
if (!HAD_PERSISTED) {
  // Демо-номенклатура раздаётся партнёрам склада по кругу — так, как это
  // сделал бы склад в таблице. Без владельца продавец не видит товар вовсе.
  const partners = useEditor.getState().warehouse.partners ?? [];
  if (partners.length) {
    useEditor.setState((st) => ({
      products: st.products.map((p, i) =>
        p.partnerId ? p : { ...p, partnerId: partners[i % partners.length].id },
      ),
    }));
  }
  const s = useEditor.getState();
  // История — только активного склада: свои позиции остальных демо-складов
  // (с `warehouseId`) в его поставки и заявки попасть не должны.
  const catalog = s.products.filter((p) => !p.warehouseId);
  useEditor.setState(seedHistory(s.warehouse, catalog, s.placements));
  // Рабочий месяц поверх: склад занят на ~66%, рейсы каждый будний день —
  // демо выглядит складом в работе, а не только что открытым.
  const h = useEditor.getState();
  const month = seedMonth(h.warehouse, catalog, h, Date.now());
  const spare = seedSpareTare(month.boxSeq, Date.now());
  useEditor.setState({
    expectedShipments: [...month.expectedShipments, ...h.expectedShipments],
    receivingEvents: [...month.receivingEvents, ...h.receivingEvents],
    boxes: [...h.boxes, ...month.boxes, ...spare.boxes],
    boxSeq: spare.boxSeq,
    requests: [...month.requests, ...h.requests],
    shipments: [...month.shipments, ...h.shipments],
  });
  // Люди склада: смены и пики, задания на услуги, прайс и столы — иначе
  // «Операции и услуги», «Устройства» и журнал смены открываются нулями.
  useEditor.setState(
    seedWork(
      s.warehouse.staff ?? [],
      s.warehouse.partners ?? [],
      s.products.filter((p) => !p.warehouseId),
    ),
  );
  // История правок не должна начинаться со снимка «до посева»: демо-данные —
  // это стартовое состояние, а не правка пользователя.
  useEditor.setState({ past: [], future: [] });
}
