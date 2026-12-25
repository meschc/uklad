import { useMemo, useState } from "react";
import { Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CustomServiceKind, ServiceKind } from "@/lib/types";
import { useEditor } from "@/lib/store";
import {
  allServices,
  isCustomKind,
  isServiceOn,
  isServiceOnAt,
  operationLog,
  serviceReport,
} from "@/lib/operations";
import { useT, type MsgKey } from "@/lib/i18n";
import { nowMs } from "@/lib/utils";
import { Segmented } from "@/components/ui/segmented";
import { SortTh, useDataTable } from "@/components/ui/data-table";
import { EmptyState } from "./ScreenShell";
import { useWithArchive } from "@/lib/store/archive";
import { ArchiveNote } from "./ArchiveNote";
import { ReportExport } from "./ReportExport";
import { useServiceName } from "./useServiceName";
import { ServiceEditPanel } from "./ServiceEditPanel";
import { serviceNote } from "./serviceNote";
import { PriceInput } from "./PriceInput";
import { CellCheck } from "@/components/ui/table-cells";
import { useStorageEntries } from "./useStorageEntries";
import { Select } from "@/components/ui/select";
import { DateRangePicker } from "@/components/ui/date-picker";
import { toIso, type DateRange } from "@/components/ui/dates";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";

/**
 * Вкладки «Услуги» и «Отчёт» экрана операций. Вынесены отдельно: это
 * настройка и расчёт, а не работа смены, и меняются они по другим причинам.
 */

const money = (n: number, lang: string) =>
  n.toLocaleString(lang === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 2 });

