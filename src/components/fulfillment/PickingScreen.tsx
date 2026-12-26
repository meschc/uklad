import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  MapPin,
  Package,
  ScanLine,
  Undo2,
  Ban,
  SearchX,
} from "lucide-react";
import { useEditor } from "@/lib/store";
import { levelFor, signal } from "@/lib/scanSignal";
import { workstationRepository } from "@/lib/data/workstationRepository";
import { addressKey, formatAddress, parseAddress } from "@/lib/address";
import { stockAt, stockByProduct } from "@/lib/fulfillment";
import { findByCode, matchesProductCode, parseHonestSignMock } from "@/lib/barcode";
import type { Box, CellAddress, FulfillmentRequest, Product } from "@/lib/types";
import { useT, type MsgKey, type TFunc } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { eyebrow } from "@/components/ui/eyebrow";
import { card } from "@/components/ui/card";
import { ScreenShell, EmptyState } from "./ScreenShell";
import { ScanField, type ScanStatus } from "./ScanField";
import { pickToteProblem, type PickToteProblem } from "@/lib/packing";
import { useDemoHints } from "@/components/workstation/useDemoHints";
import { FieldError, FormError } from "@/components/ui/field";
import { lastPick } from "@/lib/pickUndo";
import { pickableBoxes } from "@/lib/inventory";
import { PickUndoPanel } from "./PickUndoPanel";
import { CodeTail, CodeText } from "./CodeTail";
import { dateLocale } from "@/lib/dateLocale";

/**
 * Экран «Сборка» (п.8) — зеркало приёмки по духу, но с обратной строгостью:
 * здесь считается КАЖДАЯ единица, потому что на кону точная отгрузка по
 * конкретной заявке продавца, а не сверка партии в целом. Ручной ввод числа
 * этот шаг не заменяет.
 *
 * Момент смены статуса: заявка переходит в «в работе» в тот момент, когда
 * сборщик открывает её здесь (`startPicking`). До этого физически никто ничего
 * не делает, и список «Задания» показывает честную картину.
 */

type Step = "queue" | "tote" | "place" | "items";

const TOTE_ERROR: Record<PickToteProblem, MsgKey> = {
  tote_placed: "pick.tote.placed",
  tote_sealed: "pick.tote.sealed",
  tote_busy: "pick.tote.busy",
  tote_other_seller: "pick.tote.otherSeller",
  tote_other_target: "pick.tote.otherTarget",
  tote_started: "pick.tote.started",
};

/**
 * `autoStart` — режим стола: вместо очереди из всех заявок сборщику выпадает
 * одно задание, следующее по порядку. Список не нужен: товар выбирают не
 * глазами, а идут туда, куда сказала система.
 */
