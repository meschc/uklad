import type { Warehouse } from "../types";
import type { AccountSlice, EditorState, SliceCreator } from "./state";
import { swapWarehouseData, warehouseStock } from "./warehouseData";
import { blankWarehouse, seedAccount, seedWarehouse } from "./seed";

/**
 * Верхний уровень: аккаунт, профиль, список складов и навигация между экранами
 * кабинета (ТЗ, разд. 3.1–3.4).
 */
export const createAccountSlice: SliceCreator<AccountSlice> = (set, get) => ({
  warehouse: seedWarehouse(),
  // Три склада разного качества (п.8): активный — средний, класс B+, на нём
  // считается вся демо-история; рядом убитый класса C и образцовый A+.
  // В демо один склад — «Складская 5», зато наполненный (Кирилл 24.11).
  otherWarehouses: [],
  warehouseData: {},
  appView: "dashboard",
  account: seedAccount(),
  profile: {
    name: "Кирилл",
    email: "kirill@uklad.ru",
    // Первый запуск открывается в теме устройства, дальше решает переключатель
    // в профиле — выбор человека persist держит и системой больше не
    // перебивает (почему именно так — в `lib/theme.ts`).
    theme: "system",
    language: "ru",
    showShelves: true,
  },

  allWarehouses: () => {
    const { warehouse, otherWarehouses } = get();
    return warehouse.placeholder ? otherWarehouses : [warehouse, ...otherWarehouses];
  },

  goToDashboard: () => set({ appView: "dashboard" }),
  goToProfile: () => set({ appView: "profile" }),
  goToEditor: () => set({ appView: "editor" }),
  goToView: (view) => set({ appView: view }),
  goToLogin: () => set({ appView: "login", selection: [], activeShelf: null }),

  /**
   * Открыть склад. Активный всегда ровно один (ТЗ, разд. 3.4): выбранный
   * становится `warehouse`, прежний уходит в `otherWarehouses` (свап).
   */
  openWarehouse: (id) =>
    set((s) => {
      // Стартовый экран зависит от роли: продавцу — его остатки, складу — план.
      const start = s.session.user.role === "seller" ? "seller" : "editor";
      if (s.warehouse.id === id) return { appView: start };
      const target = s.otherWarehouses.find((w) => w.id === id);
      if (!target) return { appView: start };
      return {
        ...swapWarehouseData(s as EditorState, id, target.ownCatalog),
        warehouse: target,
        otherWarehouses: s.otherWarehouses.filter((w) => w.id !== id).concat(s.warehouse),
        activeFloorId: target.floors[0]?.id ?? "",
        appView: start,
        mode: "table",
        selection: [],
        activeShelf: null,
        clipboard: [],
      };
    }),

  updateProfile: (patch) =>
    set((s) => {
      const profile = { ...s.profile, ...patch };
      // Имя не может быть пустым (ТЗ, п.8) — пустое игнорируем.
      if (patch.name !== undefined && !patch.name.trim()) {
        profile.name = s.profile.name;
      }
      return {
        profile,
        // Имя в профиле = имя пользователя; отражаем в шапке кабинета.
        account: patch.name && patch.name.trim() ? { ...s.account, name: patch.name } : s.account,
        // Сменённая почта — и в сессии: по ней подставляется адрес на столе
        // и при входе, другой правды о почте в браузере нет.
        session: patch.email
          ? { ...s.session, user: { ...s.session.user, email: patch.email } }
          : s.session,
      };
    }),

  updateAccount: (patch) => set((s) => ({ account: { ...s.account, ...patch } })),

  createWarehouse: (name, kind, address, coords) => {
    const wh = blankWarehouse(name.trim() || "Новый склад", kind, address.trim(), coords);
    set((s) =>
      // Первый склад компании встаёт на место заготовки — с её сотрудниками и
      // партнёрами, если их успели завести. Данные склада (поставки, тара…)
      // у заготовки пустые и остаются как есть.
      s.warehouse.placeholder
        ? {
            warehouse: {
              ...wh,
              staff: s.warehouse.staff,
              partners: s.warehouse.partners,
              manager: s.warehouse.manager,
            },
            activeFloorId: wh.floors[0].id,
          }
        : { otherWarehouses: [...s.otherWarehouses, wh] },
    );
    return wh.id;
  },

  updateWarehouse: (id, patch) =>
    set((s) => {
      const apply = (w: Warehouse): Warehouse => ({
        ...w,
        name: patch.name != null ? patch.name.trim() || w.name : w.name,
        kind: patch.kind ?? w.kind,
        address: patch.address != null ? patch.address.trim() : w.address,
        lat: patch.lat !== undefined ? patch.lat : w.lat,
        lng: patch.lng !== undefined ? patch.lng : w.lng,
        showOnMarket: "showOnMarket" in patch ? patch.showOnMarket : w.showOnMarket,
      });
      if (s.warehouse.id === id) return { warehouse: apply(s.warehouse) };
      return {
        otherWarehouses: s.otherWarehouses.map((w) => (w.id === id ? apply(w) : w)),
      };
    }),

  deleteWarehouse: (id) =>
    set((s) => {
      if (1 + s.otherWarehouses.length <= 1) return {}; // последний не удаляем
      const target =
        s.warehouse.id === id ? s.warehouse : s.otherWarehouses.find((w) => w.id === id);
      if (!target) return {};
      // Остаток удалением не списывают: экран говорит об этом до кнопки.
      if (warehouseStock(s as EditorState, id) > 0) return {};
      // Размещения товаров на этажах удаляемого склада — очищаем (ТЗ, разд. 4).
      const floorIds = new Set(target.floors.map((f) => f.id));
      const placements = { ...s.placements };
      for (const [pid, a] of Object.entries(placements)) {
        if (floorIds.has(a.floorId)) delete placements[pid];
      }
      if (s.warehouse.id === id) {
        // Удалили активный — активным делаем первый из оставшихся.
        const [next, ...rest] = s.otherWarehouses;
        const swap = swapWarehouseData(s as EditorState, next.id, next.ownCatalog);
        const warehouseData = { ...(swap.warehouseData ?? {}) };
        delete warehouseData[id];
        return {
          ...swap,
          warehouseData,
          warehouse: next,
          otherWarehouses: rest,
          activeFloorId: next.floors[0]?.id ?? "",
          placements,
          selection: [],
          activeShelf: null,
          clipboard: [],
        };
      }
      const warehouseData = { ...s.warehouseData };
      delete warehouseData[id];
      return {
        otherWarehouses: s.otherWarehouses.filter((w) => w.id !== id),
        warehouseData,
        placements,
      };
    }),
});