/** Какие операции склад оказывает и почём — по строке на услугу. */
export function ServicesPanel() {
  const t = useT();
  const svcName = useServiceName();
  const settings = useEditor((s) => s.serviceSettings);
  const setEnabled = useEditor((s) => s.setServiceEnabled);
  const setPrice = useEditor((s) => s.setServicePrice);
  const setTwoStage = useEditor((s) => s.setTwoStageReceiving);
  const removeCustom = useEditor((s) => s.removeCustomService);
  const restoreCustom = useEditor((s) => s.restoreCustomService);
  const notify = useEditor((s) => s.notify);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ServiceKind | null>(null);
  // Без начальной сортировки: порядок каталога — порядок работы склада.
  const svcTable = useDataTable(allServices(settings), [
    { id: "price", value: (s) => settings.prices?.[s.kind] },
  ]);
  const removeService = (kind: CustomServiceKind) => {
    const service = settings.custom?.find((c) => c.kind === kind);
    removeCustom(kind);
    if (service)
      notify("success", "ops.custom.removed", {
        vars: { name: service.name },
        undo: () => restoreCustom(service),
      });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Без рамки (Кирилл 28.11): настройка — строка с флажком, а не карточка. */}
      <div className="flex items-start gap-2.5 py-1">
        <span className="mt-0.5">
          <CellCheck
            checked={!!settings.twoStageReceiving}
            onChange={() => setTwoStage(!settings.twoStageReceiving)}
            label={t("ops.services.twoStage")}
          />
        </span>
        <button
          type="button"
          className="text-left"
          onClick={() => setTwoStage(!settings.twoStageReceiving)}
        >
          <span className="block text-sm font-medium">{t("ops.services.twoStage")}</span>
          <span className="block text-xs text-muted-foreground">
            {t("ops.services.twoStageHint")}
          </span>
        </button>
      </div>
      {/* Кнопка над списком, форма — панелью справа (Кирилл 13 ноя): так
          действие видно сразу, а не после прокрутки всего каталога. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t("ops.services.hint")}</p>
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus /> {t("ops.custom.add")}
        </Button>
      </div>
      {/* Каталог — той же таблицей ДС, что и остальные экраны (Кирилл 28.11:
          «и на пк, и на мобилке такую же таблицу, для консистентности»).
          Строка открывает правку услуги; флажок, цена и кнопки — свои. */}
      <Table>
        <TableHeader>
          <Th>{t("ops.services.col.name")}</Th>
          <SortTh table={svcTable.table} id="price" align="right">
            {t("ops.services.col.price")}
          </SortTh>
          <Th>{t("ops.services.col.unit")}</Th>
          <Th />
        </TableHeader>
        <tbody>
          {svcTable.rows.map((s) => {
            const on = isServiceOn(settings, s.kind);
            const unit = t(`ops.unit.${s.unit}` as MsgKey);
            const price = settings.prices?.[s.kind];
            const note = serviceNote(settings, s.kind, t);
            return (
              <Tr key={s.kind} onOpen={() => setEditing(s.kind)}>
                {/* Описание переносится по 60 знаков (правило 50–70): длинное
                    растягивало таблицу на весь экран (Кирилл 28.11). */}
                <Td max="text">
                  <span className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5">
                      <CellCheck
                        checked={on}
                        onChange={() => setEnabled(s.kind, !on)}
                        label={svcName(s.kind)}
                      />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span>{svcName(s.kind)}</span>
                      {note && (
                        <span className="text-pretty text-xs text-muted-foreground">{note}</span>
                      )}
                    </span>
                  </span>
                </Td>
                <Td align="right" data-label={t("ops.services.price", { unit })}>
                  <PriceInput
                    key={`${s.kind}:${price ?? ""}`}
                    value={price}
                    label={t("ops.services.price", { unit })}
                    placeholder={t("ops.services.noPrice")}
                    onCommit={(n) => {
                      setPrice(s.kind, n);
                      // Ввод цены включает услугу: цена у выключенной — тупик,
                      // человек не поймёт, почему услуга не идёт в счёт. Выключение
                      // цену не стирает (Кирилл 22.11).
                      if (n != null && !on) setEnabled(s.kind, true);
                    }}
                  />
                </Td>
                <Td nowrap muted desktop data-label={t("ops.services.col.unit")}>
                  ₽ / {unit}
                </Td>
                {/* На телефоне правку открывает нажатие на карточку — карандаш
                    своей строкой там лишний; остаётся только «удалить» у своих. */}
                <Td align="right" nowrap desktop={!isCustomKind(s.kind)}>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="max-md:hidden"
                    aria-label={t("ops.edit.title")}
                    title={t("ops.edit.title")}
                    onClick={() => setEditing(s.kind)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  {isCustomKind(s.kind) && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      tone="destructive"
                      aria-label={t("ops.custom.remove")}
                      title={t("ops.custom.remove")}
                      onClick={() => isCustomKind(s.kind) && removeService(s.kind)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
      {adding && <ServiceEditPanel onClose={() => setAdding(false)} />}
      {editing && <ServiceEditPanel kind={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

type Period = "7" | "30" | "all" | "custom";
const DAY = 24 * 60 * 60 * 1000;

/** Отчёт по услугам за период — основа счёта продавцу. */
export function ReportPanel({ onOpenServices }: { onOpenServices?: () => void } = {}) {
  const t = useT();
  const svcName = useServiceName();
  const settings = useEditor((s) => s.serviceSettings);
  // Счёт за всё время — с архивом старше 7 дней (`store/archive.ts`).
  const tasks = useWithArchive("tasks");
  const pallets = useEditor((s) => s.pallets);
  const boxes = useEditor((s) => s.boxes);
  const receivingEvents = useWithArchive("receivingEvents");
  const requests = useWithArchive("requests");
  const shipments = useWithArchive("shipments");
  const products = useEditor((s) => s.products);
  const outboundBoxes = useWithArchive("outboundBoxes");
  const expectedShipments = useWithArchive("expectedShipments");
  const partners = useEditor((s) => s.warehouse.partners);
  const [period, setPeriod] = useState<Period>("30");
  // Свой период — календарём (Кирилл 13 ноя): счёт продавцу выставляют за
  // месяц или с даты прошлого счёта, а не «за 30 дней от сегодня».
  const [custom, setCustom] = useState<DateRange>();
  const [partnerId, setPartnerId] = useState("");

  const range = useMemo(() => {
    const now = nowMs();
    const [from, to] =
      period === "custom" && custom
        ? [new Date(`${custom.from}T00:00`).getTime(), new Date(`${custom.to}T23:59:59`).getTime()]
        : [period === "all" ? 0 : now - Number(period) * DAY, now];
    return { from, to };
  }, [period, custom]);
  // Сутки хранения пишет сервер — их в журнал добавляем отдельно (`storage.ts`).
  const storage = useStorageEntries(range.from, range.to);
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
  const { report, entries } = useMemo(() => {
    const { from, to } = range;
    const pid = partnerId || undefined;
    return {
      report: serviceReport(log, settings, { from, to, partnerId: pid }),
      // Те же операции, что попали в отчёт: окно, продавец и услуга, включённая
      // в момент операции.
      entries: log.filter(
        (e) =>
          e.at >= from &&
          e.at <= to &&
          (!pid || e.partnerId === pid) &&
          isServiceOnAt(settings, e.kind, e.at),
      ),
    };
  }, [log, settings, range, partnerId]);
  const repTable = useDataTable(report.rows, [
    { id: "qty", value: (r) => r.qty },
    { id: "price", value: (r) => r.price },
    { id: "sum", value: (r) => r.sum },
  ]);

  return (
    <div className="flex flex-col gap-4">
      {period === "all" && <ArchiveNote />}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          size="md"
          value={period === "custom" ? ("" as Period) : period}
          onChange={setPeriod}
          options={[
            { value: "7", label: t("ops.report.period.7") },
            { value: "30", label: t("ops.report.period.30") },
            { value: "all", label: t("ops.report.period.all") },
          ]}
        />
        <DateRangePicker
          value={custom}
          active={period === "custom"}
          onChange={(r) => {
            setCustom(r);
            setPeriod("custom");
          }}
          lang={t.lang}
          max={toIso(new Date())}
          placeholder={t("ops.report.period.custom")}
          aria-label={t("ops.report.period.custom")}
        />
        <Select
          className="w-56"
          value={partnerId}
          onChange={(e) => setPartnerId(e.target.value)}
          aria-label={t("ops.task.partner")}
        >
          <option value="">{t("ops.report.allPartners")}</option>
          {(partners ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {report.rows.length > 0 && (
          <ReportExport
            report={report}
            entries={entries}
            from={range.from}
            to={range.to}
            partnerId={partnerId || undefined}
          />
        )}
      </div>

      {report.rows.length === 0 ? (
        <EmptyState icon={<Receipt className="size-5" />} title={t("ops.report.empty")} />
      ) : (
        <Table fill>
          <TableHeader>
            <Th>{t("ops.report.service")}</Th>
            <SortTh table={repTable.table} id="qty" align="right">
              {t("ops.report.qty")}
            </SortTh>
            <SortTh table={repTable.table} id="price" align="right" desktop>
              {t("ops.report.price")}
            </SortTh>
            <SortTh table={repTable.table} id="sum" align="right">
              {t("ops.report.sum")}
            </SortTh>
          </TableHeader>
          <tbody className="tabular-nums">
            {repTable.rows.map((r) => (
              <Tr key={r.key}>
                <Td>{svcName(r.kind)}</Td>
                <Td align="right">{money(r.qty, t.lang)}</Td>
                <Td desktop nowrap align="right">
                  {r.price == null
                    ? "—"
                    : `${money(r.price, t.lang)} ₽ / ${t(`ops.unit.${r.unit}` as MsgKey)}`}
                </Td>
                <Td align="right">{r.sum == null ? "—" : `${money(r.sum, t.lang)} ₽`}</Td>
              </Tr>
            ))}
          </tbody>
          <tfoot>
            <Tr total>
              <Td colSpan={2}>{t("ops.report.total")}</Td>
              <Td desktop />
              <Td num>{money(report.total, t.lang)} ₽</Td>
            </Tr>
          </tfoot>
        </Table>
      )}
      {report.unpriced && (
        // Ссылка ведёт туда, где цены задают (Кирилл 22.11: «если пишешь
        // «на вкладке услуги» — сделай полноценную ссылку»).
        <p className="text-xs text-muted-foreground">
          {t("ops.report.unpriced")}{" "}
          <button
            type="button"
            className="text-primary underline-offset-4 hover:underline"
            onClick={onOpenServices}
          >
            {t("ops.report.toServices")}
          </button>
        </p>
      )}
      {/* Как считается хранение — в описании услуги, здесь только о загрузке. */}
      {(isServiceOn(settings, "storage_pallet") || isServiceOn(settings, "storage_box")) &&
        storage.status !== "ready" && (
          <p className="text-xs text-muted-foreground">
            {t(
              storage.status === "failed"
                ? "ops.report.storageFailed"
                : "ops.report.storageLoading",
            )}
          </p>
        )}
    </div>
  );
}
