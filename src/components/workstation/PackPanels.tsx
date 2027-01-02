import { useEffect } from "react";
import { Printer } from "lucide-react";
import { useEditor } from "@/lib/store";
import type { PackSession } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { sizeLabel, useLabelPrinter } from "@/lib/labelPrinter";
import { autoPrintOnce, usePrintMode } from "@/lib/silentPrint";
import { Button } from "@/components/ui/button";
import { QrSvg } from "@/components/table/QrSvg";
import { CodeTail } from "@/components/fulfillment/CodeTail";
import { PrintableLabel } from "./PrintableLabel";
import { PackPhoto } from "./PackView";

/**
 * Строка этикетки: название с площадки бывает в сотню знаков, а строка длиннее
 * 18 знаков на ленте 58×40 мельчит весь текст до нечитаемого, и раскладка его
 * прячет (`planLabel`). Начала хватает, чтобы упаковщик увидел, что этикетка
 * не от этого товара (сдвиг этикеток — `lib/unlabeled.ts`).
 */
const LABEL_LINE_MAX = 18;
function clip(name: string): string {
  const s = name.trim().replace(/\s+/g, " ");
  return s.length > LABEL_LINE_MAX ? `${s.slice(0, LABEL_LINE_MAX - 1).trimEnd()}…` : s;
}

/**
 * Этикетка, которая «вышла из принтера». Печатается сама, как только появилась
 * (если стол не переключили на печать по кнопке): в Chrome с тихой печатью
 * лента выходит без окна, в обычном браузере окно открывается само. Ещё раз —
 * кодом или кнопкой «Печать ещё раз».
 */
export function PackLabel({ code, lines }: { code: string; lines: string[] }) {
  const t = useT();
  const printer = useLabelPrinter();
  const mode = usePrintMode();
  const size = sizeLabel(printer);
  useEffect(() => {
    if (printer.autoPrint) autoPrintOnce(code);
    // Печать — один раз на появление этикетки, правка настройки её не повторяет.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  return (
    <div className="flex items-start gap-2 text-sm text-muted-foreground">
      <PrintableLabel code={code} lines={lines.map(clip)} printer={printer} />
      <Printer className="mt-0.5 size-4 shrink-0" />
      <p>
        {mode === "silent"
          ? t("ws.run.printedSilent", { size })
          : printer.name
            ? t("ws.run.printerOn", { name: printer.name, size })
            : t("ws.run.printerSizeOnly", { size })}
      </p>
    </div>
  );
}

/**
 * Последняя упакованная штука: упаковщик отвлёкся или не расслышал сигнал —
 * открыл и увидел, что именно и с какой этикеткой ушло в короб.
 */
export function LastItemPanel({ session }: { session: PackSession }) {
  const t = useT();
  const products = useEditor((s) => s.products);
  const last = session.units.filter((u) => u.confirmedAt).at(-1);
  const product = last && products.find((p) => p.id === last.productId);
  if (!last || !product) {
    return <p className="text-sm text-muted-foreground">{t("ws.run.lastNone")}</p>;
  }
  return (
    <div className="flex items-center gap-4">
      <PackPhoto product={product} className="w-16 rounded-lg" />
      <div className="min-w-0 flex-1">
        <p className="text-lg font-semibold leading-tight">{product.name}</p>
        <p className="font-mono text-sm text-muted-foreground">{product.sku}</p>
        <p className="text-xs text-muted-foreground">
          <CodeTail code={last.labelCode} />
        </p>
      </div>
      <div className="rounded bg-white p-1.5">
        <QrSvg code={last.labelCode} size={56} showCode={false} />
      </div>
    </div>
  );
}

/**
 * Демо-коды: сканера под рукой нет — клик по коду делает то же, что скан.
 * Показывает ровно то, что сейчас ждёт стол: товар из тары, напечатанную
 * этикетку или короб отгрузки при закрытии. На сервере плашки нет.
 */
export function DemoCodes({
  codes,
  onScan,
}: {
  codes: { code: string; hint: string }[];
  onScan: (code: string) => void;
}) {
  const t = useT();
  if (codes.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{t("ws.demo.title")}</span> ·{" "}
        {t("ws.demo.hint")}
      </p>
      <ul className="flex flex-wrap gap-2">
        {codes.slice(0, 4).map(({ code, hint }) => (
          <li key={code}>
            <Button variant="outline" size="sm" onClick={() => onScan(code)} title={hint}>
              <CodeTail code={code} />
              <span className="max-w-40 truncate text-muted-foreground">{hint}</span>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
