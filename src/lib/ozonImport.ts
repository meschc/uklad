import type { OzonCard } from "./connectors/ozonCatalog";
import type { ImportPlan } from "./importProducts";
import type { MsgKey } from "./i18n";
import type { Product } from "./types";

/**
 * Импорт карточек Ozon: каталог магазина → что завести, что дописать, что
 * пропустить. Решение 26.12 (координатор, Кириллу сказано): у товара, который
 * на складе уже есть, только дописываем пустое — штрихкоды, фото, габариты,
 * вес. Измеренное складом и название не трогаем. Остатки импорт не меняет.
 *
 * Свой товар — товар того же продавца, что у подключения (без продавца —
 * свой товар склада): так же сервер ищет товар строки заказа
 * (`orderPull.js`). Ищем по артикулу, потом по штрихкоду. Артикул на складе
 * один на всех (`importProducts` в сторе не заведёт второй такой же) —
 * артикул у товара другого продавца пропускаем с причиной.
 */

type OzonRowAction = "create" | "fill" | "same" | "conflict";

/** Какие поля дописываются у найденного товара — для предпросмотра. */
type FillField = "barcode" | "codes" | "image" | "dims" | "weight";

export interface OzonRow {
  card: OzonCard;
  action: OzonRowAction;
  productId?: string;
  /** Артикул товара на складе, если нашёлся по штрихкоду, а не по артикулу. */
  stockSku?: string;
  fills: FillField[];
  /** Почему пропуск или о чём предупредить. */
  note?: MsgKey;
}

export interface OzonImportResult {
  rows: OzonRow[];
  counts: Record<OzonRowAction, number>;
  plan: ImportPlan;
}

const norm = (v: string | undefined) => (v ?? "").trim().toLowerCase();

/** Индекс «код → товары»; несколько товаров на код — неоднозначно. */
function index(products: readonly Product[], codesOf: (p: Product) => (string | undefined)[]) {
  const map = new Map<string, Product[]>();
  for (const p of products) {
    for (const c of new Set(codesOf(p).map(norm))) {
      if (!c) continue;
      const list = map.get(c);
      if (list) list.push(p);
      else map.set(c, [p]);
    }
  }
  return map;
}

/** Что дописать товару: только пустое. */
function fillPatch(p: Product, card: OzonCard) {
  const patch: Partial<Omit<Product, "id">> = {};
  const fills: FillField[] = [];
  const known = new Set([p.barcode, ...(p.codes ?? [])].map(norm).filter(Boolean));
  const fresh = card.barcodes.filter((b) => !known.has(norm(b)));
  if (!p.barcode && fresh.length) {
    patch.barcode = fresh[0];
    fills.push("barcode");
  }
  const extra = fresh.filter((b) => b !== patch.barcode);
  if (extra.length) {
    patch.codes = [...(p.codes ?? []), ...extra];
    fills.push("codes");
  }
  if (!p.imageUrl && card.imageUrl) {
    patch.imageUrl = card.imageUrl;
    fills.push("image");
  }
  if (p.widthCm === undefined && card.widthCm !== undefined) {
    Object.assign(patch, { widthCm: card.widthCm, heightCm: card.heightCm, depthCm: card.depthCm });
    fills.push("dims");
  }
  if (p.weightKg === undefined && card.weightKg !== undefined) {
    patch.weightKg = card.weightKg;
    fills.push("weight");
  }
  return { patch, fills };
}

/** Новая карточка товара из Ozon. */
function newProduct(card: OzonCard, partnerId?: string): Omit<Product, "id"> {
  const [barcode = "", ...codes] = card.barcodes;
  return {
    sku: card.offerId,
    barcode,
    ...(codes.length ? { codes } : {}),
    name: card.name || card.offerId,
    category: "",
    ...(card.widthCm !== undefined
      ? { widthCm: card.widthCm, heightCm: card.heightCm, depthCm: card.depthCm }
      : {}),
    ...(card.weightKg !== undefined ? { weightKg: card.weightKg } : {}),
    ...(card.imageUrl ? { imageUrl: card.imageUrl } : {}),
    ...(partnerId ? { partnerId } : {}),
  };
}

/**
 * План импорта. `products` — товары этого склада, `partnerId` — продавец
 * подключения (нет — свой товар склада).
 */
export function planOzonImport(
  cards: readonly OzonCard[],
  products: readonly Product[],
  partnerId?: string,
): OzonImportResult {
  const mine = (p: Product) => (partnerId ? p.partnerId === partnerId : !p.partnerId);
  const own = products.filter(mine);
  const bySku = index(own, (p) => [p.sku]);
  const byCode = index(own, (p) => [p.barcode, ...(p.codes ?? [])]);
  const anySku = index(products, (p) => [p.sku]);

  const rows: OzonRow[] = [];
  const plan: ImportPlan = { create: [], update: [], categories: [], opening: [] };
  // Один товар — одна правка: две карточки с общим штрихкодом не дописывают его дважды.
  const touched = new Set<string>();
  for (const card of cards) {
    const skuHits = bySku.get(norm(card.offerId)) ?? [];
    const codeHits = [...new Set(card.barcodes.flatMap((b) => byCode.get(norm(b)) ?? []))];
    if (skuHits.length > 1 || (!skuHits.length && codeHits.length > 1)) {
      rows.push({ card, action: "conflict", fills: [], note: "ozonImport.row.ambiguous" });
      continue;
    }
    const found = skuHits[0] ?? codeHits[0];
    if (!found) {
      if (anySku.has(norm(card.offerId))) {
        rows.push({ card, action: "conflict", fills: [], note: "ozonImport.row.foreignSku" });
        continue;
      }
      plan.create.push(newProduct(card, partnerId));
      rows.push({
        card,
        action: "create",
        fills: [],
        ...(card.barcodes.length ? {} : { note: "ozonImport.row.noBarcode" as const }),
      });
      continue;
    }
    const base = {
      card,
      productId: found.id,
      ...(skuHits[0] ? {} : { stockSku: found.sku, note: "ozonImport.row.otherSku" as const }),
    };
    if (touched.has(found.id)) {
      rows.push({ ...base, action: "same", fills: [] });
      continue;
    }
    touched.add(found.id);
    const { patch, fills } = fillPatch(found, card);
    if (!fills.length) {
      rows.push({ ...base, action: "same", fills });
      continue;
    }
    plan.update.push({ id: found.id, patch });
    rows.push({ ...base, action: "fill", fills });
  }
  const counts: Record<OzonRowAction, number> = { create: 0, fill: 0, same: 0, conflict: 0 };
  for (const r of rows) counts[r.action] += 1;
  return { rows, counts, plan };
}
