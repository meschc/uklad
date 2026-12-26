import { focusAfterNav } from "@/lib/focusTarget";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CloudDownload, Loader2, X } from "lucide-react";
import { useEditor } from "@/lib/store";
import { EMPTY_ARRAY } from "@/lib/utils";
import { useWarehouseProducts } from "@/lib/warehouseProducts";
import { catalogRepository } from "@/lib/data";
import { connectorsRepository, type ServerConnection } from "@/lib/data/connectorsRepository";
import { connectorTransport } from "@/lib/connectors";
import { fetchOzonCatalog, type OzonCard } from "@/lib/connectors/ozonCatalog";
import { planOzonImport, type OzonRow } from "@/lib/ozonImport";
import type { ImportPlan } from "@/lib/importProducts";
import { useCommand } from "@/lib/useCommand";
import { useT, type MsgKey, type TFunc } from "@/lib/i18n";
import { dimsText } from "@/lib/address";
import { DialogFooter, DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Table, TableHeader, Th, Tr, Td } from "@/components/ui/table";
import { ImportActions } from "./ImportParts";

const PREVIEW_ROWS = 200;

/**
 * Импорт карточек из Ozon (узел int-ozon-product-import, Кирилл 26.12: «он
 * должен быть сразу»). Подключение магазина → весь каталог → предпросмотр
 * «добавится / допишем / без изменений / пропуск» → запись одной пачкой через
 * тот же `importMany`, что у файла. Пока каталог не скачан целиком, ничего не
 * пишется; повтор безопасен. Остатки импорт не трогает.
 */
