import { useEffect, useState } from "react";
import { History, Keyboard, PackageCheck, TriangleAlert, Undo2 } from "lucide-react";
import { useEditor } from "@/lib/store";
import { workstationRepository } from "@/lib/data";
import {
  boxesHolding,
  cancelledInTote,
  heldInTote,
  explainScan,
  orderNumber,
  packSummary,
  pendingLabel,
  targetCode,
  toteOrders,
  packedForCancelled,
  toteShortage,
  type ItemScan,
  type ToteOrder,
} from "@/lib/packing";
import { findByCode } from "@/lib/barcode";
import type { PackSession } from "@/lib/types";
import { useT, type MsgKey } from "@/lib/i18n";
import { useLabelPrinter } from "@/lib/labelPrinter";
import { printByHand } from "@/lib/silentPrint";
import { beepNotes } from "@/lib/beep";
import { clearSignal, holdSignal, levelFor, signal } from "@/lib/scanSignal";
import { destinationMark } from "@/lib/destinationMark";
import { parseDeskCommand, type DeskCommand } from "@/lib/deskCommands";
import { takeScan } from "@/lib/stationScan";
import { useScannerInput } from "@/lib/useScannerInput";
import { allowedMarks, shiftMarkCode, shiftState } from "@/lib/workstation";
import { ScanField, type ScanStatus } from "@/components/fulfillment/ScanField";
import { Modal } from "@/components/fulfillment/Modal";
import { CodeTail, CodeText } from "@/components/fulfillment/CodeTail";
import { platformLabelRepository } from "@/lib/data/platformLabelRepository";
import { CommandCodes, type CommandCode } from "./CommandCodes";
import { DestinationChip } from "./DestinationChip";
import { DemoCodes, LastItemPanel, PackLabel } from "./PackPanels";
import { PackAction, PackFacts, PackLeft, PackName, PackPhoto } from "./PackView";
import { PlatformLabel } from "./PlatformLabel";
import { StepMenu, type StepMenuItem } from "./StepMenu";
import { shortId } from "./useNow";
import { useDemoHints } from "./useDemoHints";

/** Площадки, чей ярлык стол печатает сам (WB — после «собран» в поставке). */
const PLATFORM_LABEL = new Set(["ozon", "yandex-market", "wildberries"]);

export type PackResult = ReturnType<typeof packSummary> & { source: string; target: string };

type Feedback = {
  status: ScanStatus;
  key: MsgKey;
  /** Отсканированный товар: при ошибке крупно показываем его. */
  productId?: string;
  box?: string;
  order?: string;
} | null;

/**
 * Поштучный цикл упаковки за компьютером: в руках сканер, клавиатуры нет, мышь
 * — запасной путь (Кирилл 02.01.2027). Поля ввода на экране нет, сканер сам
 * решает, что пришло: товар, этикетка или код команды с монитора. Крупнее всего
 * — товар в руках, действие мельче, всё на одном экране без прокрутки.
 */
