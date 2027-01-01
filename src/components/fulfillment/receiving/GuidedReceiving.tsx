import { useEffect, useMemo, useState } from "react";
import { Ban, Boxes, Keyboard, ListChecks, Plus, Truck, Undo2 } from "lucide-react";
import { useEditor } from "@/lib/store";
import { fulfillmentRepository, type Result } from "@/lib/data";
import { formatAddress } from "@/lib/address";
import { codeForNewProduct, findByCode, findProduct, toteByCode } from "@/lib/barcode";
import { formatBarcode } from "@/lib/barcodeFormat";
import { useT, type MsgKey } from "@/lib/i18n";
import { checkMarkScan } from "@/lib/markingCode";
import { buildOccupancy } from "@/lib/placement";
import {
  checkToteScan,
  guideUnit,
  missingUnits,
  openTotes,
  TOTE_MARK,
  type ToteHint,
} from "@/lib/receivingGuide";
import { planRecvUndo } from "@/lib/recvUndo";
import { clearSignal, levelFor, showTint, signal } from "@/lib/scanSignal";
import type { Box, ExpectedShipment, GuideTote, Product } from "@/lib/types";
import { useScannerInput } from "@/lib/useScannerInput";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field";
import { ProductDialog } from "@/components/table/ProductDialog";
import { StepMenu, type StepMenuItem } from "@/components/workstation/StepMenu";
import { takeScan } from "@/lib/stationScan";
import { ScanField } from "../ScanField";
import { checkPlace } from "./checkPlace";
import { CloseList, GuideHero, GuideProduct } from "./GuideView";
import { NewToteLabel } from "./NewToteLabel";
import { PlaceStep } from "./PlaceStep";

/** Штука в руках: опознана, но в тару ещё не записана. */
interface Unit {
  product: Product;
  /** Полный код ЧЗ; `null` — «нет кода», решает старший. */
  mark?: string | null;
  defect?: boolean;
}

type Vars = Record<string, string | number>;

/**
 * Приёмка с подсказкой на столе (Кирилл 01.01.2027): скан товара → программа
 * говорит, в какую тару → скан тары. Одна штука — два скана; поля ввода нет,
 * редкие действия — в меню «⋯». Правила — `lib/receivingGuide.ts`.
 */
