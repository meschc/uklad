import type { SliceCreator, SubscriptionSlice } from "./state";

/**
 * Тариф аккаунта и то, что от него зависит в кабинете: аналитика, менеджер,
 * резервные копии. Демо стартует на «Складе» — среднем тарифе, на котором
 * видна полная аналитика.
 */
export const createSubscriptionSlice: SliceCreator<SubscriptionSlice> = (set) => ({
  subscription: {
    tariff: "warehouse",
    backup: { remindEveryDays: 7 },
  },

  // Демо: тариф выбирается в браузере, функции — по таблице тарифа.
  setTariff: (tariff) =>
    set((s) => ({
      subscription: {
        ...s.subscription,
        tariff,
        features: undefined,
        warehouseLimit: undefined,
      },
    })),

  setPlanFeatures: (tariff, features, warehouseLimit = null) =>
    set((s) => ({
      subscription: {
        ...s.subscription,
        tariff,
        features,
        warehouseLimit,
      },
    })),

  updateBackupSettings: (patch) =>
    set((s) => ({
      subscription: { ...s.subscription, backup: { ...s.subscription.backup, ...patch } },
    })),

  markBackupDone: (at) =>
    set((s) => ({
      subscription: {
        ...s.subscription,
        backup: { ...s.subscription.backup, lastBackupAt: at, snoozedUntil: undefined },
      },
    })),
});
