import type { ReactNode } from "react";
import { Package } from "lucide-react";
import type { Box, GuideTote, Product } from "@/lib/types";
import { type TFunc } from "@/lib/i18n";
import { formatBarcode } from "@/lib/barcodeFormat";
import { TOTE_MARK } from "@/lib/receivingGuide";
import { Button } from "@/components/ui/button";

/** Главное на экране приёмщика — крупно по центру, пояснения вокруг мельче. */
export function GuideHero({ above, big, below }: { above?: string; big: string; below?: string }) {
  return (
    <div
      role="status"
      className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center text-lg text-muted-foreground"
    >
      {above && <p className="text-balance">{above}</p>}
      <p className="text-balance text-5xl font-semibold leading-none tracking-tight text-foreground">
        {big}
      </p>
      {below && <p className="text-balance">{below}</p>}
    </div>
  );
}

/** Товар в руках: мельче подсказки, чтобы только свериться. */
export function GuideProduct({ product, note }: { product: Product; note: string }) {
  return (
    <div className="flex items-center gap-3">
      {product.imageUrl ? (
        <img src={product.imageUrl} alt="" className="size-16 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Package className="size-7" />
        </span>
      )}
      <div className="min-w-0">
        <p className="line-clamp-3 text-base font-medium leading-snug">{product.name}</p>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
    </div>
  );
}

/** Какую тару закрыть: все назначенные приёмщиком, с цветом типа и счётом. */
export function CloseList({
  totes,
  boxes,
  title,
  missing,
  onPick,
  onBack,
  t,
}: {
  totes: readonly GuideTote[];
  boxes: readonly Box[];
  title: string;
  /** Сколько штук ещё не хватает заказам этой тары. */
  missing: (boxId: string) => number;
  onPick: (tote: GuideTote) => void;
  onBack: () => void;
  t: TFunc;
}) {
  const row = (tote: GuideTote): ReactNode => {
    const box = boxes.find((b) => b.id === tote.boxId);
    if (!box) return null;
    const wait = tote.kind === "store" ? 0 : missing(tote.boxId);
    return (
      <button
        key={tote.boxId}
        type="button"
        className="flex min-h-14 items-center gap-3 rounded-lg border border-border px-3 py-2 text-left hover:bg-wash"
        onClick={() => onPick(tote)}
      >
        <span
          aria-hidden
          className="size-4 shrink-0 rounded-full"
          style={{ backgroundColor: `hsl(var(${TOTE_MARK[tote.kind].token}))` }}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{t(`recv.guide.kind.${tote.kind}`)}</span>
          <span className="block text-sm text-muted-foreground">
            {formatBarcode(box.barcode)}
            {tote.target && ` · ${tote.target}`}
          </span>
          {wait > 0 && (
            <span className="block text-sm text-warning-ink">
              {t("recv.guide.missing", { n: wait })}
            </span>
          )}
        </span>
        <span className="shrink-0 tabular-nums">
          {t("recv.guide.pcs", { n: box.lines.reduce((n, l) => n + l.qty, 0) })}
        </span>
      </button>
    );
  };
  return (
    <>
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="flex flex-1 flex-col gap-2">{totes.map(row)}</div>
      <Button variant="outline" size="lg" onClick={onBack}>
        {t("recv.guide.back")}
      </Button>
    </>
  );
}
