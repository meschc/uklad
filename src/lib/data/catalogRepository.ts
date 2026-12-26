import type { CellAddress, FieldType, Product, ProductCategory } from "../types";
import type { MsgKey } from "../i18n";
import { isProduct } from "./guards";
import { pickOne, readList, storePort, type Repository, type StorePort } from "./repository";
import { attempt, fail, type Result } from "./result";
import { productsWithHistory } from "../productHistory";
import { listWithArchive } from "../store/archive";
import type { EditorState } from "../store/state";

/**
 * Каталог (п.0.4): товары, категории и доп.поля через один вход.
 *
 * Категории живут здесь же, а не отдельным репозиторием: переименование
 * категории переписывает заодно товары и поля, и разведи это по двум входам —
 * сервер пришлось бы звать дважды там, где нужна одна транзакция.
 *
 * Отказ в имени («такая категория уже есть», «поле с таким именем занято») —
 * это ОТВЕТ, а не сбой: он приходит успехом с полезной нагрузкой, ровно как
 * «такой поставки нет» у приёмки. Провалом остаётся только то, что провалила
 * бы и сеть.
 */

/** Ответ на попытку завести доп.поле: имя может оказаться уже занятым. */
interface FieldOutcome {
  ok: boolean;
  errorKey?: MsgKey;
  errorVars?: Record<string, string | number>;
}

export interface CatalogRepository extends Repository<Product> {
  create: (input: Omit<Product, "id">) => Promise<Result<string>>;
  update: (id: string, patch: Partial<Omit<Product, "id">>) => Promise<Result<void>>;
  remove: (ids: string[]) => Promise<Result<void>>;
  /** Загрузка из файла отдельным методом: сервер примет её одним запросом. */
  /** Файл импорта целиком: новые товары, правки существующих, новые категории. */
  importMany: (plan: {
    create: Omit<Product, "id">[];
    update: { id: string; patch: Partial<Omit<Product, "id">> }[];
    categories: string[];
    /** Начальные остатки — только тому, кто пишет работу склада. */
    opening?: { sku: string; qty: number; cell?: CellAddress }[];
  }) => Promise<Result<void>>;
  setCategory: (ids: string[], category: ProductCategory) => Promise<Result<void>>;
  setPartner: (ids: string[], partnerId: string | undefined) => Promise<Result<void>>;
  /**
   * Значения доп.полей одного товара пачкой: карточка отдаёт их разом при
   * сохранении, и запрос на каждое поле по отдельности был бы расточительством.
   */
  setFields: (productId: string, values: Record<string, string>) => Promise<Result<void>>;
  /** `false` — имя пустое или занято: это ответ, а не сбой. */
  addCategory: (name: string) => Promise<Result<boolean>>;
  renameCategory: (from: ProductCategory, to: string) => Promise<Result<boolean>>;
  removeCategory: (name: ProductCategory) => Promise<Result<void>>;
  addField: (
    category: ProductCategory,
    name: string,
    type: FieldType,
    options?: string[],
  ) => Promise<Result<FieldOutcome>>;
  removeField: (id: string) => Promise<Result<void>>;
  /** Поиск по артикулу/штрихкоду — то, что делает сканер на всех экранах. */
  findByCode: (code: string) => Promise<Result<Product | null>>;
}

/** Список склада с архивом: подменяется в тестах вместе с портом. */
type ArchivedList = <K extends "receivingEvents" | "requests">(
  key: K,
) => Promise<EditorState[K] | null>;

export function createCatalogRepository(
  port: StorePort = storePort,
  archived: ArchivedList = (key) =>
    port === storePort
      ? (listWithArchive(key) as Promise<EditorState[typeof key] | null>)
      : Promise.resolve(port.get()[key]),
): CatalogRepository {
  const all = () => readList(() => port.get().products, isProduct, "products");
  // Товар, который уже был на складе, не удаляется и не меняет продавца:
  // иначе пропадает остаток и худеет прошлый счёт (`productHistory.ts`).
  // История — с архивом старше 7 дней; архив не доехал — не рискуем.
  const touched = async (ids: readonly string[]): Promise<boolean> => {
    if (ids.length === 0) return false;
    const [receivingEvents, requests] = await Promise.all([
      archived("receivingEvents"),
      archived("requests"),
    ]);
    if (receivingEvents === null || requests === null) return true;
    const { placements = {}, boxes = [] } = port.get();
    const facts = {
      placements,
      boxes,
      receivingEvents: receivingEvents ?? [],
      requests: requests ?? [],
    };
    return productsWithHistory(facts, ids).length > 0;
  };
  const movesSeller = (ids: readonly string[], partnerId: string | undefined) =>
    touched(
      (port.get().products ?? [])
        .filter(
          (p) => ids.includes(p.id) && (p.partnerId || undefined) !== (partnerId || undefined),
        )
        .map((p) => p.id),
    );

  return {
    list: all,
    get: (id) => pickOne(all, (p) => p.id === id),
    create: (input) => attempt(() => port.get().addProduct(input)),
    update: async (id, patch) =>
      "partnerId" in patch && (await movesSeller([id], patch.partnerId))
        ? fail("catalog.partner.locked")
        : attempt(() => port.get().updateProduct(id, patch)),
    remove: async (ids) =>
      (await touched(ids))
        ? fail("catalog.delete.locked")
        : attempt(() => port.get().deleteProducts(ids)),
    // Импорт с выбранным продавцом тоже передаёт ему найденные по артикулу
    // карточки: правило то же, что у правки, и сервер его проверит.
    importMany: async (plan) => {
      const given = plan.update.filter((u) => "partnerId" in u.patch);
      const seller = given[0]?.patch.partnerId;
      const ids = given.map((u) => u.id);
      if (await movesSeller(ids, seller)) return fail("catalog.partner.locked");
      return attempt(() =>
        port.get().importProducts(plan.create, plan.update, plan.categories, plan.opening),
      );
    },
    setCategory: (ids, category) => attempt(() => port.get().setProductsCategory(ids, category)),
    setPartner: async (ids, partnerId) =>
      (await movesSeller(ids, partnerId))
        ? fail("catalog.partner.locked")
        : attempt(() => port.get().setProductsPartner(ids, partnerId)),
    setFields: (productId, values) =>
      attempt(() => {
        const write = port.get().setFieldValue;
        for (const [fieldId, value] of Object.entries(values)) write(productId, fieldId, value);
      }),
    addCategory: (name) => attempt(() => port.get().addCategory(name)),
    renameCategory: (from, to) => attempt(() => port.get().renameCategory(from, to)),
    removeCategory: (name) => attempt(() => port.get().removeCategory(name)),
    addField: (category, name, type, options) =>
      attempt(() => port.get().addCategoryField(category, name, type, options)),
    removeField: (id) => attempt(() => port.get().removeCategoryField(id)),
    findByCode: async (code) => {
      const norm = code.trim().toLowerCase();
      if (!norm) return { ok: true, data: null };
      const res = await all();
      if (!res.ok) return res;
      // Сначала штрихкод: сканер отдаёт именно его, и совпадение по нему
      // надёжнее, чем по артикулу, который продавец мог задать как угодно.
      const found =
        res.data.find((p) => p.barcode.toLowerCase() === norm) ??
        res.data.find((p) => p.sku.toLowerCase() === norm) ??
        null;
      return { ok: true, data: found };
    },
  };
}

export const catalogRepository = createCatalogRepository();
