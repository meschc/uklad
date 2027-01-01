import { useLayoutEffect, useMemo, useState } from "react";
import { ArrowLeft, MoveRight, PackageCheck, Truck, Undo2 } from "lucide-react";
import { useEditor } from "@/lib/store";
import { handOverReceiving } from "@/lib/receiving";
import { dockSplit, holdsOrders, isDockTote } from "@/lib/crossDock";
import { overReceived } from "@/lib/disputes";
import { lastReceipt } from "@/lib/recvUndo";
import { levelFor, signal } from "@/lib/scanSignal";
import { fulfillmentRepository, type Result } from "@/lib/data";
import { addressKey, formatAddress, parseAddress } from "@/lib/address";
import { buildOccupancy, occupantsAt } from "@/lib/placement";
import { findByCode, findProduct, codeForNewProduct, toteByCode } from "@/lib/barcode";
import type { CellAddress, Discrepancy, ExpectedShipment, ReceivingProgress } from "@/lib/types";
import { useT, type MsgKey } from "@/lib/i18n";
import { sealedUnits } from "@/lib/cargo";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { ProductDialog } from "@/components/table/ProductDialog";
import { ScreenShell } from "./ScreenShell";
import { type ScanStatus } from "./ScanField";
import { ToteMove } from "./ToteMove";
import { ShipmentPicker } from "./ShipmentPicker";
import { mayDecideGoods } from "@/lib/docFlow";
import { DiscrepancyAlert } from "./DiscrepancyAlert";
import { BoxStep } from "./receiving/BoxStep";
import { CargoStep } from "./receiving/CargoStep";
import { SealedList } from "./receiving/SealedList";
import { PalletStep } from "./receiving/PalletStep";
import { PlaceStep } from "./receiving/PlaceStep";
import { NewToteLabel } from "./receiving/NewToteLabel";
import { ProductStep } from "./receiving/ProductStep";
import { QtyStep } from "./receiving/QtyStep";
import { MarkStep } from "./receiving/MarkStep";
import { ScanStatusLine } from "./receiving/ScanStatusLine";
import { ShipmentBar } from "./receiving/ShipmentBar";
import { StaffPicker } from "./receiving/StaffPicker";
import { Stepper } from "./receiving/Stepper";
import type { Draft } from "./receiving/types";

/**
 * Экран «Приёмка» — последовательный мастер, а не форма с десятком полей.
 *
 * Порядок шагов (п.5): поставка → скан товара → фактическое количество со
 * сверкой → коробка → место → паллета (опционально) → снова скан товара.
 * Приёмка — это СВЕРКА партии: сканируется одна единица, чтобы опознать
 * артикул, количество вводится руками.
 *
 * Здесь живёт только ход мастера: состояние, переходы и команды. Как выглядит
 * каждый шаг — в `receiving/`, по файлу на стадию: разрезано по физике работы
 * на рампе, а не по длине файла.
 *
 * Сам ход мастера (шаг, поставка, открытые тара и паллета) лежит в сторе и
 * переживает уход на другой экран и перезагрузку — приёмка идёт часами и
 * прерывается постоянно (п.4.7). В экране остаётся только сиюминутное:
 * опознанный сканом товар, подсветка поля, диалоги.
 *
 * Открывается вкладкой рабочего места: кто принимает, там известно по бейджу
 * (`staffId`), поэтому выбор приёмщика из списка не показывается.
 */
