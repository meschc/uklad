import { fail, ok, type Result } from "../data/result";
import type { ConnectorTransport } from "./transport";

/**
 * Каталог продавца из Ozon: карточки по ключу магазина
 * (`POST /v4/product/info/attributes`, Seller API). Один метод отдаёт всё, что
 * нужно складу: артикул, название, штрихкоды, фото, габариты упаковки и вес.
 * `visibility: "ALL"` у Ozon — все товары, кроме архивных.
 *
 * Скачиваем весь каталог страницами по `last_id` и только потом отдаём
 * наверх: обрыв посередине — ошибка целиком, а не половина каталога, которую
 * склад принял бы за весь.
 */

/** Карточка Ozon в единицах Уклада: сантиметры и килограммы. */
export interface OzonCard {
  /** Артикул продавца (`offer_id`) — по нему же сервер находит товар заказа. */
  offerId: string;
  name: string;
  /** Все штрихкоды карточки, без пустых и повторов. */
  barcodes: string[];
  widthCm?: number;
  heightCm?: number;
  depthCm?: number;
  weightKg?: number;
  imageUrl?: string;
}

const PATH = "/v4/product/info/attributes";
const PAGE = 1000;
/** Потолок каталога: дальше — ошибка, а не бесконечные страницы. */
const MAX_OZON_CARDS = 50_000;

interface RawCard {
  offer_id?: unknown;
  name?: unknown;
  barcode?: unknown;
  barcodes?: unknown;
  width?: unknown;
  height?: unknown;
  depth?: unknown;
  dimension_unit?: unknown;
  weight?: unknown;
  weight_unit?: unknown;
  primary_image?: unknown;
  images?: unknown;
}

const LENGTH_TO_CM: Record<string, number> = { mm: 0.1, cm: 1, in: 2.54 };
const WEIGHT_TO_KG: Record<string, number> = { g: 0.001, kg: 1, lb: 0.45359237 };

/** Число > 0 в нужных единицах; ноль и мусор — «не измеряли», а не ноль. */
function measure(v: unknown, unit: unknown, table: Record<string, number>, digits: number) {
  const n = typeof v === "number" ? v : Number(v);
  const k = table[String(unit ?? "").toLowerCase()];
  if (!Number.isFinite(n) || n <= 0 || !k) return undefined;
  const f = 10 ** digits;
  return Math.round(n * k * f) / f || undefined;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Ссылка на картинку: только https с серверов Ozon — чужие ссылки в базу не копим, а CSP их всё равно не покажет. */
function image(v: unknown): string | undefined {
  const s = text(v, 500);
  return /^https:\/\/([a-z0-9-]+\.)*ozone\.ru\/[^\s"'<>]*$/i.test(s) ? s : undefined;
}

/** Одна карточка ответа → `OzonCard`; без артикула — `null`. */
export function mapOzonCard(raw: unknown): OzonCard | null {
  const r = (raw ?? {}) as RawCard;
  const offerId = text(r.offer_id, 100);
  if (!offerId) return null;
  const codes = [r.barcode, ...(Array.isArray(r.barcodes) ? r.barcodes : [])]
    .map((b) => text(b, 100))
    .filter(Boolean);
  const width = measure(r.width, r.dimension_unit, LENGTH_TO_CM, 1);
  const height = measure(r.height, r.dimension_unit, LENGTH_TO_CM, 1);
  const depth = measure(r.depth, r.dimension_unit, LENGTH_TO_CM, 1);
  const weightKg = measure(r.weight, r.weight_unit, WEIGHT_TO_KG, 3);
  const firstImage = Array.isArray(r.images) ? r.images[0] : undefined;
  const imageUrl = image(r.primary_image) ?? image(firstImage);
  return {
    offerId,
    name: text(r.name, 500),
    barcodes: [...new Set(codes)],
    // Габариты — тройкой или никак: одна сторона без двух других бесполезна.
    ...(width && height && depth ? { widthCm: width, heightCm: height, depthCm: depth } : {}),
    ...(weightKg ? { weightKg } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  };
}

/**
 * Весь каталог магазина. `onPage` — сколько карточек уже получено (для
 * строки «Загружено 3 000»). Повторы артикула (страницы могут сдвинуться,
 * пока качаем) схлопываются: первая карточка побеждает.
 */
export async function fetchOzonCatalog(
  transport: ConnectorTransport,
  account: string,
  onPage?: (loaded: number) => void,
): Promise<Result<OzonCard[]>> {
  const byOffer = new Map<string, OzonCard>();
  let lastId = "";
  for (;;) {
    const res = await transport.request({
      system: "ozon",
      account,
      method: "POST",
      path: PATH,
      body: {
        filter: { visibility: "ALL" },
        limit: PAGE,
        sort_dir: "ASC",
        ...(lastId ? { last_id: lastId } : {}),
      },
    });
    if (!res.ok) return res;
    const data = (res.data ?? {}) as { result?: unknown; last_id?: unknown };
    const page = Array.isArray(data.result) ? data.result : null;
    if (!page) return fail("integr.error.upstream");
    for (const raw of page) {
      const card = mapOzonCard(raw);
      if (card && !byOffer.has(card.offerId)) byOffer.set(card.offerId, card);
    }
    if (byOffer.size > MAX_OZON_CARDS) return fail("ozonImport.tooMany");
    onPage?.(byOffer.size);
    const next = typeof data.last_id === "string" ? data.last_id : "";
    // Последняя страница: короче лимита, без курсора или курсор не сдвинулся.
    if (page.length < PAGE || !next || next === lastId) break;
    lastId = next;
  }
  return ok([...byOffer.values()]);
}
