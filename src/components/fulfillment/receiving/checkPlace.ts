import type { Box, CellAddress, Product, Warehouse } from "@/lib/types";
import { addressKey, parseAddress } from "@/lib/address";
import { occupantsAt, type buildOccupancy } from "@/lib/placement";

/**
 * Можно ли поставить тару в отсканированную ячейку. «Занято другим» не
 * запрет на ячейку, а ответ, чей там товар: та же тара на том же месте —
 * продолжение укладки.
 */
export function checkPlace(
  warehouse: Warehouse,
  occupancy: ReturnType<typeof buildOccupancy>,
  products: readonly Product[],
  box: Box | null,
  raw: string,
): { addr: CellAddress } | { problem: "unknown" } | { problem: "busy"; name: string | null } {
  const addr = parseAddress(warehouse, raw);
  if (!addr) return { problem: "unknown" };
  const inBox = new Set((box?.lines ?? []).map((l) => l.productId));
  const others = occupantsAt(occupancy, addr).filter((id) => !inBox.has(id));
  // Сравниваем по ключу ячейки, а не по строке адреса: у строки бывает null.
  const sameBox = !!box?.address && addressKey(box.address) === addressKey(addr);
  if (others.length && !sameBox) {
    return { problem: "busy", name: products.find((p) => p.id === others[0])?.name ?? null };
  }
  return { addr };
}