export function ReceivingScreen({ staffId: badgeStaffId }: { staffId?: string } = {}) {
  const t = useT();
  const products = useEditor((s) => s.products);
  const warehouse = useEditor((s) => s.warehouse);
  const placements = useEditor((s) => s.placements);
  const boxes = useEditor((s) => s.boxes);
  const pallets = useEditor((s) => s.pallets);
  const shipments = useEditor((s) => s.expectedShipments);
  const requests = useEditor((s) => s.requests);
  // Стол на сервере пишет приёмку операциями и новых тар не заводит: номер
  // тары выдаёт счётчик склада, два стола получили бы один номер.
  const deskOnServer = useEditor((s) => s.session.source === "server" && !!s.stationSession);
  const staff = useEditor((s) => s.warehouse.staff ?? []);
  // За столом по бейджу поставку заводит только тот, у кого в роли «Решения по
  // товару» (в демо — старший по должности); руководитель в кабинете — всегда.
  const station = useEditor((s) => s.stationSession);
  const onServer = useEditor((s) => s.session.source === "server");
  const canCreateShipment =
    !badgeStaffId ||
    mayDecideGoods(
      station,
      staff.find((m) => m.id === badgeStaffId),
      onServer,
    );
  const twoStage = useEditor((s) => !!s.serviceSettings.twoStageReceiving);
  const [stage, setStage] = useState<"cargo" | "items">("cargo");

  // Открытые тара и паллета держатся по id, а объекты берутся из стора: снимок
  // устаревал сразу после первой же записи товара, и плашка показывала «позиций
  // 0» у уже наполненной тары.
  const { step, shipmentId, staffId, boxId, palletId, received } = useEditor((s) => s.receiving);
  const setReceiving = useEditor((s) => s.setReceiving);
  const addReceived = useEditor((s) => s.addReceived);
  const receivingEvents = useEditor((s) => s.receivingEvents);
  const resumeReceiving = useEditor((s) => s.resumeReceiving);

  /**
   * Возвращение в мастер. За время отлучки поставку мог сдать напарник, а тару
   * — увезти на место: сверяем сохранённый ход с данными ДО первой отрисовки,
   * иначе кладовщик успел бы увидеть шаг, под которым уже ничего нет.
   */
  useLayoutEffect(() => {
    resumeReceiving();
  }, [resumeReceiving]);

  // Принимает тот, кто вошёл по бейджу, — его и пишем в факты приёмки. Сменился
  // человек — тара прошлого приёмщика закрывается (handOverReceiving).
  useLayoutEffect(() => {
    if (!badgeStaffId || staffId === badgeStaffId) return;
    setReceiving(handOverReceiving(useEditor.getState().receiving, badgeStaffId));
  }, [badgeStaffId, staffId, setReceiving]);

  const [draft, setDraft] = useState<Draft | null>(null);
  /** Товар с отметкой ЧЗ: количество подтверждено, ждём коды штук (`MarkStep`). */
  const [marking, setMarking] = useState<Draft | null>(null);
  const box = boxes.find((b) => b.id === boxId) ?? null;
  const pallet = pallets.find((p) => p.id === palletId) ?? null;
  const [scan, setScan] = useState<{ status: ScanStatus; msg?: string }>({
    status: "idle",
  });
  const [pendingDiscrepancy, setPendingDiscrepancy] = useState<{
    kind: Discrepancy;
    expected: number;
  } | null>(null);
  const [newProductCode, setNewProductCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Переставляют стоящую тару: поставка для этого не нужна. */
  const [moving, setMoving] = useState(false);
  // Ярлык новой тары уходит на печать только со стола: в кабинете окно
  // печати на каждое нажатие мешало бы.
  const atDesk = useEditor((s) => !!s.stationSession);
  const [toteLabel, setToteLabel] = useState<string | null>(null);

  /**
   * Переход мастера: правка хода плюс гашение подсветки скана. Иначе красная
   * рамка и текст ошибки от прошлого шага висели на новом пустом поле —
   * интерфейс ругался на то, чего человек ещё не вводил.
   *
   * Отсюда правило по всему экрану: сначала переход, потом сообщение. React
   * склеивает обновления одного обработчика, и `ok()` перед `go()` победить не
   * может — успех молча превращался в пустоту, и кладовщик видел строку
   * состояния только когда ошибался.
   */
  const go = (patch: Partial<ReceivingProgress>) => {
    setReceiving(patch);
    setScan({ status: "idle" });
  };

  const shipment: ExpectedShipment | undefined = shipments.find((s) => s.id === shipmentId);
  /** Кроссдок-поставка: шага «место» у неё нет вовсе (п.10.1). */
  const crossDock = !!shipment?.crossDock;
  const occupancy = useMemo(() => buildOccupancy(placements, boxes), [placements, boxes]);

  const fail = (msgKey: MsgKey, vars?: Record<string, string | number>) => {
    const level = levelFor(msgKey);
    signal(level);
    setScan({ status: level, msg: t(msgKey, vars) });
  };
  const ok = (msgKey: MsgKey, vars?: Record<string, string | number>) => {
    signal("ok");
    setScan({ status: "ok", msg: t(msgKey, vars) });
  };

  /**
   * Команда приёмки через слой данных (п.3.2.1). Отдельного `useCommand` здесь
   * нет намеренно: у экрана уже есть своя строка состояния — та, в которой он
   * пишет «не тот штрихкод» и «место занято». Отказ репозитория — сообщение той
   * же природы, и заводить ему второе место значило бы учить кладовщика
   * смотреть в две точки вместо одной.
   *
   * `busy` держит только кнопки «новая тара» и «новая паллета»: два нажатия
   * подряд по сети завели бы две пустые единицы. Поле скана при этом НЕ
   * блокируется — сканер печатает как клавиатура, и выключенное на полсекунды
   * поле молча съело бы половину штрихкода.
   */
  const run = async <T,>(op: () => Promise<Result<T>>): Promise<Result<T>> => {
    setBusy(true);
    const res = await op();
    setBusy(false);
    if (!res.ok) fail(res.error);
    return res;
  };

  const undoBy = station?.staffId ?? staffId;
  const undoable = box && undoBy ? lastReceipt(receivingEvents, box.id, undoBy) : undefined;
  const onUndo = async () => {
    if (!undoable || !box) return;
    const res = await run(() => fulfillmentRepository.receiveUndo(undoable.id));
    if (!res.ok) return;
    ok("recv.undo.done", {
      name: products.find((p) => p.id === undoable.productId)?.name ?? "—",
      n: undoable.qty,
      code: box.barcode,
    });
  };

  /** Остаток по строке поставки для товара — «сколько ещё ждём». */
  const remainderFor = (productId: string) => {
    const line = shipment?.lines.find((l) => l.productId === productId);
    if (!line) return null;
    return {
      lineId: line.id,
      remainder: Math.max(0, line.expectedQty - line.receivedQty),
    };
  };

  // --- 5.2 скан товара -------------------------------------------------------

  const onScanProduct = (raw: string) => {
    // Один EAN у товаров двух продавцов: берём товар из этой поставки.
    const product = findProduct(
      products,
      raw,
      (p) => !!shipment?.lines.some((l) => l.productId === p.id),
    );

    // Код другой тары или паллеты при открытой таре — не новый товар: раньше
    // стол предлагал завести карточку «UK-BOX-29» (обход столов 15.11).
    const tote = product ? null : toteByCode(boxes, pallets, raw);
    if (tote) {
      fail("recv.scan.isTote", { code: tote.barcode });
      return;
    }

    if (!product) {
      // Код не опознан ни в каталоге, ни в поставке — это неучтённый товар.
      // Считаем его кодом маркировки и заводим заготовку карточки (мок ЧЗ).
      // Код с товара — в карточку как есть (из DataMatrix ЧЗ — его GTIN):
      // следующий скан того же товара найдёт её.
      setNewProductCode(codeForNewProduct(raw));
      fail("recv.scan.unknown");
      return;
    }

    const line = remainderFor(product.id);
    if (shipment && !line) {
      // Товар есть в каталоге, но его нет в этой поставке — принимаем как
      // внеплановый, вне сверки.
      setDraft({ product, qty: 1 });
      go({ step: "qty" });
      ok("recv.scan.offPlan", { name: product.name });
      return;
    }
    setDraft({
      product,
      lineId: line?.lineId,
      qty: line?.remainder && line.remainder > 0 ? line.remainder : 1,
    });
    go({ step: "qty" });
    ok("recv.scan.found", { name: product.name });
  };

  // --- 5.3 количество со сверкой ---------------------------------------------

  const confirmQty = () => {
    if (!draft) return;
    const line = remainderFor(draft.product.id);
    if (!line || line.remainder === 0) {
      // Сверять не с чем — свободная приёмка.
      void putInBox(draft);
      return;
    }
    if (draft.qty === line.remainder) {
      ok("recv.qty.match");
      void putInBox(draft);
      return;
    }
    setPendingDiscrepancy({
      kind: draft.qty < line.remainder ? "shortage" : "overage",
      expected: line.remainder,
    });
  };

  // --- паллета (необязательный первый шаг) -----------------------------------

  const onScanPallet = (raw: string) => {
    const found = findByCode(pallets, raw);
    if (!found) {
      fail("recv.pallet.unknown");
      return;
    }
    if (found.sealed) void fulfillmentRepository.openUnit(found.id);
    go({ palletId: found.id, step: "box" });
    ok(found.sealed ? "recv.sealed.opened" : "recv.pallet.opened", { code: found.barcode });
  };

  /** Со списка невскрытых мест на шаге тары: паллету открываем как паллету. */
  const onScanAny = (code: string) =>
    findByCode(pallets, code) ? onScanPallet(code) : onScanBox(code);

  const onNewPallet = async () => {
    const res = await run(() => fulfillmentRepository.createPallet());
    if (!res.ok) return;
    go({ palletId: res.data.id, step: "box" });
    ok("recv.pallet.created", { code: res.data.barcode });
  };

  // --- тара -------------------------------------------------------------------

  const onScanBox = (raw: string) => {
    const found = findByCode(boxes, raw);
    if (!found) {
      fail("recv.box.unknown");
      return;
    }
    if (found.address) {
      // Тара уже стоит на месте: открывать её заново — почти всегда промах
      // мимо нужного ярлыка, и молча доливать в неё товар нельзя.
      fail("recv.box.placed", { addr: formatAddress(warehouse, found.address) ?? "" });
      return;
    }
    // В тару сборки не принимают: принятое смешалось бы с заказом. Сервер
    // такую приёмку тоже не примет (`deskReceive.js`). Тара этой же
    // кроссдок-поставки — другое дело: в неё и принимают под заказы.
    if (holdsOrders(requests, found.id) && !isDockTote(found, shipment, receivingEvents)) {
      fail("recv.box.picking");
      return;
    }
    if (found.sealed) void fulfillmentRepository.openUnit(found.id);
    go({ boxId: found.id, step: "product" });
    ok(found.sealed ? "recv.sealed.opened" : "recv.box.opened", { code: found.barcode });
  };

  const onNewBox = async () => {
    const res = await run(() => fulfillmentRepository.newReceivingTote());
    if (!res.ok) return;
    go({ boxId: res.data.id, step: "product" });
    if (atDesk) setToteLabel(res.data.barcode);
    ok("recv.box.created", { code: res.data.barcode });
  };

  /** Товар уезжает в открытую тару; тара пока стоит на рампе, без адреса. */
  const putInBox = async (d: Draft) => {
    if (!box) return;
    // Один продавец в таре и в поставке — то же правило проверит сервер
    // (`deskReceive.js`): иначе товар уехал бы на полку под чужим ярлыком.
    const sellerOf = (id: string) => products.find((p) => p.id === id)?.partnerId ?? "";
    const own = sellerOf(d.product.id);
    const supply = new Set((shipment?.lines ?? []).map((l) => sellerOf(l.productId)));
    if (
      (supply.size > 0 && !supply.has(own)) ||
      box.lines.some((l) => l.qty > 0 && sellerOf(l.productId) !== own)
    ) {
      fail("recv.box.mixed");
      return;
    }
    // Кроссдок: в таре заказов — только товар заказов, лишнее в другую тару.
    if (shipment?.crossDock) {
      const line = shipment.lines.find((l) => l.id === d.lineId);
      const held = !!d.defect || !!d.unmarked || (!!line && overReceived(line, d.qty) > 0);
      const scan = { productId: d.product.id, qty: d.qty, held };
      const split = dockSplit(requests, box, scan, shipment.id);
      if (split) {
        if (split.n > 0) fail("recv.crossDock.split", { n: split.n });
        else fail("recv.crossDock.other");
        return;
      }
    }
    // Товар с обязательной маркировкой: сначала код каждой штуки (брак — без кодов).
    if (d.product.marked && !d.defect && d.marks === undefined) {
      setMarking(d);
      return;
    }
    const res = await run(() =>
      fulfillmentRepository.receive({
        productId: d.product.id,
        qty: d.qty,
        boxId: box.id,
        shipmentId: shipment?.id,
        lineId: d.lineId,
        staffId: staffId || undefined,
        discrepancy: d.discrepancy,
        ...(d.defect ? { defect: true } : {}),
        ...(d.marks ? { marks: d.marks, unmarked: d.unmarked ?? 0 } : {}),
      }),
    );
    if (!res.ok) return;
    addReceived(d.qty);
    // Брак в заявки не уходит: лежит в таре на учёте, решает старший.
    if (d.defect) {
      nextProduct();
      ok("recv.defect.added", { name: d.product.name, n: d.qty, code: box.barcode });
      return;
    }

    // Кроссдокинг (п.10.1): товар не поедет на полку — он тут же закрывает
    // заявки, которые его ждали. Что не разошлось по заявкам, останется в таре
    // и поедет на место обычным путём.
    if (crossDock) {
      const sent = await run(() =>
        fulfillmentRepository.crossDock(d.product.id, d.qty, shipment?.id, box.id),
      );
      // Провал разбора по заявкам не отменяет приёмку: товар уже принят и лежит
      // в таре. Дать «повторить» здесь было бы хуже отказа — приёмка записалась
      // бы вторым фактом. Не разошедшееся просто поедет обычным путём, ровно
      // как при отсутствии подходящих заявок.
      nextProduct();
      if (sent.ok) {
        ok(sent.data > 0 ? "recv.crossDock.sent" : "recv.crossDock.noRequests", {
          name: d.product.name,
          n: sent.data,
        });
      }
      return;
    }

    nextProduct();
    // Штуки без кода ЧЗ лежат в таре, но ждут старшего — сказать сразу.
    if (d.unmarked) fail("recv.mark.noneAdded", { n: d.unmarked, code: box.barcode });
    else ok("recv.box.added", { name: d.product.name, n: d.qty, code: box.barcode });
  };

  /**
   * Кроссдок-тара с заказами едет на упаковку без адреса: она не хранится, и
   * в занятость (`buildOccupancy`) попадать не должна. Тара, где заказов нет,
   * закрывается как обычная — в ячейку, иначе её товар никто не найдёт.
   */
  const dockBox = crossDock && !!box && holdsOrders(requests, box.id);
  const closeCrossDockBox = async () => {
    if (!box) return;
    if (pallet) {
      const res = await run(() => fulfillmentRepository.attachBox(box.id, pallet.id));
      if (!res.ok) return;
    }
    setDraft(null);
    go({ boxId: null, step: "box" });
    ok("recv.crossDock.closed", { code: box.barcode });
  };

  // --- закрытие тары: место -----------------------------------------------

  const onScanPlace = (raw: string) => {
    const addr = parseAddress(warehouse, raw);
    if (!addr) {
      fail("recv.place.unknown");
      return;
    }
    // Конфликт «занято другим» — тот же единый паттерн, что в редакторе:
    // не запрещаем, а показываем, кто там уже лежит.
    const inBox = new Set((box?.lines ?? []).map((l) => l.productId));
    const others = occupantsAt(occupancy, addr).filter((id) => !inBox.has(id));
    // Та же коробка на том же месте — не конфликт, а продолжение укладки.
    // Сравниваем по ключу ячейки, а не по строке адреса: у строки бывает null.
    const sameBox = !!box?.address && addressKey(box.address) === addressKey(addr);
    if (others.length && !sameBox) {
      const who = products.find((p) => p.id === others[0]);
      fail("recv.place.busy", { name: who?.name ?? t("recv.place.someone") });
      return;
    }
    void commit(addr);
  };

  /**
   * Закрытая тара едет на место; если есть паллета — привязываем к ней.
   *
   * Привязка отдельной командой: если она не пройдёт, тара уже стоит на месте,
   * и повторный скан того же адреса безопасен — «та же коробка на том же
   * месте» экран считает продолжением укладки, а не конфликтом.
   */
  const commit = async (addr: CellAddress) => {
    if (!box) return;
    const placed = await run(() => fulfillmentRepository.placeBox(box.id, addr));
    if (!placed.ok) return;
    if (pallet) {
      const linked = await run(() => fulfillmentRepository.attachBox(box.id, pallet.id));
      if (!linked.ok) return;
    }
    setDraft(null);
    go({ boxId: null, step: "box" });
    ok("recv.place.done", { addr: formatAddress(warehouse, addr) ?? "" });
  };

  /**
   * Закрыть поставку. При отказе экран остаётся на ней: увести кладовщика на
   * выбор поставки, не закрыв её на сервере, значило бы соврать — он ушёл бы
   * уверенный, что приёмка сдана.
   */
  const onCloseShipment = async () => {
    if (!shipment) return;
    const res = await run(() => fulfillmentRepository.closeShipment(shipment.id));
    if (!res.ok) return;
    go({ shipmentId: null, step: "shipment" });
  };

  /** 5.7 — следующий товар той же поставки, без лишнего клика. */
  const nextProduct = () => {
    setDraft(null);
    setMarking(null);
    setPendingDiscrepancy(null);
    go({ step: "product" });
  };

  /** Паллета уехала — следующая партия начинается с чистого листа. */
  const closePallet = () => {
    setDraft(null);
    go({ palletId: null, boxId: null, step: "pallet" });
    ok("recv.pallet.closed");
  };

  /** Вернуться к выбору поставки из любого места мастера. */
  const backToShipment = () => {
    setDraft(null);
    go({ step: "shipment" });
  };

  // --- рендер ----------------------------------------------------------------

  const shipmentDone = shipment && shipment.lines.every((l) => l.receivedQty >= l.expectedQty);

  return (
    <ScreenShell
      title={t("recv.title")}
      subtitle={t(moving && step === "shipment" ? "tote.move.subtitle" : "recv.subtitle")}
      actions={
        step !== "shipment" ? (
          <Button size="sm" variant="ghost" onClick={backToShipment}>
            <ArrowLeft className="size-3.5" />
            {t("recv.changeShipment")}
          </Button>
        ) : moving ? (
          <Button size="sm" variant="ghost" onClick={() => setMoving(false)}>
            <ArrowLeft className="size-3.5" />
            {t("tote.move.back")}
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setMoving(true)}>
            <MoveRight className="size-3.5" />
            {t("tote.move.start")}
          </Button>
        )
      }
    >
      {toteLabel && <NewToteLabel key={toteLabel} code={toteLabel} />}
      {step !== "shipment" && (
        <Stepper
          step={step}
          hasShipment={!!shipment}
          crossDock={crossDock && step !== "place"}
          t={t}
        />
      )}

      {shipment && step !== "shipment" && (
        <ShipmentBar
          shipment={shipment}
          received={received}
          onClose={() => void onCloseShipment()}
          done={!!shipmentDone}
          t={t}
        />
      )}

      <ScanStatusLine status={scan.status} msg={scan.msg} />

      {step === "shipment" && moving && <ToteMove t={t} />}

      {step === "shipment" && !moving && (
        <div className="flex flex-col gap-4">
          {twoStage && (
            <div>
              <Segmented
                size="md"
                value={stage}
                onChange={setStage}
                options={[
                  { value: "cargo", label: t("cargo.stage.cargo"), icon: <Truck /> },
                  { value: "items", label: t("cargo.stage.items"), icon: <PackageCheck /> },
                ]}
              />
            </div>
          )}
          {!badgeStaffId && (
            <StaffPicker
              staff={staff}
              value={staffId}
              onChange={(id) => setReceiving({ staffId: id })}
              t={t}
            />
          )}
          {twoStage && stage === "cargo" ? (
            <CargoStep staffId={staffId} t={t} />
          ) : (
            <ShipmentPicker
              canCreate={canCreateShipment}
              onPick={(id) => go({ shipmentId: id, received: 0, step: "pallet" })}
              onFreeform={() => go({ shipmentId: null, received: 0, step: "pallet" })}
            />
          )}
        </div>
      )}

      {step === "pallet" && (
        <PalletStep
          status={scan.status}
          busy={busy}
          onScan={onScanPallet}
          onNew={deskOnServer ? undefined : () => void onNewPallet()}
          onSkip={() => go({ step: "box" })}
          t={t}
        />
      )}

      {(step === "pallet" || step === "box") && !pallet && (
        <SealedList units={sealedUnits(shipmentId, pallets, boxes)} onOpen={onScanAny} t={t} />
      )}

      {step === "box" && (
        <BoxStep
          pallet={pallet}
          status={scan.status}
          busy={busy}
          onScan={onScanBox}
          onNew={() => void onNewBox()}
          onClosePallet={closePallet}
          t={t}
        />
      )}

      {step === "product" && box && (
        <ProductStep
          box={box}
          shipment={shipment}
          crossDock={dockBox}
          status={scan.status}
          blocked={!!newProductCode}
          onScan={onScanProduct}
          onCloseBox={() => (dockBox ? void closeCrossDockBox() : go({ step: "place" }))}
          t={t}
        />
      )}

      {step === "product" && box && undoable && (
        // Последний свой скан в эту тару — целиком (Кирилл 27.11): «принял 10,
        // а было 8» — отменить и принять верное число заново.
        <Button
          variant="outline"
          className="h-10 self-start sm:h-8"
          disabled={busy}
          onClick={() => void onUndo()}
        >
          <Undo2 className="size-3.5" />
          {t("recv.undo.start")}
        </Button>
      )}

      {step === "qty" && marking && (
        <MarkStep
          draft={marking}
          status={scan.status}
          ok={ok}
          fail={fail}
          onDone={(marks, unmarked) => void putInBox({ ...marking, marks, unmarked })}
          onBack={() => setMarking(null)}
          t={t}
        />
      )}

      {step === "qty" && draft && !marking && (
        <QtyStep
          draft={draft}
          remainder={remainderFor(draft.product.id)?.remainder ?? null}
          onQty={(qty) => setDraft({ ...draft, qty })}
          onConfirm={confirmQty}
          onDefect={() => void putInBox({ ...draft, defect: true })}
          onBack={nextProduct}
          t={t}
        />
      )}

      {step === "place" && box && (
        <PlaceStep box={box} status={scan.status} onScan={onScanPlace} t={t} />
      )}

      {pendingDiscrepancy && draft && (
        <DiscrepancyAlert
          productName={draft.product.name}
          expected={pendingDiscrepancy.expected}
          actual={draft.qty}
          kind={pendingDiscrepancy.kind}
          onRecheck={() => setPendingDiscrepancy(null)}
          onRecord={() => {
            setPendingDiscrepancy(null);
            void putInBox({ ...draft, discrepancy: pendingDiscrepancy.kind });
          }}
        />
      )}

      {/* Неучтённый товар: заготовка карточки по коду маркировки (мок ЧЗ) */}
      {newProductCode && (
        <ProductDialog
          product={null}
          presetBarcode={newProductCode}
          onClose={() => setNewProductCode(null)}
        />
      )}
    </ScreenShell>
  );
}