export function GuidedReceiving({
  staffId,
  shipment,
  onManual,
  onChangeShipment,
  onFinish,
}: {
  staffId: string;
  shipment: ExpectedShipment;
  /** Приём количеством: прежний порядок шагов. */
  onManual: () => void;
  onChangeShipment: () => void;
  onFinish: () => Promise<Result<unknown>>;
}) {
  const t = useT();
  const products = useEditor((s) => s.products);
  const warehouse = useEditor((s) => s.warehouse);
  const placements = useEditor((s) => s.placements);
  const boxes = useEditor((s) => s.boxes);
  const pallets = useEditor((s) => s.pallets);
  const requests = useEditor((s) => s.requests);
  const events = useEditor((s) => s.receivingEvents);
  const disputes = useEditor((s) => s.disputes);
  const expectedShipments = useEditor((s) => s.expectedShipments);
  const saved = useEditor((s) => s.receiving.totes);
  const setReceiving = useEditor((s) => s.setReceiving);
  const addReceived = useEditor((s) => s.addReceived);

  const [unit, setUnit] = useState<Unit | null>(null);
  /** Что только что приняли: остаётся на экране до следующего скана. */
  const [last, setLast] = useState<{ product: Product; kind: GuideTote["kind"] } | null>(null);
  const [note, setNote] = useState<{ key: MsgKey; vars?: Vars } | null>(null);
  const [view, setView] = useState<"scan" | "close" | "finish">("scan");
  const [placing, setPlacing] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toteLabel, setToteLabel] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const data = { shipment, requests, boxes, totes: saved ?? [] };
  const totes = openTotes(data);
  const placeBox = boxes.find((b) => b.id === placing) ?? null;
  /** Подсказка считается заново: тару закрыли или напарник закрыл заказ. */
  const hintFor = (u: Unit): ToteHint =>
    guideUnit(u.product, data, { held: !!u.defect || u.mark === null });
  const hint = unit && hintFor(unit);
  const needMark = !!unit?.product.marked && !unit.defect && unit.mark === undefined;
  const occupancy = useMemo(() => buildOccupancy(placements, boxes), [placements, boxes]);

  useEffect(() => () => clearSignal(), []);

  const say = (key: MsgKey, vars?: Vars) => setNote({ key, vars });
  const fail = (key: MsgKey, vars?: Vars) => {
    signal(levelFor(key));
    say(key, vars);
  };
  const run = async <T,>(op: () => Promise<Result<T>>): Promise<Result<T>> => {
    setBusy(true);
    const res = await op();
    setBusy(false);
    if (!res.ok) fail(res.error);
    return res;
  };
  const drop = () => {
    setUnit(null);
    setNote(null);
    clearSignal();
  };

  // --- товар --------------------------------------------------------------

  /** Показать, куда класть: рамка цветом типа и его звук. */
  const show = (next: Unit) => {
    setUnit(next);
    setNote(null);
    setLast(null);
    if (next.product.marked && !next.defect && next.mark === undefined) clearSignal();
    else showTint(TOTE_MARK[hintFor(next).kind]);
  };

  const onProduct = (raw: string) => {
    const inShipment = (p: Product) => shipment.lines.some((l) => l.productId === p.id);
    const product = findProduct(products, raw, inShipment);
    if (!product) {
      if (toteByCode(boxes, pallets, raw)) return fail("recv.guide.scanProduct");
      setNewCode(codeForNewProduct(raw));
      return fail("recv.scan.unknown");
    }
    // Один продавец в поставке — то же проверит сервер (`deskReceive.js`).
    const sellerOf = (id: string) => products.find((p) => p.id === id)?.partnerId ?? "";
    if (
      shipment.lines.length > 0 &&
      !shipment.lines.some((l) => sellerOf(l.productId) === (product.partnerId ?? ""))
    ) {
      return fail("recv.box.mixed");
    }
    // Отсканировали сам код ЧЗ — второй раз его не просим.
    const mark = product.marked ? checkMarkScan(product, raw, []) : null;
    show({ product, ...(mark?.ok ? { mark: mark.code.full } : {}) });
  };

  const onMark = (raw: string) => {
    if (!unit) return;
    const r = checkMarkScan(unit.product, raw, []);
    if (!r.ok) return fail(`recv.mark.${r.problem}`);
    show({ product: unit.product, mark: r.code.full });
  };

  // --- тара ---------------------------------------------------------------

  const onTote = (raw: string) => {
    if (!unit) return;
    const box = findByCode(boxes, raw);
    if (box) return void accept(unit, box);
    const isProduct = !!findProduct(products, raw);
    fail(isProduct ? "recv.guide.scanTote" : "recv.box.unknown");
  };

  const accept = async (u: Unit, box: Box) => {
    const to = hintFor(u);
    const bad = checkToteScan(box, to, { ...data, events });
    if (bad) {
      if (bad.key === "recv.guide.wrongKind") {
        return fail(bad.key, { kind: t(`recv.guide.kind.${bad.kind}`) });
      }
      if (bad.key === "recv.guide.wrongTote") {
        return fail(bad.key, { code: formatBarcode(bad.code) });
      }
      return fail(
        bad.key,
        bad.key === "recv.box.placed"
          ? { addr: (box.address && formatAddress(warehouse, box.address)) ?? "" }
          : undefined,
      );
    }
    const line = shipment.lines.find((l) => l.productId === u.product.id);
    const { kind, target, requestId } = to;
    const res = await run(() =>
      fulfillmentRepository.receive({
        productId: u.product.id,
        qty: 1,
        boxId: box.id,
        shipmentId: shipment.id,
        lineId: line?.id,
        staffId,
        ...(requestId ? { requestId } : {}),
        ...(u.defect ? { defect: true } : {}),
        ...(u.product.marked && !u.defect
          ? { marks: u.mark ? [u.mark] : [], unmarked: u.mark ? 0 : 1 }
          : {}),
      }),
    );
    if (!res.ok) return;
    if (requestId) {
      await run(() =>
        fulfillmentRepository.crossDock(u.product.id, 1, shipment.id, box.id, requestId),
      );
    }
    addReceived(1);
    if (!totes.some((x) => x.boxId === box.id)) {
      const tote: GuideTote = {
        kind,
        ...(target ? { target } : {}),
        boxId: box.id,
        shipmentId: shipment.id,
      };
      setReceiving({ totes: [...totes, tote] });
    }
    setUnit(null);
    setNote(null);
    setLast({ product: u.product, kind });
    signal("ok");
  };

  const onNewTote = async () => {
    const res = await run(() => fulfillmentRepository.newReceivingTote());
    if (!res.ok || !unit) return;
    setToteLabel(res.data.barcode);
    await accept(unit, res.data);
  };

  // --- закрыть тару, отменить, сдать ---------------------------------------

  const forget = (boxId: string) => setReceiving({ totes: totes.filter((x) => x.boxId !== boxId) });

  /** Назад к скану: если товар ещё в руках — снова показать, куда его класть. */
  const backToScan = () => {
    setView("scan");
    if (hint && !needMark) showTint(TOTE_MARK[hint.kind]);
  };

  const closeTote = (tote: GuideTote) => {
    const box = boxes.find((b) => b.id === tote.boxId);
    const filled = !!box?.lines.some((l) => l.qty > 0);
    // Хранение едет в ячейку: без адреса её товар никто не найдёт.
    if (tote.kind === "store" && filled) {
      setPlacing(tote.boxId);
      setNote(null);
      return;
    }
    forget(tote.boxId);
    backToScan();
    setLast(null);
    if (filled) say("recv.guide.toPacking", { code: formatBarcode(box!.barcode) });
  };

  const onPlace = async (raw: string) => {
    if (!placeBox) return;
    const spot = checkPlace(warehouse, occupancy, products, placeBox, raw);
    if ("problem" in spot) {
      if (spot.problem === "unknown") return fail("recv.place.unknown");
      return fail("recv.place.busy", { name: spot.name ?? t("recv.place.someone") });
    }
    const res = await run(() => fulfillmentRepository.placeBox(placeBox.id, spot.addr));
    if (!res.ok) return;
    forget(placeBox.id);
    setPlacing(null);
    setLast(null);
    signal("ok");
    backToScan();
    say("recv.place.done", { addr: formatAddress(warehouse, spot.addr) ?? "" });
  };

  const undo = [...events].reverse().find((e) => e.staffId === staffId && !e.undoes);
  const canUndo =
    !unit &&
    !!undo &&
    planRecvUndo(
      { receivingEvents: events, boxes, expectedShipments, disputes, requests },
      undo.id,
      staffId,
    ).ok;
  const onUndo = async () => {
    if (!undo) return;
    const res = await run(() => fulfillmentRepository.receiveUndo(undo.id));
    if (!res.ok) return;
    setLast(null);
    const box = boxes.find((b) => b.id === undo.boxId);
    say("recv.guide.undone", {
      name: products.find((p) => p.id === undo.productId)?.name ?? "—",
      code: box ? formatBarcode(box.barcode) : "—",
    });
  };

  const finish = () => {
    drop();
    // Тара без места после сдачи поставки потерялась бы на рампе.
    if (totes.length > 0) setView("finish");
    else void run(onFinish);
  };

  // --- скан без поля ввода --------------------------------------------------

  const onScan = (raw: string) => {
    const code = takeScan(raw);
    if (!code || busy) return;
    setTyping(false);
    if (!unit) onProduct(code);
    else if (needMark) onMark(code);
    else onTote(code);
  };
  useScannerInput({
    onScan,
    enabled: view === "scan" && !placing && !typing && !newCode,
  });

  const got = shipment.lines.reduce((n, l) => n + l.receivedQty, 0);
  const expected = shipment.lines.reduce((n, l) => n + l.expectedQty, 0);
  const progress = t("recv.bar.progress", { got, expected });
  const full = got >= expected;

  const items: StepMenuItem[] = [
    {
      key: "code",
      label: t("recv.guide.menu.code"),
      icon: <Keyboard />,
      onSelect: () => setTyping(true),
    },
    ...(unit && !needMark
      ? [
          {
            key: "tote",
            label: t("recv.box.new"),
            icon: <Plus />,
            onSelect: () => void onNewTote(),
          },
        ]
      : []),
    ...(unit && !unit.defect
      ? [
          {
            key: "defect",
            label: t("recv.guide.menu.defect"),
            icon: <Ban />,
            onSelect: () => show({ product: unit.product, defect: true }),
          },
        ]
      : []),
    ...(canUndo
      ? [
          {
            key: "undo",
            label: t("recv.undo.start"),
            icon: <Undo2 />,
            onSelect: () => void onUndo(),
          },
        ]
      : []),
    ...(!unit
      ? [
          {
            key: "manual",
            label: t("recv.guide.menu.manual"),
            icon: <Boxes />,
            onSelect: onManual,
          },
          {
            key: "change",
            label: t("recv.changeShipment"),
            icon: <Truck />,
            onSelect: onChangeShipment,
          },
          {
            key: "finish",
            label: t(full ? "recv.bar.finish" : "recv.bar.finishEarly"),
            icon: <ListChecks />,
            onSelect: finish,
          },
        ]
      : []),
  ];

  if (placeBox) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <h2 className="text-xl font-semibold">{t("recv.guide.toStore")}</h2>
        {note && <FormError>{t(note.key, note.vars)}</FormError>}
        <PlaceStep
          box={placeBox}
          status={note ? "error" : "idle"}
          onScan={(raw) => void onPlace(raw)}
          t={t}
        />
        <Button variant="outline" size="lg" className="mt-auto" onClick={() => setPlacing(null)}>
          {t("recv.guide.back")}
        </Button>
      </div>
    );
  }

  if (view !== "scan") {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <CloseList
          totes={totes}
          boxes={boxes}
          title={t(view === "finish" ? "recv.guide.closeFirst" : "recv.guide.closeWhich")}
          missing={(id) => missingUnits(requests, id)}
          onPick={closeTote}
          onBack={backToScan}
          t={t}
        />
      </div>
    );
  }

  const assigned = hint && boxes.find((b) => b.id === hint.boxId);
  // Вторая тара того же типа — только из-за другого назначения: тогда его и пишем.
  const sameKind = hint ? totes.filter((x) => x.kind === hint.kind) : [];
  const target = sameKind.some((x) => (x.target ?? "") !== (hint?.target ?? ""))
    ? hint?.target
    : undefined;
  const text = note && t(note.key, note.vars);
  const below = [assigned && formatBarcode(assigned.barcode), target].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-1 flex-col gap-4">
      {toteLabel && <NewToteLabel key={toteLabel} code={toteLabel} />}
      <div className="-my-2 flex justify-end">
        <StepMenu items={items} />
      </div>
      {!unit || !hint ? (
        <GuideHero
          above={text ?? undefined}
          big={t(full ? "recv.guide.allDone" : "recv.scan.label")}
          below={progress}
        />
      ) : needMark ? (
        <GuideHero
          above={text ?? undefined}
          big={t("recv.guide.scanMark")}
          below={t("recv.guide.markHint")}
        />
      ) : (
        <GuideHero
          above={text ?? t(assigned ? "recv.guide.putAndScan" : "recv.guide.takeEmpty")}
          big={t(`recv.guide.kind.${hint.kind}`)}
          below={below || undefined}
        />
      )}
      {typing && <ScanField label={t("recv.guide.menu.code")} onSubmit={onScan} />}
      {unit ? (
        <GuideProduct product={unit.product} note={unit.product.sku} />
      ) : (
        last && <GuideProduct product={last.product} note={t(`recv.guide.in.${last.kind}`)} />
      )}
      <div className="grid auto-cols-fr grid-flow-col gap-2 [&>button]:px-2">
        {unit && (
          <Button variant="outline" size="lg" onClick={drop}>
            {t("recv.guide.cancel")}
          </Button>
        )}
        {needMark ? (
          <Button
            variant="outline"
            size="lg"
            onClick={() => unit && show({ product: unit.product, mark: null })}
          >
            {t("recv.mark.none")}
          </Button>
        ) : (
          totes.length > 0 && (
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                clearSignal();
                setNote(null);
                setView("close");
              }}
            >
              {t("recv.guide.close")}
            </Button>
          )
        )}
        {!unit && full && (
          <Button size="lg" disabled={busy} onClick={finish}>
            {t("recv.bar.finish")}
          </Button>
        )}
      </div>
      {newCode && (
        <ProductDialog product={null} presetBarcode={newCode} onClose={() => setNewCode(null)} />
      )}
    </div>
  );
}
