import { useEffect } from "react";
import { AlertTriangle, ArrowRight, Check, PackageX } from "lucide-react";
import { useEditor } from "@/lib/store";
import { formatAddress } from "@/lib/address";
import type { Product } from "@/lib/types";
import { useT, type TFunc } from "@/lib/i18n";
import { DialogShell } from "@/components/ui/dialog-shell";
import { Button } from "@/components/ui/button";

/**
 * «На полке товар, как поступить?» (ТЗ, разд. 4).
 * Это не геометрическая проверка, а предупреждение перед потерей размещений:
 * правку плана мы не запрещаем, а спрашиваем, что делать с товаром.
 */
export function GoodsConflictDialog() {
  const conflict = useEditor((s) => s.pendingConflict);
  const result = useEditor((s) => s.conflictResult);
  const products = useEditor((s) => s.products);
  const warehouse = useEditor((s) => s.warehouse);
  const placements = useEditor((s) => s.placements);
  const boxes = useEditor((s) => s.boxes);
  const pallets = useEditor((s) => s.pallets);
  const resolve = useEditor((s) => s.resolveConflict);
  const cancel = useEditor((s) => s.cancelConflict);
  const t = useT();

  useEffect(() => {
    if (!conflict && !result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [conflict, result, cancel]);

  if (!conflict && !result) return null;

  const byId = (id: string) => products.find((p) => p.id === id);
  // Тара в этих местах: код, где стоит и сколько в ней штук.
  const carriers = (ids: readonly string[]) => [
    ...boxes
      .filter((b) => ids.includes(b.id))
      .map((b) => ({ ...b, qty: b.lines.reduce((n, l) => n + l.qty, 0) })),
    ...pallets.filter((p) => ids.includes(p.id)).map((p) => ({ ...p, qty: 0 })),
  ];
  const standing = conflict ? carriers([...conflict.boxIds, ...conflict.palletIds]) : [];

  return (
    <DialogShell>
      {conflict ? (
        <>
          {/* Шапка в едином языке алертов: штриховка hazard-stripes + иконка.
                Список ниже оставляем на чистом фоне — не спорит с текстом. */}
          <div className="hazard-stripes flex gap-3 bg-warning-fill/15 px-5 py-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-warning-fill/25 text-warning-ink">
              <AlertTriangle className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t("conflict.title")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("conflict.subtitle", {
                  title: t(conflict.titleKey, conflict.titleVars),
                  phrase: lostPhrase(t, conflict.productIds.length, standing.length),
                })}
              </p>
              {standing.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">{t("conflict.carriers")}</p>
              )}
            </div>
          </div>

          <ul className="scrollbar-thin max-h-52 overflow-y-auto border-y border-border bg-muted/30 px-5 py-2">
            {conflict.productIds.map((id) => {
              const p = byId(id);
              if (!p) return null;
              const addr = placements[id];
              return (
                <li key={id} className="flex items-center justify-between gap-2 py-1 text-xs">
                  <span className="truncate">{p.name}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {(addr && formatAddress(warehouse, addr)) ?? "—"}
                  </span>
                </li>
              );
            })}
            {standing.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-1 text-xs">
                <span className="truncate">
                  <span className="font-mono">{c.barcode}</span>
                  {c.qty > 0 && ` · ${t("conflict.qty", { n: c.qty })}`}
                </span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {(c.address && formatAddress(warehouse, c.address)) ?? "—"}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-2 px-5 py-4">
            {/* Переставить программа может только назначенное место товара:
                тару на новое место несут руками. */}
            {conflict.productIds.length > 0 && (
              <Button size="sm" onClick={() => resolve("relocate")}>
                <ArrowRight className="size-3.5" />
                {t("conflict.relocate")}
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => resolve("unplace")}>
              <PackageX className="size-3.5" />
              {t("conflict.unplace")}
            </Button>
            <Button size="sm" variant="ghost" onClick={cancel}>
              {t("conflict.cancel")}
            </Button>
          </div>
        </>
      ) : (
        result && (
          <ResultView
            result={result}
            codes={carriers(result.carriers).map((c) => c.barcode)}
            byId={byId}
            onClose={cancel}
          />
        )
      )}
    </DialogShell>
  );
}

function ResultView({
  result,
  codes,
  byId,
  onClose,
}: {
  result: { moved: string[]; failed: string[] };
  /** Коды тары, которая осталась без места. */
  codes: string[];
  byId: (id: string) => Product | undefined;
  onClose: () => void;
}) {
  const warehouse = useEditor((s) => s.warehouse);
  const placements = useEditor((s) => s.placements);
  const t = useT();
  const ok = result.failed.length + codes.length === 0;

  return (
    <>
      <div
        className={
          ok ? "flex gap-3 px-5 py-4" : "hazard-stripes flex gap-3 bg-warning-fill/15 px-5 py-4"
        }
      >
        <div
          className={
            ok
              ? "flex size-9 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"
              : "flex size-9 shrink-0 items-center justify-center rounded-full bg-warning-fill/25 text-warning-ink"
          }
        >
          {ok ? <Check className="size-4" /> : <AlertTriangle className="size-4" />}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {ok ? t("conflict.movedTitle") : t("conflict.partialTitle")}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ok
              ? t("conflict.movedAll", { n: result.moved.length })
              : t("conflict.partial", {
                  moved: result.moved.length,
                  failed: result.failed.length + codes.length,
                })}
          </p>
        </div>
      </div>

      <ul className="scrollbar-thin max-h-52 overflow-y-auto border-y border-border bg-muted/30 px-5 py-2">
        {[...result.moved, ...result.failed].map((id) => {
          const p = byId(id);
          if (!p) return null;
          const addr = placements[id];
          const place = addr ? formatAddress(warehouse, addr) : null;
          return (
            <li key={id} className="flex items-center justify-between gap-2 py-1 text-xs">
              <span className="truncate">{p.name}</span>
              {place ? (
                <span className="shrink-0 font-mono text-xs text-primary">{place}</span>
              ) : (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("conflict.noPlace")}
                </span>
              )}
            </li>
          );
        })}
        {codes.map((code) => (
          <li key={code} className="flex items-center justify-between gap-2 py-1 text-xs">
            <span className="truncate font-mono">{code}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{t("conflict.noPlace")}</span>
          </li>
        ))}
      </ul>

      <div className="flex justify-end px-5 py-3">
        <Button size="sm" onClick={onClose}>
          {t("conflict.done")}
        </Button>
      </div>
    </>
  );
}

/** «место потеряет 1 товар и 2 тары» / «N products and N containers will lose their spots». */
function lostPhrase(t: TFunc, goods: number, carriers: number): string {
  const n = goods + carriers;
  const parts = [
    goods && `${goods} ${t.plural(goods, ["товар", "товара", "товаров"], ["product", "products"])}`,
    carriers &&
      `${carriers} ${t.plural(carriers, ["тара", "тары", "тар"], ["container", "containers"])}`,
  ].filter(Boolean);
  if (t.lang === "en")
    return `${parts.join(" and ")} will lose ${n === 1 ? "its spot" : "their spots"}`;
  const one = parts.length === 1 && n % 10 === 1 && n % 100 !== 11;
  return `место ${one ? "потеряет" : "потеряют"} ${parts.join(" и ")}`;
}
