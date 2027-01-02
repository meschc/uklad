import { useEffect, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { WorkstationKind } from "@/lib/types";
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronDown,
  FileText,
  Plug,
  CloudOff,
  History,
  Gavel,
  LogOut,
  MonitorSmartphone,
  X,
  Printer,
  ScanLine,
  Scale,
  Wifi,
  WifiOff,
} from "lucide-react";
import { boundDevice, useEditor } from "@/lib/store";
import { STUCK_MS, offlineLimitReached, usePendingOps, workstationRepository } from "@/lib/data";
import { isSessionLive, STATION_KEY_LABEL } from "@/lib/workstation";
import { mayDecideGoods } from "@/lib/docFlow";
import { sizeLabel, useLabelPrinter } from "@/lib/labelPrinter";
import { useT, type MsgKey } from "@/lib/i18n";
import { shiftState } from "@/lib/workstation";
import { lastScanAt, SCAN_EVENT } from "@/lib/stationScan";
import { ShiftCodes } from "./ShiftCodes";
import { cn } from "@/lib/utils";
import { clearSignal, useStationSignal, useStationTint } from "@/lib/scanSignal";
import { useNetwork } from "@/lib/useNetwork";
import { Button } from "@/components/ui/button";
import { EmbeddedShell } from "@/components/fulfillment/embeddedShell";
import { StepBarSlot, StepMenuSlot } from "./stepMenuSlot";
import { ReceivingScreen } from "@/components/fulfillment/ReceivingScreen";
import { PickingScreen } from "@/components/fulfillment/PickingScreen";
import { EmptyState } from "@/components/fulfillment/ScreenShell";
import { BadgeLogin } from "./BadgeLogin";
import { BindDeviceForm } from "./BindDeviceForm";
import { disableOfflineShell, enableOfflineShell } from "@/lib/offlineShell";
import { UnbindDevice } from "./UnbindDevice";
import { FullscreenButton } from "./FullscreenButton";
import { LocalClock } from "./LocalClock";
import { SortStation } from "./SortStation";
import { KeyHint } from "./KeyHint";
import { ShiftGate } from "./ShiftGate";
import { useStationKeys } from "./useStationKeys";
import { ShiftMenu } from "./ShiftMenu";
import { ShiftBar } from "./ShiftBar";
import { LogoutPanel } from "./LogoutPanel";
import { PackStation } from "./PackStation";
import { PrinterPanel } from "./PrinterPanel";
import { PrintSetup } from "./PrintSetup";
import { usePrintMode } from "@/lib/silentPrint";
import { ShipStation } from "./ShipStation";
import { InventoryStation } from "./InventoryStation";
import { DeskTasks } from "./DeskTasks";
import { StaffLog } from "./StaffLog";
import { StationSwitch } from "./StationSwitch";
import { SeniorActions } from "./SeniorActions";
import { useSwitchWatch } from "./useSwitchWatch";
import { formatTime, useNow } from "./useNow";

/**
 * Рабочее место у стола (узел карты cab-workstations): общий экран, за которым
 * сменяются люди. Сотрудник сканирует свой бейдж — и сразу попадает в задание
 * своего стола: приёмка, сборка, упаковка или отгрузка. Других процессов он не
 * видит, вкладок нет: человек делает одно дело, а меню процессов ему мешает.
 *
 * Какой это стол, знает привязанное устройство; на свободном компьютере
 * процесс называют на входе. Смена и журнал — панелью справа: нужны пару раз
 * за смену, а главный экран отдан товару. Кабинету остаются задания,
 * документы и аналитика — контроль, а не работа.
 */

/** Столы, которые печатают этикетки и ярлыки сами. */
const PRINT_STATIONS = new Set<string>(["pack", "sorting"]);
type Panel = "shift" | "log" | "printer" | "disputes" | "logout" | "process" | null;

/** Текст шапки и нижней панели поверх залитого сигналом поля. */
const ON_COLOR_LIGHT =
  "[&>footer]:text-white [&>header]:text-white [&>nav]:text-white [&>header_.text-muted-foreground]:text-white/85 [&>nav_.text-muted-foreground]:text-white/85 [&>header_.text-success]:text-white [&>nav_.text-success]:text-white [&>header_[data-overdue]]:bg-white/20 [&>nav_[data-overdue]]:bg-white/20";
