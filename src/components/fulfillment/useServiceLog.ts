import { useMemo } from "react";
import { useEditor } from "@/lib/store";
import { operationLog } from "@/lib/operations";
import { useWithArchive } from "@/lib/store/archive";
import { useStorageEntries } from "./useStorageEntries";

/**
 * Журнал платных операций склада за период — основа отчёта услуг и счёта
 * продавцу. Факты — с архивом старше 7 дней (`store/archive.ts`), сутки
 * хранения — с сервера (`useStorageEntries`). Один источник на отчёт и счёт:
 * иначе сумма в счёте разошлась бы с отчётом на ближайшей правке.
 */
export function useServiceLog(from: number, to: number) {
  const tasks = useWithArchive("tasks");
  const pallets = useEditor((s) => s.pallets);
  const boxes = useEditor((s) => s.boxes);
  const receivingEvents = useWithArchive("receivingEvents");
  const requests = useWithArchive("requests");
  const shipments = useWithArchive("shipments");
  const products = useEditor((s) => s.products);
  const outboundBoxes = useWithArchive("outboundBoxes");
  const expectedShipments = useWithArchive("expectedShipments");
  const storage = useStorageEntries(from, to);
  const log = useMemo(
    () =>
      [
        ...operationLog({
          tasks,
          pallets,
          boxes,
          receivingEvents,
          requests,
          shipments,
          products,
          outboundBoxes,
          expectedShipments,
        }),
        ...storage.entries,
      ].sort((a, b) => b.at - a.at),
    [
      tasks,
      pallets,
      boxes,
      receivingEvents,
      requests,
      shipments,
      products,
      outboundBoxes,
      expectedShipments,
      storage.entries,
    ],
  );
  return { log, storageStatus: storage.status };
}
