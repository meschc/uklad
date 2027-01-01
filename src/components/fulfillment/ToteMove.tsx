import { useState } from "react";
import { useEditor } from "@/lib/store";
import { fulfillmentRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import { formatAddress, parseAddress } from "@/lib/address";
import { findByCode } from "@/lib/barcode";
import { levelFor, signal } from "@/lib/scanSignal";
import { toteProblem } from "@/lib/toteMove";
import type { MsgKey, TFunc } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { ScanField, type ScanStatus } from "./ScanField";
import { CodeText } from "./CodeTail";
import { ScanStatusLine } from "./receiving/ScanStatusLine";

/**
 * Переставить стоящую тару (Кирилл 29.12): скан тары, скан новой ячейки — и
 * сразу следующая. `boxId` — тара уже выбрана («Что это?»), скан только ячейки.
 */
export function ToteMove({
  boxId,
  onMoved,
  t,
}: {
  boxId?: string;
  /** Тара на новом месте: карточке рядом пора показать новый адрес. */
  onMoved?: () => void;
  t: TFunc;
}) {
  const warehouse = useEditor((s) => s.warehouse);
  const boxes = useEditor((s) => s.boxes);
  const requests = useEditor((s) => s.requests);
  const disputes = useEditor((s) => s.disputes);
  const move = useCommand(fulfillmentRepository.moveBox, { exclusive: true });
  const [picked, setPicked] = useState<string | null>(boxId ?? null);
  const [scan, setScan] = useState<{ status: ScanStatus; msg?: string }>({ status: "idle" });
  const box = boxes.find((b) => b.id === picked);

  const fail = (key: MsgKey) => {
    const level = levelFor(key);
    signal(level);
    setScan({ status: level, msg: t(key) });
  };

  const onTote = (raw: string) => {
    const found = findByCode(boxes, raw);
    const problem = toteProblem(found, requests, disputes ?? []);
    if (problem) return fail(problem);
    signal("ok");
    setScan({ status: "idle" });
    setPicked(found!.id);
  };

  const onCell = async (raw: string) => {
    if (!box) return;
    const addr = parseAddress(warehouse, raw);
    if (!addr) return fail("recv.place.unknown");
    const res = await move.run(box.id, addr);
    if (!res.ok) return fail(res.error);
    signal("ok");
    setScan({
      status: "ok",
      msg: t("tote.move.done", { code: box.barcode, addr: formatAddress(warehouse, addr) ?? "" }),
    });
    if (!boxId) setPicked(null);
    onMoved?.();
  };

  return (
    <div className="flex flex-col gap-4">
      <ScanStatusLine status={scan.status} msg={scan.msg} />
      {box ? (
        <>
          {!boxId && (
            <p className="text-sm font-medium">
              <CodeText
                text={t("tote.move.now", {
                  code: box.barcode,
                  addr: (box.address && formatAddress(warehouse, box.address)) ?? "—",
                })}
              />
            </p>
          )}
          <ScanField
            key="cell"
            label={t("tote.move.cell")}
            hint={t("tote.move.cellHint")}
            status={scan.status}
            disabled={move.pending}
            onSubmit={(c) => void onCell(c)}
          />
          {!boxId && (
            <Button
              variant="outline"
              className="self-start"
              onClick={() => {
                setPicked(null);
                setScan({ status: "idle" });
              }}
            >
              {t("tote.move.other")}
            </Button>
          )}
        </>
      ) : (
        <ScanField
          key="tote"
          label={t("tote.move.tote")}
          hint={t("tote.move.toteHint")}
          status={scan.status}
          onSubmit={onTote}
        />
      )}
    </div>
  );
}