export function PickingScreen({ autoStart = false }: { autoStart?: boolean } = {}) {
  const t = useT();
  const requests = useEditor((s) => s.requests);
  const products = useEditor((s) => s.products);
  const warehouse = useEditor((s) => s.warehouse);
  const placements = useEditor((s) => s.placements);
  const boxes = useEditor((s) => s.boxes);
  const startPicking = useEditor((s) => s.startPicking);
  const goToView = useEditor((s) => s.goToView);
  const createBox = useEditor((s) => s.createBox);
  const demoHints = useDemoHints();
  const staffId = useEditor((s) => s.stationSession?.staffId);
  const staffEvents = useEditor((s) => s.staffEvents);
  // Отмена скана (`pickUndo.ts`): какой скан отменяем сейчас и какая заявка
  // только что закрылась сама — её последний скан тоже можно отменить.
  const [undoId, setUndoId] = useState<string | null>(null);
  // Брак на сборке — та же отмена скана, но штука уходит в карантин.
  const [defect, setDefect] = useState(false);
  const [recentId, setRecentId] = useState<string | null>(null);
  // Тара сборки живёт между заявками: сборщик идёт с одной тарой, пока она
  // подходит (тот же продавец и назначение).
  const [toteId, setToteId] = useState<string | null>(null);

  const [step, setStep] = useState<Step>("queue");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [addr, setAddr] = useState<CellAddress | null>(null);
  const [scan, setScan] = useState<{ status: ScanStatus; msg?: string }>({
    status: "idle",
  });
  const [confirmPartial, setConfirmPartial] = useState(false);
  // Уже посчитанные уникальные единицы (серийники «Честного знака»): повторный
  // скан той же коробочки — самая частая ошибка сборщика, и она обязана быть
  // видимой, а не тихо увеличивать счётчик (п.21).
  const [seenSerials, setSeenSerials] = useState<Set<string>>(new Set());

  const disputes = useEditor((s) => s.disputes);
  // Куда вести сборщика — только туда, откуда можно взять (`pickableBoxes`).
  const stock = useMemo(
    () => stockByProduct(placements, pickableBoxes(boxes, disputes ?? [])),
    [placements, boxes, disputes],
  );

  const [skipped, setSkipped] = useState<string[]>([]);
  const queue = requests.filter((r) => r.status === "new" || r.status === "in_progress");
  // Начатое — первым: заявку, которую бросили на полпути, надо закончить.
  // Дальше — по сроку отгрузки (у заказа площадки он есть), без срока — в конце.
  const upcoming = [...queue]
    .filter((r) => !skipped.includes(r.id))
    .sort(
      (a, b) =>
        Number(b.status === "in_progress") - Number(a.status === "in_progress") ||
        (a.truckDate ?? Infinity) - (b.truckDate ?? Infinity),
    );
  const next = upcoming[0] ?? queue[0];
  const active = requests.find((r) => r.id === activeId) ?? null;
  const product = active ? products.find((p) => p.id === active.productId) : undefined;
  const picked = active?.pickedQty ?? 0;
  const undoFor =
    active ?? (step === "queue" ? requests.find((r) => r.id === recentId) : undefined);
  const undoable = staffId && undoFor ? lastPick(staffEvents, undoFor.id, staffId) : undefined;

  const fail = (key: MsgKey, vars?: Record<string, string | number>) => {
    const level = levelFor(key);
    signal(level);
    setScan({ status: level, msg: t(key, vars) });
  };
  const ok = (key: MsgKey, vars?: Record<string, string | number>) => {
    signal("ok");
    setScan({ status: "ok", msg: t(key, vars) });
  };

  const toteFor = (r: FulfillmentRequest, id: string | null) => {
    const box = id ? boxes.find((b) => b.id === id) : undefined;
    if (!box) return { box: undefined, problem: null };
    return { box, problem: pickToteProblem({ tote: box, request: r, requests, products }) };
  };
  const tote = toteId ? boxes.find((b) => b.id === toteId) : undefined;

  // Отказ по таре. Начатой заявке называем её тару: сборщик идёт за ней, а не
  // берёт третью. Тары нет (потеряли, данные битые) — только старший.
  const toteFail = (r: FulfillmentRequest, problem: PickToteProblem) => {
    if (problem !== "tote_started") return fail(TOTE_ERROR[problem]);
    const code = boxes.find((b) => b.id === r.toteId)?.barcode;
    return code ? fail("pick.tote.started", { code }) : fail("pick.tote.startedLost");
  };

  const open = (r: FulfillmentRequest) => {
    startPicking(r.id);
    setActiveId(r.id);
    setAddr(null);
    setScan({ status: "idle" });
    setSeenSerials(new Set());
    // Начатая заявка продолжается в своей таре. Прежняя тара не подходит
    // этой заявке — просим другую, сказав почему.
    const want = (r.pickedQty ?? 0) > 0 && r.toteId ? r.toteId : toteId;
    const { box, problem } = toteFor(r, want);
    if (box && !problem) setToteId(want);
    if (box && problem) {
      setToteId(null);
      toteFail(r, problem);
    }
    if (!box && (r.pickedQty ?? 0) > 0) toteFail(r, "tote_started");
    setStep(box && !problem ? "place" : "tote");
  };

  const takeTote = (box: Box) => {
    if (!active) return;
    const problem = pickToteProblem({ tote: box, request: active, requests, products });
    if (problem) return toteFail(active, problem);
    setToteId(box.id);
    ok("pick.tote.ok", { code: box.barcode });
    setStep(addr ? "items" : "place");
  };

  const onScanTote = (raw: string) => {
    const box = findByCode(boxes, raw);
    if (!box) return fail("pick.tote.unknown");
    takeTote(box);
  };

  const backToQueue = () => {
    setActiveId(null);
    setAddr(null);
    setScan({ status: "idle" });
    setSeenSerials(new Set());
    setStep("queue");
  };

  // --- 8.2 скан места: ярлык ячейки ИЛИ штрихкод самой коробки ---------------

  const onScanPlace = (raw: string) => {
    if (!active) return;
    const box = findByCode(boxes, raw);
    const parsed = box?.address ?? parseAddress(warehouse, raw);
    if (!parsed) {
      fail("pick.place.unknown");
      return;
    }
    // Проверяем, что по данным здесь действительно лежит нужный товар.
    if (!stockAt(stock, active.productId, parsed)) {
      const where = stock.get(active.productId)?.locations[0];
      fail(
        where ? "pick.place.wrongWithHint" : "pick.place.wrong",
        where ? { addr: formatAddress(warehouse, where.addr) ?? "" } : undefined,
      );
      return;
    }
    setAddr(parsed);
    ok("pick.place.ok", { addr: formatAddress(warehouse, parsed) ?? "" });
    setStep("items");
  };

  // --- 8.3 поштучный скан товара --------------------------------------------

  const onScanItem = async (raw: string) => {
    if (!active || !addr || !product) return;
    const mark = parseHonestSignMock(raw);
    // Код в ответе — целиком, хвост выделен (`CodeText`): сборщик сверяет
    // экран с этикеткой в руке.
    const code = mark.raw;
    const matches =
      matchesProductCode(product, raw) ||
      (mark.marked && mark.gtin.endsWith(product.barcode.slice(1)));
    if (!matches) {
      fail("pick.item.wrong", { sku: product.sku, code });
      return;
    }
    // Маркированная единица уникальна — второй скан того же серийника это не
    // «ещё одна штука», а промах мимо коробки. Обычный штрихкод (EAN) у всех
    // штук одного товара один и тот же: его повтор — следующая штука.
    if (mark.marked) {
      if (seenSerials.has(mark.serial)) {
        fail("pick.item.duplicate", { code });
        return;
      }
      setSeenSerials((prev) => new Set(prev).add(mark.serial));
    }
    const before = active.pickedQty ?? 0;
    const res = await workstationRepository.pickUnit(
      active.id,
      active.productId,
      addr,
      toteId ?? undefined,
    );
    const now = res.ok ? res.data : before;
    if (now === before) {
      fail("pick.item.empty");
      return;
    }
    if (now >= active.qty) {
      // 8.4 — собрано ровно запрошенное: заявка закрывается сама.
      void workstationRepository.pickDone(active.id, false);
      setRecentId(active.id);
      ok("pick.item.completed", { n: now, code });
      setStep("queue");
      setActiveId(null);
      setAddr(null);
      return;
    }
    ok("pick.item.counted", { n: now, total: active.qty, code });
  };

  const afterUndo = (left: number, total: number) => {
    setUndoId(null);
    ok(defect ? "pick.defect.done" : "pick.undo.done", { n: left, total });
    // Отменили скан уже закрытой заявки — она снова собирается: продолжаем её.
    if (!active && recentId) {
      const r = useEditor.getState().requests.find((x) => x.id === recentId);
      setRecentId(null);
      if (r) {
        open(r);
        signal("ok");
        setScan({
          status: "ok",
          msg: t(defect ? "pick.defect.done" : "pick.undo.done", { n: left, total }),
        });
      }
    }
  };

  // «Нет на месте»: короб — старшему на пересчёт, сборщик — в другую ячейку.
  const onMissing = async () => {
    if (!active || !addr) return;
    const here = stock
      .get(active.productId)
      ?.locations.find((l) => l.boxId && addressKey(l.addr) === addressKey(addr));
    const res = await workstationRepository.pickMissing(active.id, active.productId, addr);
    if (!res.ok) return fail(res.error);
    const st = useEditor.getState();
    const left = stockByProduct(st.placements, pickableBoxes(st.boxes, st.disputes ?? [])).get(
      active.productId,
    )?.locations.length;
    signal("ok");
    setScan({
      status: "ok",
      msg: t(left ? "pick.missing.done" : "pick.missing.none", { box: here?.boxBarcode ?? "" }),
    });
    setAddr(null);
    setStep("place");
  };

  const undoButton = undoable && (
    // На ТСД — под палец (40 px), на столе — как остальные кнопки (32 px).
    <div className="flex flex-wrap gap-2 self-start">
      <Button
        variant="outline"
        className="h-10 sm:h-8"
        onClick={() => {
          setDefect(false);
          setUndoId(undoable.id);
        }}
      >
        <Undo2 className="size-3.5" />
        {t("pick.undo.start")}
      </Button>
      <Button
        variant="outline"
        className="h-10 sm:h-8"
        onClick={() => {
          setDefect(true);
          setUndoId(undoable.id);
        }}
      >
        <Ban className="size-3.5" />
        {t("pick.defect.start")}
      </Button>
    </div>
  );

  // --- рендер ----------------------------------------------------------------

  return (
    <ScreenShell
      title={t("pick.title")}
      subtitle={t("pick.subtitle")}
      actions={
        step !== "queue" && (
          <Button size="sm" variant="ghost" onClick={backToQueue}>
            <ArrowLeft className="size-3.5" />
            {t("pick.backToQueue")}
          </Button>
        )
      }
    >
      {scan.msg && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
            scan.status === "ok"
              ? "border-success/40 bg-success/10 text-success"
              : "border-destructive/40 bg-destructive/10 text-destructive",
          )}
          role="status"
        >
          {scan.status === "ok" ? (
            <Check className="size-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="size-3.5 shrink-0" />
          )}
          <CodeText text={scan.msg} />
        </div>
      )}

      {undoId && staffId && (
        <PickUndoPanel
          pickId={undoId}
          staffId={staffId}
          onClose={() => setUndoId(null)}
          onDone={afterUndo}
          defect={defect}
        />
      )}

      {step === "queue" && undoButton}

      {step === "queue" && autoStart && next && (
        <NextTask
          request={next}
          left={queue.length - 1}
          have={stock.get(next.productId)?.qty ?? 0}
          product={products.find((p) => p.id === next.productId)}
          where={(stock.get(next.productId)?.locations ?? [])
            .slice(0, 3)
            .map((l) => formatAddress(warehouse, l.addr) ?? "")
            .filter(Boolean)}
          onStart={() => open(next)}
          onSkip={
            queue.length > 1
              ? () => setSkipped((v) => (upcoming.length > 1 ? [...v, next.id] : []))
              : undefined
          }
          t={t}
        />
      )}

      {step === "queue" && !(autoStart && next) && (
        <>
          {queue.length === 0 ? (
            <EmptyState
              icon={<ScanLine className="size-5" />}
              title={t("pick.emptyTitle")}
              body={t("pick.emptyBody")}
              action={
                <Button size="sm" variant="outline" onClick={() => goToView("tasks")}>
                  {t("pick.toTasks")}
                </Button>
              }
            />
          ) : (
            <div className="flex flex-col gap-2">
              {queue.map((r) => {
                const p = products.find((x) => x.id === r.productId);
                const have = stock.get(r.productId)?.qty ?? 0;
                return (
                  <button
                    key={r.id}
                    onClick={() => open(r)}
                    className={card({
                      pad: "md",
                      className:
                        "flex items-center justify-between gap-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/40",
                    })}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-sm font-bold">{p?.sku ?? "—"}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {p?.name} ·{" "}
                        {r.truckDate
                          ? t("pick.shipDate", {
                              d: new Date(r.truckDate).toLocaleDateString(dateLocale(t.lang)),
                            })
                          : t("pick.noShipDate")}
                        {r.note ? ` · ${r.note}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold tabular-nums">
                        {r.pickedQty ? `${r.pickedQty}/` : ""}
                        {r.qty}
                      </p>
                      <p
                        className={cn(
                          "text-xs",
                          have < r.qty ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {t("tasks.inStock", { n: have })}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {step !== "queue" && active && product && (
        <div className="flex flex-col gap-4">
          <RequestHeader
            name={product.name}
            sku={product.sku}
            image={product.imageUrl}
            picked={picked}
            total={active.qty}
            addr={addr ? (formatAddress(warehouse, addr) ?? undefined) : undefined}
            t={t}
          />

          {step === "tote" && (
            <>
              <ScanField
                label={t("pick.tote.label")}
                hint={t("pick.tote.hint")}
                placeholder="UK-BOX-…"
                status={scan.status}
                minLength={3}
                onSubmit={onScanTote}
              />
              {demoHints && (
                <Button size="sm" variant="outline" onClick={() => takeTote(createBox())}>
                  {t("pick.tote.demoNew")}
                </Button>
              )}
            </>
          )}

          {step !== "tote" && tote && (
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                <CodeText text={t("pick.tote.current", { code: tote.barcode })} />
              </span>
              <Button size="sm" variant="ghost" onClick={() => setStep("tote")}>
                {t("pick.tote.change")}
              </Button>
            </div>
          )}

          {step === "place" && (
            <>
              <ScanField
                label={t("pick.place.label")}
                hint={t("pick.place.hint")}
                status={scan.status}
                minLength={3}
                onSubmit={onScanPlace}
              />
              <SuggestedPlaces
                locations={stock.get(active.productId)?.locations ?? []}
                onPick={(a) => {
                  setAddr(a);
                  ok("pick.place.ok", { addr: formatAddress(warehouse, a) ?? "" });
                  setStep("items");
                }}
                t={t}
              />
            </>
          )}

          {step === "items" && (
            <>
              <ScanField label={t("pick.item.label")} status={scan.status} onSubmit={onScanItem} />
              {/* 8.4 — не тупик: если физически не хватает, есть явный выход. */}
              {confirmPartial ? (
                <div className="hazard-stripes flex flex-col gap-2 rounded-lg border border-warning-fill/70 bg-warning-fill/15 p-3">
                  <p className="text-xs font-semibold">
                    {t("pick.partial.confirm", {
                      picked,
                      total: active.qty,
                    })}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        void workstationRepository.pickDone(active.id, true);
                        setConfirmPartial(false);
                        backToQueue();
                      }}
                    >
                      <CheckCircle2 className="size-3.5" />
                      {t("pick.partial.yes")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmPartial(false)}>
                      {t("common.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setConfirmPartial(true)}>
                    {t("pick.partial.start")}
                  </Button>
                  <Button variant="outline" onClick={() => void onMissing()}>
                    <SearchX className="size-3.5" />
                    {t("pick.missing.start")}
                  </Button>
                </div>
              )}
            </>
          )}
          {step !== "tote" && undoButton}
        </div>
      )}
    </ScreenShell>
  );
}

/** Следующее задание сборщика: что взять, сколько и где оно лежит. */
function NextTask({
  request,
  product,
  left,
  have,
  where,
  onStart,
  onSkip,
  t,
}: {
  request: FulfillmentRequest;
  product?: Product;
  left: number;
  have: number;
  where: string[];
  onStart: () => void;
  onSkip?: () => void;
  t: TFunc;
}) {
  return (
    <div className={card({ className: "flex flex-col gap-4" })}>
      <div className="flex items-start gap-4">
        {product?.imageUrl ? (
          <img src={product.imageUrl} alt="" className="size-24 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="flex size-24 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Package className="size-10" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-mono text-base text-muted-foreground">{product?.sku ?? "—"}</p>
          <p className="text-2xl font-semibold leading-tight tracking-tight">
            {product?.name ?? "—"}
          </p>
          <p className="mt-2 text-xl font-semibold tabular-nums">
            {t("pick.next.qty", { n: request.qty - (request.pickedQty ?? 0) })}
          </p>
          {where.length > 0 ? (
            <p className="mt-1 inline-flex items-center gap-1 text-sm text-primary">
              <MapPin className="size-3.5" />
              {where.join(" · ")}
            </p>
          ) : (
            <FormError className="mt-1">{t("pick.noStock")}</FormError>
          )}
          {have < request.qty && where.length > 0 && (
            <FieldError>{t("tasks.inStock", { n: have })}</FieldError>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" onClick={onStart}>
          {t("pick.next.start")}
        </Button>
        {onSkip && (
          <Button variant="ghost" onClick={onSkip}>
            {t("pick.next.skip")}
          </Button>
        )}
        {left > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">
            {t("pick.next.left", { n: left })}
          </span>
        )}
      </div>
    </div>
  );
}

function RequestHeader({
  name,
  sku,
  image,
  picked,
  total,
  addr,
  t,
}: {
  name: string;
  sku: string;
  image?: string;
  picked: number;
  total: number;
  addr?: string;
  t: TFunc;
}) {
  const pct = total ? Math.round((picked / total) * 100) : 0;
  return (
    <div className={card()}>
      <div className="flex items-start gap-3">
        {/* Фото — тут, где штуку сверяют с товаром в руке: похожие артикулы
            путают по номеру, а по картинке — нет. */}
        {image && <img src={image} alt="" className="size-16 shrink-0 rounded-lg object-cover" />}
        <div className="min-w-0 flex-1">
          {/* Собирают по артикулу, а не по названию — он и главный (п.23). */}
          <p className="font-mono text-lg font-bold tracking-tight">{sku}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{name}</p>
          {addr && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-primary">
              <MapPin className="size-3" />
              {addr}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-bold tabular-nums">
            {picked}
            <span className="text-base font-medium text-muted-foreground">/{total}</span>
          </p>
          <p className="text-xs text-muted-foreground">{t("pick.counted")}</p>
        </div>
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** Подсказка «где лежит»: сканировать удобнее, но идти надо в правильный ряд. */
function SuggestedPlaces({
  locations,
  onPick,
  t,
}: {
  locations: { addr: CellAddress; qty: number; boxBarcode?: string }[];
  onPick: (addr: CellAddress) => void;
  t: TFunc;
}) {
  const warehouse = useEditor((s) => s.warehouse);
  if (!locations.length) {
    return <FieldError>{t("pick.noStock")}</FieldError>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className={eyebrow()}>{t("pick.where")}</span>
      <div className="flex flex-wrap gap-1.5">
        {locations.map((l) => (
          <button
            key={addressKey(l.addr) + (l.boxBarcode ?? "")}
            onClick={() => onPick(l.addr)}
            className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs transition-colors hover:border-primary/40 hover:bg-accent"
          >
            <MapPin className="size-3 text-muted-foreground" />
            <span className="font-mono">{formatAddress(warehouse, l.addr)}</span>
            <span className="tabular-nums text-muted-foreground">× {l.qty}</span>
            {l.boxBarcode && (
              <CodeTail code={l.boxBarcode} className="text-2xs text-muted-foreground" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
