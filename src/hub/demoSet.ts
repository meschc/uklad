import { addressKey, formatAddress } from "@/lib/address";
import { persistedState, useEditor } from "@/lib/store";
import type { CellAddress } from "@/lib/types";
import type { Row } from "./recordGraph";

/**
 * Записи демо-склада для обхода по данным. Собирает их сам кабинет — тот же
 * посев, что видит посетитель демо, и исполняется он на сервере хаба: в
 * браузере хаба ничего не хранится. Настоящих складов здесь нет и быть не
 * должно: это данные клиентов.
 */
export function demoSet(): { sets: Record<string, Row[]> } {
  const s = persistedState(useEditor.getState());
  const cells = new Map<string, Row>();
  const cell = (a?: CellAddress) => {
    if (!a) return undefined;
    const id = `cell_${addressKey(a)}`;
    if (!cells.has(id)) cells.set(id, { id, name: formatAddress(s.warehouse, a) ?? "Без адреса" });
    return id;
  };
  const rows = (list: readonly object[] | undefined) => (list ?? []) as Row[];
  const { staff, partners, ...warehouse } = s.warehouse;
  const sets: Record<string, Row[]> = {
    staff: rows(staff),
    partners: rows(partners),
    products: s.products.map((p) => ({ ...p, placement: cell(s.placements[p.id]) })),
    boxes: s.boxes.map((b) => ({ ...b, address: cell(b.address) })),
    pallets: s.pallets.map((p) => ({ ...p, address: cell(p.address) })),
    expectedShipments: rows(s.expectedShipments),
    requests: rows(s.requests),
    outboundBoxes: rows(s.outboundBoxes),
    shipments: rows(s.shipments),
    disputes: rows(s.disputes),
    devices: rows(s.devices),
    tasks: rows(s.tasks),
    docRecords: rows(s.docRecords),
    payAdjustments: rows(s.payAdjustments),
    staffEvents: rows(s.staffEvents),
    receivingEvents: rows(s.receivingEvents),
    warehouse: rows([warehouse]),
  };
  sets.cells = [...cells.values()];
  return { sets };
}