export function OzonImportDialog({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const t = useT();
  const products = useWarehouseProducts();
  const partners = useEditor((s) => s.warehouse.partners ?? EMPTY_ARRAY);
  const goToView = useEditor((s) => s.goToView);

  const [conns, setConns] = useState<ServerConnection[] | null>(null);
  const [listError, setListError] = useState<MsgKey | null>(null);
  const [account, setAccount] = useState("");
  const [cards, setCards] = useState<{ of: string; list: OzonCard[] } | null>(null);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [fetchError, setFetchError] = useState<MsgKey | null>(null);

  useEffect(() => {
    let live = true;
    void connectorsRepository.list().then((res) => {
      if (!live) return;
      if (!res.ok) return setListError(res.error);
      const ozon = res.data.filter((c) => c.system === "ozon");
      setConns(ozon);
      setAccount(ozon[0]?.id ?? "");
    });
    return () => {
      live = false;
    };
  }, []);

  const conn = conns?.find((c) => c.id === account);
  const partnerName = (id: string | null) =>
    id ? (partners.find((p) => p.id === id)?.name ?? null) : t("ozonImport.ownGoods");
  // Продавец подключения, которого на этом складе нет: его товары завести некому.
  const lostPartner = !!conn?.partnerId && !partners.some((p) => p.id === conn.partnerId);

  const result = useMemo(
    () =>
      cards && conn && cards.of === conn.id
        ? planOzonImport(cards.list, products, conn.partnerId ?? undefined)
        : null,
    [cards, conn, products],
  );
  const ready = result ? result.counts.create + result.counts.fill : 0;

  const fetchCatalog = async () => {
    if (!conn) return;
    setFetchError(null);
    setCards(null);
    setLoaded(0);
    const res = await fetchOzonCatalog(connectorTransport, conn.id, setLoaded);
    setLoaded(null);
    if (!res.ok) return setFetchError(res.error);
    setCards({ of: conn.id, list: res.data });
  };

  const load = useCommand((plan: ImportPlan) => catalogRepository.importMany(plan), {
    exclusive: true,
  });
  const doImport = async () => {
    if (!result) return;
    const res = await load.run(result.plan);
    if (res.ok) onClose();
  };

  return (
    <DialogShell size="2xl" scroll onClose={onClose}>
      <DialogHeader align="start">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label={t("ozonImport.back")}>
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <p className="text-sm font-semibold">{t("ozonImport.title")}</p>
            <p className="text-xs text-muted-foreground">{t("ozonImport.subtitle")}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </DialogHeader>

      <div className="flex flex-col gap-3 px-5 py-4">
        {listError && <FormError>{t(listError)}</FormError>}
        {!conns && !listError && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("data.busy")}
          </p>
        )}
        {conns && conns.length === 0 && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted-foreground">{t("ozonImport.noConnection")}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                goToView("integrations");
                focusAfterNav("integration-ozon");
              }}
            >
              {t("integr.key.open")}
            </Button>
          </div>
        )}
        {conns && conns.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              size="sm"
              className="w-72"
              value={account}
              aria-label={t("ozonImport.connection")}
              onChange={(e) => {
                setAccount(e.target.value);
                setCards(null);
                setFetchError(null);
              }}
            >
              {conns.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.label} · ${partnerName(c.partnerId) ?? t("ozonImport.lostPartner")}`}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              variant={result ? "outline" : "default"}
              disabled={!conn || lostPartner || loaded !== null}
              onClick={fetchCatalog}
            >
              {loaded !== null ? (
                <Loader2 className="animate-spin" />
              ) : (
                <CloudDownload className="size-3.5" />
              )}
              {loaded !== null
                ? t("ozonImport.loading", { n: loaded })
                : result
                  ? t("ozonImport.reload")
                  : t("ozonImport.load")}
            </Button>
          </div>
        )}
        {lostPartner && <FormError>{t("ozonImport.lostPartnerHint")}</FormError>}
        {fetchError && <FormError>{t(fetchError)}</FormError>}
        {result && result.rows.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("ozonImport.empty")}</p>
        )}
        {result && result.rows.length > 0 && <OzonPreview rows={result.rows} t={t} />}
      </div>

      {load.error && (
        <FormError className="shrink-0 border-t border-border px-5 py-2.5">
          {t(load.error)}
        </FormError>
      )}

      <DialogFooter spread>
        <span className="text-xs text-muted-foreground">
          {result ? t("ozonImport.footer", { ...result.counts }) : " "}
        </span>
        <ImportActions
          ready={ready}
          pending={load.pending}
          failed={!!load.error}
          onCancel={onClose}
          onImport={doImport}
          t={t}
        />
      </DialogFooter>
    </DialogShell>
  );
}

const FILL_KEY = {
  barcode: "ozonImport.fill.barcode",
  codes: "ozonImport.fill.codes",
  image: "ozonImport.fill.image",
  dims: "ozonImport.fill.dims",
  weight: "ozonImport.fill.weight",
} as const;

function What({ row, t }: { row: OzonRow; t: TFunc }) {
  const main =
    row.action === "create"
      ? t("ozonImport.act.create")
      : row.action === "fill"
        ? t("ozonImport.act.fill", { what: row.fills.map((f) => t(FILL_KEY[f])).join(", ") })
        : row.action === "same"
          ? t("ozonImport.act.same")
          : t("ozonImport.act.skip");
  return (
    <span className="flex flex-col">
      <span className="inline-flex items-center gap-1">
        {(row.action === "create" || row.action === "fill") && (
          <Check className="size-3.5 text-success" />
        )}
        {main}
      </span>
      {row.note && (
        <span className="text-xs text-muted-foreground">
          {t(row.note, { sku: row.stockSku ?? "" })}
        </span>
      )}
    </span>
  );
}

function OzonPreview({ rows, t }: { rows: OzonRow[]; t: TFunc }) {
  return (
    <section>
      <Table size="sm" fill>
        <TableHeader>
          <Th>{t("import.col.status")}</Th>
          <Th>{t("table.col.sku")}</Th>
          <Th>{t("table.col.name")}</Th>
          <Th>{t("table.col.barcode")}</Th>
          <Th>{t("table.col.dims")}</Th>
        </TableHeader>
        <tbody>
          {rows.slice(0, PREVIEW_ROWS).map((r) => (
            <Tr key={r.card.offerId}>
              <Td>
                <What row={r} t={t} />
              </Td>
              <Td mono muted>
                {r.card.offerId}
              </Td>
              <Td>{r.card.name || "—"}</Td>
              <Td mono muted>
                {r.card.barcodes[0] ?? "—"}
              </Td>
              <Td num muted align="left">
                {dimsText(r.card) ?? "—"}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {rows.length > PREVIEW_ROWS && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t("ozonImport.previewCut", { shown: PREVIEW_ROWS, total: rows.length })}
        </p>
      )}
    </section>
  );
}
