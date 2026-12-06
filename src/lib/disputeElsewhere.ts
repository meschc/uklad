import type { Box } from "./types";

/** Где ещё лежит товар: тара и сколько в ней. */
interface ElsewhereSpot {
  code: string;
  qty: number;
}

/**
 * Подсказка старшему на спорном приёмки и пересчёта (Кирилл 02.12): прежде
 * чем списывать недостачу или принимать излишек, посмотреть, в каких ещё
 * тарах лежит этот товар. Свою тару спорного и нераспечатанные короба
 * (товара в них по учёту нет) не считаем. Чистая функция: данные берёт из
 * тех же коробок, что и остальной учёт.
 */
export function whereElse(boxes: Box[], productId: string | undefined, ownBoxId?: string) {
  if (!productId) return [];
  const spots: ElsewhereSpot[] = [];
  for (const b of boxes) {
    if (b.id === ownBoxId || b.sealed) continue;
    const qty = b.lines.filter((l) => l.productId === productId).reduce((n, l) => n + l.qty, 0);
    if (qty > 0) spots.push({ code: b.barcode, qty });
  }
  return spots.sort((a, b) => b.qty - a.qty);
}