const ON_COLOR_DARK =
  "[&>footer]:text-[hsl(var(--tag-ink))] [&>header]:text-[hsl(var(--tag-ink))] [&>nav]:text-[hsl(var(--tag-ink))] [&>header_.text-muted-foreground]:text-[hsl(var(--tag-ink)/0.75)] [&>nav_.text-muted-foreground]:text-[hsl(var(--tag-ink)/0.75)] [&>header_.text-success]:text-[hsl(var(--tag-ink))] [&>nav_.text-success]:text-[hsl(var(--tag-ink))] [&>header_[data-overdue]]:bg-black/10 [&>nav_[data-overdue]]:bg-black/10";

export function WorkstationScreen() {
  const t = useT();
  const now = useNow();
  const session = useEditor((s) => s.stationSession);
  const onServer = useEditor((s) => s.session.source === "server");
  const staff = useEditor((s) => s.warehouse.staff);
  const device = useEditor(boundDevice);
  const printMode = usePrintMode();
  const openDisputes = useEditor((s) => s.disputes.filter((d) => !d.resolution).length);
  const [opened, setOpened] = useState<{ panel: Panel; owner?: string }>({ panel: null });
  const [unbinding, setUnbinding] = useState(false);
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  // Привязанный стол открывается и без сети; отвязанный — обычный компьютер.
  useEffect(() => (device ? enableOfflineShell() : disableOfflineShell()), [device]);

  const live = isSessionLive(session, now);
  const member = live ? (staff ?? []).find((m) => m.id === session!.staffId) : undefined;

  // Панель принадлежит тому, кто её открыл: кончилась смена, вышел или вошёл
  // другой по бейджу — для него она закрыта, иначе следующий за столом увидит
  // чужое. Хранить владельца, а не сбрасывать эффектом, дешевле и без лишнего
  // рендера.
  const panel: Panel = opened.owner === member?.id ? opened.panel : null;
  const setPanel = (p: Panel) => setOpened({ panel: p, owner: member?.id });

  // Кнопки ТСД: F1 — смена, F2 — перерыв, F3 — журнал, F4 — конец смены.
  useStationKeys(member?.id, (p) => setPanel(panel === p ? null : p));
  // Своя заявка на смену процесса: разрешил старший — процесс меняется сам.
  useSwitchWatch();
  const station = session?.station ?? "pack";
  // Идёт приёмка с подсказкой: весь экран — «куда положить», работы стола видны
  // на выборе поставки.
  const guided = useEditor(
    (s) =>
      s.stationSession?.station === "receiving" &&
      s.receiving.step !== "shipment" &&
      !!s.receiving.shipmentId &&
      !s.receiving.manual,
  );
  // Тара на столе упаковки: весь экран — товар, свои коды стол рисует сам.
  const packing = useEditor(
    (s) =>
      s.stationSession?.station === "pack" &&
      !!s.packSession &&
      s.packSession.staffId === s.stationSession.staffId &&
      shiftState(s.staffEvents, s.packSession.staffId, Date.now()) === "on",
  );
  const signalLevel = useStationSignal();
  // Подсказка «куда положить» (приёмка): своим цветом, пока нет сигнала скана.
  const tint = useStationTint();
  // Сменился человек или участок — прошлый сигнал к нему не относится.
  useEffect(() => clearSignal(), [member?.id, station]);

  return (
    // Шапка на тёмном внешнем фоне, рабочая область — светлым окном со
    // скруглёнными углами, и на компьютере, и на телефоне (Кирилл 13.11):
    // рамка-сигнал опоясывает окно снаружи. Поле и отступ окна — те же, что у
    // кабинета (`bg-shell`, 8 px): стол и меню руководителя выглядят одинаково
    // (Кирилл 21.11).
    <div
      className={cn(
        "flex h-full flex-col bg-shell transition-colors duration-150",
        // Сигнал скана заливает всё поле вокруг окна (Кирилл 13.11): цвет
        // читается краем глаза с любого места у стола.
        signalLevel === "warn" && "bg-[hsl(var(--tag-market))]",
        signalLevel === "error" && "bg-destructive",
        // Подписи шапки и нижней панели на цветном поле: на красном
        // белые, на жёлтом тёмные — серый и зелёный текст там не читается.
        signalLevel === "error" && ON_COLOR_LIGHT,
        signalLevel === "warn" && ON_COLOR_DARK,
        tint && (tint.darkInk ? ON_COLOR_DARK : ON_COLOR_LIGHT),
      )}
      style={tint ? { backgroundColor: `hsl(var(${tint.token}))` } : undefined}
    >
      {/* Высота шапки постоянная: кнопки и таймеры не должны двигать экран. */}
      {/* Фон при наведении — от цвета текста: шапка лежит на сером поле, и
          `hover:bg-accent` кнопок на нём не виден (Кирилл 13.11). */}
      <header className="grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-4 [&_button:not(:disabled):not([data-solid]):hover]:bg-foreground/[0.06]">
        <div className="flex min-w-0 items-center gap-1">
          {device ? (
            // Стол, привязанный к месту, в кабинет не уходит. Имя места и
            // отвязка — только до входа: человеку за столом они не нужны, а
            // место в шапке занимали (Кирилл 17.11).
            !member && (
              <div className="flex min-w-0 items-center gap-1 text-sm font-semibold">
                <span className="flex h-8 min-w-0 items-center gap-2 px-3 max-md:px-1">
                  <MonitorSmartphone className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{device.name}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={unbinding}
                  onClick={() => setUnbinding(true)}
                >
                  {t("ws.kiosk.unbind")}
                </Button>
              </div>
            )
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => useEditor.getState().goToView("tasks")}
            >
              <ArrowLeft />
              {t("ws.exit")}
            </Button>
          )}
          {member && (
            // Процесс стола — заголовком: по нему видно, чьё это задание. Он же
            // кнопка смены процесса без выхода (Кирилл 15.11). Стол, названный
            // по процессу («Упаковка»), имя второй раз не повторяет.
            <h1 className="hidden sm:flex">
              <Button
                variant="ghost"
                size="sm"
                className="font-semibold"
                onClick={() => setPanel("process")}
              >
                <ArrowLeftRight />
                {sameName(device?.name, t(`ws.station.${station}` as MsgKey))
                  ? t("ws.switch.change")
                  : t(`ws.station.${station}` as MsgKey)}
              </Button>
            </h1>
          )}
          {/* Меню шага «⋯» — на полях, а не в окне, подальше от «Выйти». */}
          <span ref={setMenuSlot} className="contents" />
          <Equipment onPrinter={() => setPanel("printer")} canOpen={!!member} />
          <PendingOps />
        </div>
        {/* Смена и перерыв — по центру: их ищут взглядом чаще всего. */}
        {/* На телефоне и ТСД смена уходит вниз, под большой палец. */}
        <div className="hidden justify-center md:flex">
          {member && <ShiftBar staffId={member.id} onOpen={() => setPanel("shift")} />}
        </div>
        {member ? (
          <div className="flex min-w-0 items-center justify-end gap-3 max-md:gap-1">
            {mayDecideGoods(session, member, onServer) && (
              // Спорное решает старший, не отходя от стола: тара с недостачей
              // приходит к нему, и счётчик виден сразу.
              <Button variant="ghost" size="sm" onClick={() => setPanel("disputes")}>
                <Gavel />
                <span className="hidden lg:inline">{t("ws.senior.button")}</span>
                {openDisputes > 0 && <Badge tone="warning">{openDisputes}</Badge>}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="hidden md:inline-flex"
              onClick={() => setPanel("log")}
            >
              <History />
              {t("ws.tab.log")}
              <KeyHint k={STATION_KEY_LABEL.log} />
            </Button>
            <LocalClock />
            <FullscreenButton />
            <div className="min-w-0 text-right max-md:max-w-[9rem]">
              {/* На телефоне имя и фамилия — в две строки, а не «Марина Соловьё…». */}
              <p className="text-sm font-medium leading-tight max-md:line-clamp-2 md:truncate">
                {member.name}
              </p>
              <p className="hidden text-xs text-muted-foreground md:block">
                {t("ws.sessionUntil", { t: formatTime(session!.expiresAt, t.lang) })}
              </p>
            </div>
            {/* «Выйти» — сплошная кнопка на любом цвете поля: прозрачный фон
                при наведении пропадал на красном (разбор 27.11, «что с кнопкой?»). */}
            <Button
              variant="outline"
              size="sm"
              data-solid
              className="border-transparent text-foreground hover:bg-background/90 hover:text-foreground"
              aria-label={t("ws.logout")}
              onClick={() =>
                // Открытая смена — сначала спросить, закончить ли её.
                shiftState(useEditor.getState().staffEvents, member.id, Date.now()) === "off"
                  ? void workstationRepository.logout()
                  : setPanel("logout")
              }
            >
              <LogOut />
              <span className="hidden sm:inline">{t("ws.logout")}</span>
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-3">
            <LocalClock />
            <FullscreenButton />
          </div>
        )}
      </header>

      <NetworkBanner />
      {/* Рамка рабочей области — сигнал скана (`scanSignal`): принятый скан
          её не красит, жёлтая держится, пока дело не доделано, красная — до
          верного скана: цветом заливается поле вокруг окна (см. корень экрана). */}
      <main
        className={cn(
          "mx-2 mb-2 min-h-0 flex-1 overflow-y-auto rounded-2xl border border-border bg-background",
        )}
      >
        {!member && unbinding ? (
          // Вместо входа, а не поверх него: иначе бейдж руководителя прочитал
          // бы и вход и пустил его за стол.
          <div className="flex min-h-full flex-col justify-center">
            <UnbindDevice onDone={() => setUnbinding(false)} />
          </div>
        ) : !member && !device ? (
          // Компьютер ещё не стол: сначала привязать его здесь же, а не искать
          // «Устройства» в кабинете. Без привязки можно войти (демо, проверка).
          <div className="flex min-h-full items-center justify-center px-4 py-10">
            <div className="flex w-full max-w-sm flex-col gap-4">
              <MonitorSmartphone
                className="mx-auto size-12 text-muted-foreground"
                strokeWidth={1.5}
                aria-hidden
              />
              <h2 className="text-center text-xl font-semibold">{t("devices.bindDevice")}</h2>
              <BindDeviceForm stacked />
            </div>
          </div>
        ) : !member ? (
          // Вход — короткий экран: по центру окна и по высоте, и по ширине,
          // вместе с подсказкой печати (Кирилл 20.11).
          <div className="flex min-h-full flex-col justify-center">
            <BadgeLogin />
            {/* Стол печатает этикетки, а печать без окна ещё не включена:
                строка-подсказка под входом, настроить до смены. */}
            {PRINT_STATIONS.has(device?.station ?? "pack") && printMode !== "silent" && (
              <div className="mx-auto mb-10 w-full max-w-xl px-4">
                <PrintSetup centered />
              </div>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "mx-auto flex min-h-full flex-col gap-5 px-4",
              packing ? "max-w-7xl py-4" : "max-w-5xl py-6",
            )}
          >
            <ShiftGate staffId={member.id}>
              <OfflineGate>
                {!guided && !packing && <DeskTasks staffId={member.id} />}
                <StepMenuSlot.Provider value={menuSlot}>
                  <StepBarSlot.Provider value={barSlot}>
                    <StationTask station={station} staffId={member.id} />
                  </StepBarSlot.Provider>
                </StepMenuSlot.Provider>
              </OfflineGate>
            </ShiftGate>
            <ShiftCodes staffId={member.id} hidden={packing} />
          </div>
        )}
      </main>

      {/* Действия шага на компьютере: пусто, если шагу добавить нечего. */}
      <footer
        ref={setBarSlot}
        className="hidden shrink-0 flex-wrap items-center justify-center gap-2 px-2 pb-2 empty:hidden md:flex"
      />

      {member && (
        // Нижняя панель телефона и ТСД: смена, перерыв и журнал — крупно и
        // под большой палец, чтобы работать одной рукой.
        <nav className="flex shrink-0 items-center justify-center gap-0.5 px-1 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden">
          <ShiftBar staffId={member.id} onOpen={() => setPanel("shift")} />
          {/* На ТСД шапка узкая: процесс — здесь же, под пальцем. */}
          <button
            type="button"
            onClick={() => setPanel("process")}
            className="flex min-h-12 min-w-0 flex-1 basis-0 flex-col items-center justify-center rounded-md px-1 text-xs font-medium text-muted-foreground hover:bg-wash"
          >
            <ArrowLeftRight className="size-5" />
            {/* Подпись — «Процесс», а не имя процесса: «Инвентаризация» не
                влезает в нижнюю панель на 390 px. Текущий отмечен в панели. */}
            {t("ws.switch.title")}
          </button>
          <button
            type="button"
            onClick={() => setPanel("log")}
            className="flex min-h-12 min-w-0 flex-1 basis-0 flex-col items-center justify-center rounded-md px-1 text-xs font-medium text-muted-foreground hover:bg-wash"
          >
            <History className="size-5" />
            <span className="flex items-center gap-1">
              {t("ws.tab.log")}
              <KeyHint k={STATION_KEY_LABEL.log} />
            </span>
          </button>
        </nav>
      )}

      {member && panel && (
        // Смена и журнал — боковой панелью справа, а не вкладкой: они нужны
        // пару раз за смену, а основной экран отдан товару.
        <div className="fixed inset-0 z-40 flex justify-end">
          <button
            type="button"
            aria-label={t("ws.panel.close")}
            className="absolute inset-0 cursor-default bg-black/30"
            onClick={() => setPanel(null)}
          />
          <aside
            className={cn(
              "relative flex h-full w-full animate-slide-in-right flex-col gap-4 overflow-y-auto bg-background p-5 shadow-2xl",
              // Спорные — список с кнопками решения: ему нужна ширина шире смены.
              panel === "disputes" ? "max-w-2xl" : "max-w-md",
            )}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {t(
                  panel === "shift"
                    ? "ws.tab.shift"
                    : panel === "printer"
                      ? "ws.printer.title"
                      : panel === "disputes"
                        ? "ws.senior.title"
                        : panel === "logout"
                          ? "ws.out.title"
                          : panel === "process"
                            ? "ws.switch.title"
                            : "ws.history",
                )}
              </h2>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("ws.panel.close")}
                onClick={() => setPanel(null)}
              >
                <X />
              </Button>
            </div>
            {panel === "shift" ? (
              <ShiftMenu member={member} now={now} />
            ) : panel === "printer" ? (
              <PrinterPanel />
            ) : panel === "logout" ? (
              <LogoutPanel member={member} />
            ) : panel === "process" ? (
              <StationSwitch onDone={() => setPanel(null)} />
            ) : panel === "disputes" ? (
              <SeniorActions />
            ) : (
              <StaffLog staffId={member.id} now={now} />
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

/**
 * Задание стола. Приёмка и сборка — те же мастера, что были экранами кабинета,
 * только без своей рамки: заголовок процесса уже в шапке.
 */
function StationTask({ station, staffId }: { station: WorkstationKind; staffId: string }) {
  const t = useT();
  switch (station) {
    case "receiving":
      return (
        <EmbeddedShell.Provider value={true}>
          <ReceivingScreen staffId={staffId} />
        </EmbeddedShell.Provider>
      );
    case "picking":
      return (
        <EmbeddedShell.Provider value={true}>
          <PickingScreen autoStart />
        </EmbeddedShell.Provider>
      );
    case "shipping":
      return <ShipStation staffId={staffId} />;
    case "inventory":
      return <InventoryStation />;
    case "pack":
      return <PackStation staffId={staffId} />;
    case "sorting":
      return <SortStation />;
    default:
      return (
        <EmptyState
          icon={<MonitorSmartphone className="size-5" />}
          title={t(`ws.station.${station}` as MsgKey)}
          body={t("ws.soon")}
        />
      );
  }
}

/**
 * Оборудование стола. Сканер работает всегда — он «печатает» в поле, как
 * клавиатура. Принтер и весы честно помечены «не подключено», а рисовать
 * зелёные лампочки впрок нельзя. Камеру стола не показываем, пока её нет.
 */
function Equipment({ onPrinter, canOpen }: { onPrinter: () => void; canOpen: boolean }) {
  const t = useT();
  const printer = useLabelPrinter();
  // «Настроен» — не «подключён»: браузер принтер не видит, мы знаем только
  // имя и ленту, которые назвал сотрудник.
  const printerSet = printer.name !== "";
  const items: { key: MsgKey; icon: typeof ScanLine; ready: boolean }[] = [
    { key: "ws.equip.scanner", icon: ScanLine, ready: true },
    { key: "ws.equip.docPrinter", icon: FileText, ready: false },
    { key: "ws.equip.scales", icon: Scale, ready: false },
  ];
  const dot = (ready: boolean) => (
    <span
      className={cn("size-1.5 rounded-full", ready ? "bg-success" : "bg-muted-foreground/40")}
    />
  );
  const [open, setOpen] = useState(false);
  const scanAt = useLastScan();
  return (
    // Оборудование — одной кнопкой с раскрывающимся списком: в шапке оно
    // нужно редко, а место там занимало постоянно.
    <div className="relative hidden md:block">
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Plug />
        {t("ws.equip.title")}
        <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
      </Button>
      {open && (
        <ul className="absolute left-0 top-full z-50 mt-1 flex w-80 flex-col rounded-[10px] bg-popover p-1 text-sm shadow-lg ring-1 ring-border">
          {items.slice(0, 1).map(({ key, icon: Icon, ready }) => (
            <li key={key} className="flex items-center gap-2 px-2.5 py-2">
              <Icon className="size-4 text-muted-foreground" />
              <span className="flex-1">{t(key)}</span>
              <span className="text-xs text-muted-foreground">
                {scanAt == null
                  ? t("ws.equip.waitScan")
                  : t("ws.equip.lastScan", { t: formatTime(scanAt, t.lang, true) })}
              </span>
              {/* Сканер-клавиатуру браузер не видит, пока тот не «напечатает»:
                  зелёная точка — только после первого скана (Кирилл 14.11). */}
              {dot(ready && scanAt != null)}
            </li>
          ))}
          <li>
            <button
              type="button"
              disabled={!canOpen}
              onClick={() => {
                setOpen(false);
                onPrinter();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
            >
              <Printer className="size-4 text-muted-foreground" />
              <span className="flex-1 truncate">
                {printerSet ? `${printer.name} · ${sizeLabel(printer)}` : t("ws.equip.printer")}
              </span>
              <span className="text-xs text-muted-foreground">
                {t(printerSet ? "ws.equip.printerSet" : "ws.equip.off")}
              </span>
              {dot(printerSet)}
            </button>
          </li>
          {items.slice(1).map(({ key, icon: Icon, ready }) => (
            <li key={key} className="flex items-center gap-2 px-2.5 py-2">
              <Icon className="size-4 text-muted-foreground" />
              <span className="flex-1">{t(key)}</span>
              <span className="text-xs text-muted-foreground">{t("ws.equip.off")}</span>
              {dot(ready)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Когда сканер последний раз прислал код: так видно, что он подключён. */
function useLastScan(): number | null {
  const [at, setAt] = useState<number | null>(lastScanAt);
  useEffect(() => {
    const on = () => setAt(lastScanAt);
    window.addEventListener(SCAN_EVENT, on);
    return () => window.removeEventListener(SCAN_EVENT, on);
  }, []);
  return at;
}

/**
 * Плохая связь — полосой под шапкой, а не значком: человек должен понять,
 * почему экран медлит, и что сканы не пропадут, а уйдут позже.
 */
function NetworkBanner() {
  const t = useT();
  const net = useNetwork();
  if (net === "ok") return null;
  return (
    <p
      role="status"
      className={cn(
        // Поля — как у рабочей области под ней: полоса не шире окна.
        "mx-3 mb-2 flex shrink-0 items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium",
        // Без связи работа идёт дальше — это предупреждение, а не авария:
        // красная полоса пугала и звала обновлять страницу.
        "bg-warning text-black",
      )}
    >
      {net === "offline" ? <WifiOff className="size-4" /> : <Wifi className="size-4" />}
      {t(net === "offline" ? "ws.net.offline" : "ws.net.weak")}
    </p>
  );
}

/**
 * Работа, которая ещё не дошла до сервера: появляется, только если очередь
 * не уходит дольше `STUCK_MS`, — короткий обрыв не должен мигать в шапке.
 */
function PendingOps() {
  const t = useT();
  const now = useNow(1000);
  const { count, since } = usePendingOps();
  if (count === 0 || since == null || now - since < STUCK_MS) return null;
  return (
    <p
      className="flex items-center gap-1.5 text-sm font-medium warn-chip"
      title={t("ws.opPendingHint")}
      role="status"
    >
      <CloudOff className="size-4" />
      {t("ws.opPending", { n: count })}
    </p>
  );
}

/**
 * Предел работы без сервера (`offlineLimitReached`): дальше стол не копит —
 * задание закрыто, пока очередь не уйдёт. Смена, перерыв и журнал остаются.
 * Ничего не теряется: очередь лежит на этом компьютере и уйдёт сама.
 */
function OfflineGate({ children }: { children: ReactNode }) {
  const t = useT();
  const now = useNow(10_000);
  const pending = usePendingOps();
  if (!offlineLimitReached(pending, now)) return <>{children}</>;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-10 text-center">
      <CloudOff className="size-10 text-warning" strokeWidth={1.5} aria-hidden />
      <h2 className="text-lg font-semibold">{t("ws.offline.limitTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("ws.offline.limitBody")}</p>
    </div>
  );
}

/** Имя стола совпадает с процессом — «Упаковка» и «Упаковка». */
function sameName(a: string | undefined, b: string): boolean {
  return !!a && a.trim().toLowerCase() === b.trim().toLowerCase();
}
