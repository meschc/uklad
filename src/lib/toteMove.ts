import { addressKey } from "./address";
import { holdsOrders } from "./crossDock";
import type { MsgKey } from "./i18n";
import { frozenBoxes } from "./inventory";
import type { Box, CellAddress, Dispute, FulfillmentRequest } from "./types";

/**
 * Перестановка тары из ячейки в ячейку (Кирилл 29.12) — те же правила, что у
 * сервера (`deskReceive.js`, `recv_place` с `from`). Тара едет целиком,
 * остаток не меняется.
 */

/** Почему эту тару не переставить; `null` — можно. */
export function toteProblem(
  box: Box | undefined,
  requests: readonly FulfillmentRequest[],
  disputes: readonly Dispute[],
): MsgKey | null {
  if (!box) return "tote.move.unknown";
  if (holdsOrders(requests, box.id)) return "tote.move.picking";
  if (!box.address || box.sealed) return "tote.move.loose";
  // По расхождению решает старший: до решения тара стоит, где её пересчитали.
  if (frozenBoxes(disputes).has(box.id)) return "ws.count.frozen";
  return null;
}

/** Почему в эту ячейку не поставить; тот же товар рядом — докладка, а не отказ. */
export function cellProblem(
  box: Box,
  cell: CellAddress,
  boxes: readonly Box[],
  placements: Record<string, CellAddress>,
): MsgKey | null {
  const key = addressKey(cell);
  if (box.address && addressKey(box.address) === key) return "tote.move.same";
  const mine = new Set(box.lines.map((l) => l.productId));
  const assigned = Object.entries(placements).some(
    ([productId, addr]) => addressKey(addr) === key && !mine.has(productId),
  );
  const stored = boxes.some(
    (b) =>
      b.id !== box.id &&
      b.address &&
      addressKey(b.address) === key &&
      b.lines.some((l) => l.qty > 0 && !mine.has(l.productId)),
  );
  return assigned || stored ? "tote.move.busy" : null;
}
