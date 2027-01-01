import { useState } from "react";
import { useEditor } from "@/lib/store";
import { fulfillmentRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import { formatAddress, parseAddress } from "@/lib/address";
import { levelFor, signal } from "@/lib/scanSignal";
import type { Box } from "@/lib/types";
import type { MsgKey, TFunc } from "@/lib/i18n";
import { ScanField, type ScanStatus } from "./ScanField";
import { ScanStatusLine } from "./receiving/ScanStatusLine";

/**
 * Переставить стоящую тару на другую полку (Кирилл 29.12): тара уже найдена в
 * «Что это?», остаётся скан новой ячейки. Только в кабинете, у старшего: на
 * столе приёмки этому не место (Кирилл 01.01.2027).
 */
export function ToteMove({
  box,
  onMoved,
  t,
}: {
  box: Box;
  /** Тара на новом месте: карточке рядом пора показать новый адрес. */
  onMoved: () => void;
  t: TFunc;
}) {
  const warehouse = useEditor((s) => s.warehouse);
  const move = useCommand(fulfillmentRepository.moveBox, { exclusive: true });
  const [scan, setScan] = useState<{ status: ScanStatus; msg?: string }>({ status: "idle" });

  const fail = (key: MsgKey) => {
    const level = levelFor(key);
    signal(level);
    setScan({ status: level, msg: t(key) });
  };

  const onCell = async (raw: string) => {
    const addr = parseAddress(warehouse, raw);
    if (!addr) return fail("recv.place.unknown");
    const res = await move.run(box.id, addr);
    if (!res.ok) return fail(res.error);
    signal("ok");
    setScan({
      status: "ok",
      msg: t("tote.move.done", { code: box.barcode, addr: formatAddress(warehouse, addr) ?? "" }),
    });
    onMoved();
  };

  return (
    <div className="flex flex-col gap-4">
      <ScanStatusLine status={scan.status} msg={scan.msg} />
      <ScanField
        label={t("tote.move.cell")}
        hint={t("tote.move.cellHint")}
        status={scan.status}
        disabled={move.pending}
        onSubmit={(c) => void onCell(c)}
      />
    </div>
  );
}