export function PackRun({
  session,
  onDone,
}: {
  session: PackSession;
  onDone: (r: PackResult) => void;
}) {
  const demoHints = useDemoHints();
  const t = useT();
  const printer = useLabelPrinter();
  const products = useEditor((s) => s.products);
  const requests = useEditor((s) => s.requests);
  const box = useEditor((s) => s.boxes.find((b) => b.id === session.sourceBoxId));
  const canBreak = useEditor((s) =>
    allowedMarks(shiftState(s.staffEvents, session.staffId, Date.now())).includes("break_start"),
  );
  const [feedback, setFeedback] = useState<Feedback>(null);
  /** Что случилось без ошибки (отменили, пересыпали): до следующего скана. */
  const [note, setNote] = useState<string | null>(null);
  const [showLast, setShowLast] = useState(false);
  const [typing, setTyping] = useState(false);
  const [closing, setClosing] = useState(false);
  // Недостача идёт к старшему, а не оформляется сама: сначала показываем, чего нет.
  const [handoff, setHandoff] = useState(false);
  // Брак — решение про учёт: переспрашиваем, ответ тоже кодом на экране.
  const [rejecting, setRejecting] = useState(false);

  const ok = (text: string | null = null, quiet = false) => {
    signal("ok", { quiet });
    setFeedback(null);
    setNote(text);
  };
  const flashError = (f: NonNullable<Feedback>) => {
    const level = levelFor(f.key);
    signal(level);
    setNote(null);
    setFeedback({ ...f, status: level });
  };

  // Заказ из нескольких штук собран не весь — долгий жёлтый, пока не наполнится.
  const partial = !!box && orderIncomplete(session, toteOrders(requests, box));
  useEffect(() => {
    holdSignal(partial ? "warn" : null);
    return () => holdSignal(null);
  }, [partial]);

  useScannerInput({
    onScan: (raw) => void onScan(raw),
    enabled: !!box && !typing && !handoff,
  });

  if (!box) return null;
  const cancelled = cancelledInTote(requests, box);
  // Заказ, ждущий вторую тару, остаётся в таре: не недостача (`heldInTote`).
  const held = heldInTote(requests, useEditor.getState().boxes, box);
  const kept = [...cancelled, ...held];
  const remaining = toteShortage(session, box, kept);
  const orders = toteOrders(requests, box);
  const orderNo = (id: string) => orderNumber(requests, id) ?? shortId(id);
  // Заказ отменили, пока тара на столе: его штуки нужно вынуть из короба.
  const pulled = packedForCancelled(session, cancelled).filter((u) => u.confirmedAt);
  const label = pendingLabel(session);
  const unit = session.units.find((u) => !u.confirmedAt);
  const orderLabel = !unit ? session.orderLabels.find((l) => !l.confirmedAt) : undefined;
  const summary = packSummary(session, box, kept);
  const allDone = !label && summary.shortage === 0;
  // Назначение короба отгрузки этой сессии: короб один на адрес (`targetCode`).
  const dest = orders.find((o) => o.target && targetCode(o.target) === session.targetCode)?.target;
  const productOf = (id: string) => products.find((p) => p.id === id);
  const nameOf = (id: string) => productOf(id)?.name ?? id;

  // --- команды: кодом с монитора, кнопкой или из меню «⋯» ---------------------

  const undo = async () => {
    const r = await workstationRepository.packUndo();
    if (!r.ok) return flashError({ status: "error", key: r.error });
    ok(t("ws.run.undone"));
  };
  // Перепечатка без подтверждения, но в журнал: старший видит дубли.
  const reprint = () => {
    if (label && printByHand(label)) void workstationRepository.packReprint(label);
  };
  const reject = async () => {
    setRejecting(false);
    if (!unit) return;
    const res = await workstationRepository.packReject();
    if (!res.ok) return flashError({ status: "error", key: res.error });
    ok(t("ws.run.rejected", { name: nameOf(unit.productId) }), true);
  };
  const askReject = () => {
    clearSignal();
    setFeedback(null);
    setRejecting(true);
  };

  const finish = async () => {
    const result: PackResult = { ...summary, source: box.barcode, target: session.targetCode };
    const res = await workstationRepository.packFinish();
    if (res.ok) onDone(result);
    else flashError({ status: "error", key: res.error });
  };
  // Закрытие короба поставки подтверждается сканом короба: упакованное не
  // уедет в чужой. У тары посылок короба нет — посылки идут на сортировку.
  const startClose = () => {
    if (!session.targetCode) return void finish();
    setFeedback(null);
    setClosing(true);
  };
  // Недостача: сначала старшему, потом закрытие.
  const close = () => (summary.shortage > 0 ? setHandoff(true) : startClose());

  /** Команда действует, только пока её код на экране: чужой шаг не трогает. */
  const command = (c: DeskCommand | "unknown") => {
    if (rejecting) {
      if (c === "yes") return void reject();
      if (c === "no") return setRejecting(false);
    } else if (closing) {
      if (c === "no") return setClosing(false);
    } else if (c === "undo" && session.units.length > 0) return void undo();
    else if (c === "print" && label) return reprint();
    else if (c === "defect" && unit) return askReject();
    else if (c === "done" && allDone) return close();
    flashError({ status: "warn", key: "ws.cmd.notNow" });
  };

  // --- скан -----------------------------------------------------------------

  const onScan = async (raw: string) => {
    const code = takeScan(raw);
    if (!code) return;
    setTyping(false);
    setShowLast(false);
    const cmd = parseDeskCommand(code);
    if (cmd) return command(cmd);
    if (rejecting) return flashError({ status: "warn", key: "ws.reject.answer" });
    const isTarget =
      !!session.targetCode && code.toUpperCase() === session.targetCode.toUpperCase();
    // Всё упаковано — скан короба закрывает его сам, без кнопки.
    if (isTarget && (closing || allDone)) return void finish();
    if (closing) {
      return flashError({ status: "error", key: "ws.chk.closeWrong", box: session.targetCode });
    }
    // Вторая тара заказа: пересыпать её в эту (`toteMerge.ts`).
    const other = findByCode(useEditor.getState().boxes, code);
    if (other && other.id !== box.id && !label) {
      const res = await workstationRepository.packMerge(code);
      if (!res.ok) return flashError({ status: "error", key: res.error, box: other.barcode });
      return ok(t("ws.merge.done", { box: other.barcode }));
    }
    const mistake = explainScan(session, box, products, code);
    if (mistake) {
      // Не та этикетка — ошибка упаковщика: в счётчик «Ошибки».
      if (mistake.startsWith("label_")) void workstationRepository.packLabelMistake(code);
      return flashError({ status: "error", key: `ws.chk.${mistake}` });
    }
    if (label) {
      const res = await workstationRepository.packLabel(code);
      if (res.ok) {
        // Свой звук назначения: на слух ясно, в какой короб класть.
        if (dest) beepNotes(destinationMark(dest).notes);
        return ok(null, !!dest);
      }
      // Не этикетка, а товар — значит, этикетку ещё не наклеили.
      const item = await workstationRepository.packItem(code);
      return flashError({
        status: "error",
        key:
          item.ok && item.data.kind === "label_pending" ? "ws.run.label_pending" : "ws.label.wrong",
      });
    }
    const res = await workstationRepository.packItem(code);
    if (!res.ok) return flashError({ status: "error", key: res.error });
    if (res.data.kind === "not_in_tote") {
      const where = boxesHolding(useEditor.getState().boxes, res.data.productId, box.id);
      return flashError({
        status: "error",
        key: where.length ? "ws.run.not_in_tote" : "ws.run.not_in_toteNowhere",
        productId: res.data.productId,
        box: where.slice(0, 3).join(", ") + (where.length > 3 ? " …" : ""),
      });
    }
    const fb = feedbackFor(res.data);
    if (fb) return flashError(fb);
    ok();
  };

  // --- экран ----------------------------------------------------------------

  const order = unit?.orderId ? orders.find((o) => o.id === unit.orderId) : undefined;
  const wholeOrder = orderLabel && orders.find((o) => o.id === orderLabel.orderId);
  const sourceOf = (o: ToteOrder | undefined) =>
    o?.external
      ? requests.find((x) => o.requestIds.includes(x.id) && x.source && x.externalId)
      : undefined;
  // Заявка площадки, чей ярлык нужен посылке: у заказа из одной штуки
  // посылка — эта штука, у большего — когда печатается этикетка заказа.
  const parcelOf = (o: ToteOrder | undefined) => {
    if (!platformLabelRepository.available()) return null;
    const r = sourceOf(o);
    return r?.source && PLATFORM_LABEL.has(r.source) ? { requestId: r.id, source: r.source } : null;
  };
  const parcel = parcelOf(order?.units === 1 ? order : wholeOrder);

  const missing = [...remaining].filter(([, n]) => n > 0);
  const tone =
    feedback?.status === "error" ? "error" : feedback?.status === "warn" ? "warn" : undefined;
  const wrong = feedback?.productId ? productOf(feedback.productId) : undefined;
  // Товар крупно: в руках, а если взяли не тот — он.
  const shown = wrong ?? (unit && productOf(unit.productId));
  const actionText = feedback
    ? t(feedback.key, {
        box: feedback.box ?? "",
        id: feedback.order ? shortId(feedback.order) : "",
      })
    : rejecting
      ? t("ws.reject.body", { box: box.barcode })
      : closing
        ? t("ws.chk.closeBody", { box: session.targetCode })
        : label
          ? t(unit ? "ws.idle.label" : "ws.run.orderLabelHint")
          : allDone
            ? t(session.targetCode ? "ws.idle.close" : "ws.run.allDoneHint")
            : t("ws.idle.item");

  const facts = [
    { label: t("ws.run.from"), value: <CodeTail code={box.barcode} /> },
    ...(session.targetCode
      ? [{ label: t("ws.run.outTote"), value: <CodeTail code={session.targetCode} /> }]
      : []),
    ...(order ? [{ label: t("ws.run.order"), value: orderNo(order.id) }] : []),
    {
      label: t("ws.run.packed"),
      value: t("ws.run.unitOf", {
        i: summary.packed,
        n: summary.packed + summary.shortage + (unit ? 1 : 0),
      }),
    },
  ];

  const undoCode: CommandCode = {
    code: "undo",
    label: t("ws.run.undoLast"),
    onSelect: () => void undo(),
  };
  const back: CommandCode = {
    code: "no",
    label: t(rejecting ? "ws.reject.no" : "ws.chk.closeCancel"),
    onSelect: () => (rejecting ? setRejecting(false) : setClosing(false)),
  };
  const commands: CommandCode[] = rejecting
    ? [back, { code: "yes", label: t("ws.reject.yes"), onSelect: () => void reject() }]
    : closing
      ? [back]
      : label
        ? [
            {
              code: "print",
              label: t(printer.autoPrint ? "ws.run.reprint" : "ws.run.print"),
              onSelect: reprint,
            },
            ...(unit
              ? [{ code: "defect" as const, label: t("ws.run.defect"), onSelect: askReject }]
              : []),
          ]
        : [
            ...(allDone && !session.targetCode
              ? [{ code: "done" as const, label: t("ws.run.finish"), onSelect: close }]
              : []),
            ...(session.units.length > 0 ? [undoCode] : []),
            ...(canBreak && !(allDone && !session.targetCode)
              ? [
                  {
                    code: { raw: shiftMarkCode("break_start") },
                    label: t("ws.mark.break_start"),
                    onSelect: () => void takeScan(shiftMarkCode("break_start")),
                  },
                ]
              : []),
          ];

  const menu: StepMenuItem[] = [
    {
      key: "code",
      label: t("recv.guide.menu.code"),
      icon: <Keyboard />,
      onSelect: () => setTyping((v) => !v),
    },
    ...(label
      ? [
          {
            key: "undo",
            label: t("ws.run.undoLast"),
            icon: <Undo2 />,
            onSelect: () => void undo(),
          },
        ]
      : []),
    {
      key: "last",
      label: t(showLast ? "ws.run.lastHide" : "ws.run.last"),
      icon: <History />,
      onSelect: () => setShowLast((v) => !v),
    },
    ...(!label && !rejecting && !closing
      ? [
          {
            key: "finish",
            label:
              summary.shortage > 0
                ? t("ws.run.finishShort", { n: summary.shortage })
                : t("ws.run.finish"),
            icon: <PackageCheck />,
            onSelect: close,
          },
        ]
      : []),
  ];

  const big = (title: string) => (
    <p className="text-balance text-3xl font-semibold leading-tight tracking-tight md:text-5xl">
      {title}
    </p>
  );

  return (
    <div className="flex min-h-full flex-1 flex-col gap-4">
      <StepMenu items={menu} />
      <div className="grid flex-1 gap-6 md:grid-cols-2 lg:gap-11">
        <div className="flex items-center justify-center">
          {shown ? (
            <PackPhoto
              key={shown.id}
              product={shown}
              className="ws-in w-full max-w-[min(37.5rem,100dvh-11rem)] rounded-[1.25rem] max-md:max-w-56"
            />
          ) : orderLabel || closing || allDone ? (
            <span className="grid aspect-square w-full max-w-[min(37.5rem,100dvh-11rem)] place-items-center rounded-[1.25rem] bg-muted text-muted-foreground max-md:max-w-56">
              <PackageCheck className="size-1/4" strokeWidth={1.25} />
            </span>
          ) : (
            <PackLeft
              tote={box.barcode}
              rows={missing.map(([id, n]) => ({ id, n, product: productOf(id) }))}
            />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-1 flex-col justify-center gap-5">
            {rejecting && <p className="text-xl font-semibold">{t("ws.reject.title")}</p>}
            {shown ? (
              <PackName product={shown} />
            ) : orderLabel ? (
              big(t("ws.run.orderLabel", { id: orderNo(orderLabel.orderId) }))
            ) : closing || allDone ? (
              big(session.targetCode || t("ws.run.allDone"))
            ) : null}
            {note && <p className="text-lg font-medium">{note}</p>}
            <PackAction text={actionText} tone={tone} />
            {dest && !rejecting && <DestinationChip destination={dest} className="self-start" />}
            <PackFacts items={facts} />
            {label && !rejecting && (
              <PackLabel
                key={label}
                code={label}
                lines={
                  unit
                    ? [
                        nameOf(unit.productId),
                        productOf(unit.productId)?.sku ?? "",
                        ...(order ? [t("ws.run.forOrder", { id: orderNo(order.id) })] : []),
                      ]
                    : [
                        t("ws.run.forOrder", { id: orderNo(orderLabel!.orderId) }),
                        t("ws.run.labelUnits", { n: wholeOrder?.units ?? 0 }),
                      ]
                }
              />
            )}
            {parcel && !rejecting && <PlatformLabel key={parcel.requestId} {...parcel} />}
            {/* Заказ, ждущий вторую тару: где остальное — сразу видно. */}
            {!label &&
              held.slice(0, 2).map((h) => (
                <p key={h.id} className="self-start text-sm warn-chip">
                  <CodeText
                    text={
                      h.rest.length
                        ? t("ws.run.heldRow", { id: orderNo(h.id), box: h.rest.join(", ") })
                        : t("ws.run.heldRowPicking", { id: orderNo(h.id) })
                    }
                  />
                </p>
              ))}
            {pulled.length > 0 && (
              <div role="alert" className="flex items-start gap-2 rounded-xl bg-destructive/10 p-4">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
                <p className="text-sm">
                  <span className="font-semibold">
                    {t("ws.run.cancelledPacked", {
                      id: orderNo(pulled[0].orderId!),
                      n: pulled.length,
                    })}
                  </span>{" "}
                  {t("ws.run.cancelledPackedHint", { box: box.barcode })}
                </p>
              </div>
            )}
            {showLast && <LastItemPanel session={session} />}
            {typing && (
              <ScanField label={t("recv.guide.menu.code")} onSubmit={(raw) => void onScan(raw)} />
            )}
          </div>
          <CommandCodes items={commands} />
        </div>
      </div>

      {demoHints && !rejecting && (
        <DemoCodes
          codes={
            closing || (allDone && session.targetCode)
              ? [{ code: session.targetCode, hint: t("ws.demo.target") }]
              : label
                ? [{ code: label, hint: t("ws.demo.label") }]
                : missing.map(([id]) => ({
                    code: productOf(id)?.barcode ?? id,
                    hint: nameOf(id),
                  }))
          }
          onScan={(c) => void onScan(c)}
        />
      )}

      {handoff && (
        <Modal
          title={t("ws.handoff.title")}
          icon={<TriangleAlert className="size-4 text-muted-foreground" />}
          submitLabel={t("ws.handoff.confirm")}
          onClose={() => setHandoff(false)}
          onSubmit={() => {
            setHandoff(false);
            startClose();
          }}
        >
          <p className="text-sm">{t("ws.handoff.body", { box: box.barcode })}</p>
          <ul className="flex flex-col gap-1 text-base font-medium">
            {missing.map(([id, n]) => (
              <li key={id}>{t("ws.handoff.line", { name: nameOf(id), n })}</li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function feedbackFor(r: ItemScan): Feedback {
  // Удачный скан говорит сам за себя: товар крупно и этикетка рядом.
  if (r.kind === "ok") return null;
  if (r.kind === "not_in_tote" || r.kind === "extra")
    return { status: "error", key: `ws.run.${r.kind}`, productId: r.productId };
  if (r.kind === "held")
    return {
      status: "warn",
      key: r.picking && !r.rest.length ? "ws.run.heldPicking" : "ws.run.held",
      productId: r.productId,
      box: r.rest.join(", "),
    };
  if (r.kind === "cancelled")
    return {
      status: "error",
      key: "ws.run.cancelled",
      productId: r.productId,
      order: r.orderId,
    };
  return { status: "error", key: `ws.run.${r.kind}` };
}

/** Последний упакованный заказ ещё не полон: часть его штук впереди. */
function orderIncomplete(session: PackSession, orders: ReturnType<typeof toteOrders>): boolean {
  const last = session.units.filter((u) => u.confirmedAt).at(-1);
  const order = last?.orderId ? orders.find((o) => o.id === last.orderId) : undefined;
  if (!order) return false;
  return session.units.filter((u) => u.orderId === order.id && u.confirmedAt).length < order.units;
}
