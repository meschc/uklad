import { nowMs, uid } from "../utils";
import { LIMITS } from "@/lib/numberLimits";
import { withEnabled, withPrice, withUnit } from "../servicePrices";
import { isServiceOn, serviceSpec } from "../operations";
import type { CustomService, ServiceKind, ServiceSettings, WarehouseTask } from "../types";
import type { OperationsSlice, SliceCreator } from "./state";

/** Цена из формы: не меньше нуля, с копейками, до предела; иначе — нет цены. */
const cleanPrice = (price: number | null): number | null =>
  price == null || !Number.isFinite(price) || price < 0
    ? null
    : Math.min(LIMITS.price.max, Math.round(price * 100) / 100);

const cleanText = (v: string | undefined) => v?.trim().slice(0, 500) || undefined;

/** Название и описание услуги: у своей имя в `custom`, у встроенной — в `names`. */
function withText(
  cur: ServiceSettings,
  kind: ServiceKind,
  name: string | undefined,
  note: string | undefined,
): ServiceSettings {
  const notes = { ...cur.notes };
  const n = cleanText(note);
  if (n) notes[kind] = n;
  else delete notes[kind];
  const nm = cleanText(name)?.slice(0, 80);
  if (kind.startsWith("custom:")) {
    const custom = (cur.custom ?? []).map((c) => (c.kind === kind && nm ? { ...c, name: nm } : c));
    return { ...cur, notes, custom };
  }
  const names = { ...cur.names };
  if (nm) names[kind] = nm;
  else delete names[kind];
  return { ...cur, names, notes };
}

/**
 * Задания на операции и настройка услуг склада.
 *
 * Отдельным срезом, а не внутри приёмки или заявок: задание — общая единица
 * работы для любой операции, включая те, которых в системе раньше не было
 * (маркировка, возвраты, упаковка). Факты, которые система пишет сама
 * (приёмка, сборка, рейсы), сюда не дублируются — журнал собирает их из
 * своих срезов (`operationLog`).
 */
export const createOperationsSlice: SliceCreator<OperationsSlice> = (set) => ({
  tasks: [],
  serviceSettings: { enabled: {}, prices: {} },
  sellerInvoices: [],

  createTask: (input) => {
    const task: WarehouseTask = {
      id: uid("task"),
      kind: input.kind,
      status: "open",
      qty: Math.max(1, Math.round(input.qty) || 1),
      partnerId: input.partnerId || undefined,
      staffId: input.staffId || undefined,
      note: input.note?.trim() || undefined,
      createdAt: nowMs(),
    };
    set((s) => ({ tasks: [task, ...s.tasks] }));
    return task.id;
  },

  setTaskStatus: (id, status) =>
    set((s) => ({
      tasks: s.tasks.map((t) => {
        if (t.id !== id) return t;
        const now = nowMs();
        if (status === "open") return { ...t, status, startedAt: undefined, doneAt: undefined };
        if (status === "in_progress")
          return { ...t, status, startedAt: t.startedAt ?? now, doneAt: undefined };
        if (status === "done") return { ...t, status, startedAt: t.startedAt ?? now, doneAt: now };
        return { ...t, status, doneAt: undefined };
      }),
    })),

  putTask: (task) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === task.id ? task : t)) })),

  updateTask: (id, patch) =>
    set((s) => ({
      tasks: s.tasks.map((t) => {
        if (t.id !== id) return t;
        const next = { ...t, ...patch };
        if ("qty" in patch) next.qty = Math.max(1, Math.round(patch.qty ?? 1) || 1);
        if ("staffId" in patch) next.staffId = patch.staffId || undefined;
        if ("partnerId" in patch) next.partnerId = patch.partnerId || undefined;
        if ("note" in patch) next.note = patch.note?.trim() || undefined;
        return next;
      }),
    })),

  // Включение — с этой минуты: прошлые операции остаются при прежнем флаге
  // (`servicePrices.ts`), выставленный счёт не меняется.
  setServiceEnabled: (kind, on) =>
    set((s) => ({ serviceSettings: withEnabled(s.serviceSettings, kind, on, nowMs()) })),

  setTwoStageReceiving: (on) =>
    set((s) => ({
      serviceSettings: { ...s.serviceSettings, twoStageReceiving: on || undefined },
    })),

  addCustomService: ({ name, unit, price = null, note }) => {
    const kind = `custom:${uid("svc")}` as const;
    set((s) => {
      const cur = s.serviceSettings;
      const custom = [...(cur.custom ?? []), { kind, name: name.trim(), unit }];
      const next = withText({ ...cur, custom }, kind, name, note);
      const cost = cleanPrice(price);
      return {
        serviceSettings: cost == null ? next : withPrice(next, kind, cost, nowMs()),
      };
    });
    return kind;
  },

  // Убрать — не стереть: отчёт за прошлое и выставленные счета держат
  // название и единицу услуги (`archivedAt`).
  removeCustomService: (kind) =>
    set((s) => {
      const at = nowMs();
      return {
        serviceSettings: {
          ...s.serviceSettings,
          custom: (s.serviceSettings.custom ?? []).map((c) =>
            c.kind === kind && c.archivedAt == null ? { ...c, archivedAt: at } : c,
          ),
        },
      };
    }),

  restoreCustomService: (service) =>
    set((s) => {
      const list = s.serviceSettings.custom ?? [];
      const back = ({ archivedAt: _, ...c }: CustomService) => c;
      const custom = list.some((c) => c.kind === service.kind)
        ? list.map((c) => (c.kind === service.kind ? back(c) : c))
        : [...list, back(service)];
      return { serviceSettings: { ...s.serviceSettings, custom } };
    }),

  updateService: (kind, { name, note, unit, price }) =>
    set((s) => {
      const now = nowMs();
      let next = withText(s.serviceSettings, kind, name, note);
      const spec = serviceSpec(kind, next);
      const was = next.prices?.[kind] ?? null;
      const cost = price === undefined ? was : cleanPrice(price);
      if (unit && spec && !spec.auto && unit !== spec.unit) {
        next = withUnit(next, kind, unit, cost, now);
      } else if (cost !== was) next = withPrice(next, kind, cost, now);
      // Цена у выключенной услуги — тупик: ввод цены её включает, как в строке.
      if (cost != null && cost !== was && !isServiceOn(next, kind))
        next = withEnabled(next, kind, true, now);
      return { serviceSettings: next };
    }),

  // Новая цена — с этой минуты: прошлые операции считаются по своей
  // (`servicePrices.ts`, пункт 2.9).
  setServicePrice: (kind, price) =>
    set((s) => ({
      serviceSettings: withPrice(s.serviceSettings, kind, cleanPrice(price), nowMs()),
    })),
});
