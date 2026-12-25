import { describe, expect, it } from "vitest";
import { makeOperationsStore } from "./harness";

/** Задания: дата закрытия — дата услуги в счёте, поэтому её ставит срез. */
describe("operations.slice", () => {
  it("ведёт задание от заведения до закрытия и обратно", () => {
    const store = makeOperationsStore();
    const id = store.getState().createTask({ kind: "marking", qty: 12.4, note: "  " });
    let task = store.getState().tasks[0];
    expect(task).toMatchObject({ id, status: "open", qty: 12 });
    expect(task.note).toBeUndefined();

    store.getState().setTaskStatus(id, "done");
    task = store.getState().tasks[0];
    expect(task.doneAt).toBeTypeOf("number");
    expect(task.startedAt).toBeTypeOf("number");

    // Вернули в работу — из счёта задание должно уйти.
    store.getState().setTaskStatus(id, "open");
    expect(store.getState().tasks[0].doneAt).toBeUndefined();
  });

  it("возвращает убранную свою услугу отменой из тоста, без дубля", () => {
    const store = makeOperationsStore({ serviceSettings: { enabled: {}, prices: {} } });
    const kind = store.getState().addCustomService({ name: "Фотосъёмка", unit: "unit" });
    const service = store.getState().serviceSettings.custom![0];
    store.getState().removeCustomService(kind);
    // Убрана, а не стёрта: прошлые отчёты держат её название и единицу.
    expect(store.getState().serviceSettings.custom).toEqual([
      { ...service, archivedAt: expect.any(Number) },
    ]);
    store.getState().restoreCustomService(service);
    store.getState().restoreCustomService(service);
    expect(store.getState().serviceSettings.custom).toEqual([service]);
  });

  it("новая услуга — сразу с ценой, единицей и описанием", () => {
    const store = makeOperationsStore({ serviceSettings: { enabled: {}, prices: {} } });
    const kind = store.getState().addCustomService({
      name: " Фото на манекене ",
      unit: "box",
      price: 120.456,
      note: "Три ракурса",
    });
    const s = store.getState().serviceSettings;
    expect(s.custom).toEqual([{ kind, name: "Фото на манекене", unit: "box" }]);
    expect(s.prices[kind]).toBe(120.46);
    expect(s.notes?.[kind]).toBe("Три ракурса");
    // Цена — с этой минуты: сервер не примет её задним числом.
    expect(s.priceLog?.[kind]?.[0].from).toBeGreaterThan(0);
  });

  it("смена «за что» — ступень истории; у автоуслуги единица своя", () => {
    const store = makeOperationsStore({ serviceSettings: { enabled: {}, prices: { photo: 50 } } });
    store.getState().updateService("photo", { unit: "box", price: 300 });
    let s = store.getState().serviceSettings;
    expect(s.unitLog?.photo).toHaveLength(1);
    expect(s.priceLog?.photo?.map((x) => x.price)).toEqual([50, 300]);
    expect(s.enabled.photo).toBe(true);
    // Та же единица ещё раз — без новой ступени.
    store.getState().updateService("photo", { unit: "box", price: 300 });
    store.getState().updateService("picking", { unit: "pallet" });
    s = store.getState().serviceSettings;
    expect(s.unitLog?.photo).toHaveLength(1);
    expect(s.unitLog?.picking).toBeUndefined();
  });

  it("не даёт завести задание на ноль", () => {
    const store = makeOperationsStore();
    store.getState().createTask({ kind: "packing", qty: 0 });
    expect(store.getState().tasks[0].qty).toBe(1);
  });

  it("стирает цену пустым значением и не принимает отрицательную", () => {
    const store = makeOperationsStore();
    store.getState().setServicePrice("packing", 35);
    expect(store.getState().serviceSettings.prices.packing).toBe(35);
    store.getState().setServicePrice("packing", -1);
    expect("packing" in store.getState().serviceSettings.prices).toBe(false);
  });

  it("цена — до 99 999,99 и с двумя знаками после запятой", () => {
    const store = makeOperationsStore();
    store.getState().setServicePrice("packing", 12.3456);
    expect(store.getState().serviceSettings.prices.packing).toBe(12.35);
    store.getState().setServicePrice("packing", 1_000_000);
    expect(store.getState().serviceSettings.prices.packing).toBe(99_999.99);
  });
});
