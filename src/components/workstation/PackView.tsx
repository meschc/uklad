import type { ReactNode } from "react";
import { Package } from "lucide-react";
import type { Product } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CodeTail, CodeText } from "@/components/fulfillment/CodeTail";

/** Фото товара целиком, не обрезая: у карточек площадок по краям надписи. */
export function PackPhoto({ product, className }: { product?: Product; className: string }) {
  const box = cn("aspect-square shrink-0 border border-border", className);
  return product?.imageUrl ? (
    <img src={product.imageUrl} alt="" className={cn(box, "bg-white object-contain")} />
  ) : (
    <span className={cn(box, "grid place-items-center bg-muted text-muted-foreground")}>
      <Package className="size-1/4" />
    </span>
  );
}

/**
 * Имя товара — самое крупное на экране (Кирилл 02.01.2027: важнее не что
 * делаю, а какой товар в руках). Название с площадки бывает огромным: длинное
 * мельче и до четырёх строк: размер и цвет площадки пишут в конце.
 */
export function PackName({ product, note }: { product: Product; note?: ReactNode }) {
  return (
    <div>
      <p
        title={product.name}
        className={cn(
          "break-words pb-1 font-semibold leading-[1.1] tracking-tight",
          product.name.length > 45
            ? "line-clamp-4 text-2xl md:text-4xl"
            : "line-clamp-3 text-3xl md:text-5xl",
        )}
      >
        {product.name}
      </p>
      <p className="mt-1 text-lg text-muted-foreground">
        {product.sku}
        {note}
      </p>
    </div>
  );
}

/** Что сделать сейчас: мельче товара, при ошибке — цветом сигнала. */
export function PackAction({ text, tone }: { text: string; tone?: "warn" | "error" }) {
  return (
    <div
      role={tone ? "alert" : "status"}
      className={cn(
        "rounded-2xl px-5 py-4 text-xl font-semibold leading-snug md:text-2xl",
        tone === "error"
          ? "bg-destructive text-destructive-foreground"
          : tone === "warn"
            ? "bg-warning text-black"
            : "bg-muted",
      )}
    >
      <CodeText text={text} />
    </div>
  );
}

/** Откуда, куда и сколько: одной строкой под действием. */
export function PackFacts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-9 gap-y-2">
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-base text-muted-foreground">{it.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Сколько видов товара помещается без прокрутки: крупно и мельче. */
const BIG_ROWS = 4;
const SMALL_ROWS = 6;

/** Что ещё лежит в таре: упаковщик берёт любую штуку отсюда. */
export function PackLeft({
  rows,
  tote,
}: {
  rows: { id: string; product?: Product; n: number }[];
  tote: string;
}) {
  const t = useT();
  const big = rows.length <= BIG_ROWS;
  const shown = big || rows.length <= SMALL_ROWS + 1 ? rows : rows.slice(0, SMALL_ROWS);
  const rest = rows.length - shown.length;
  return (
    <div className={cn("flex w-full flex-col", big ? "gap-5" : "gap-3")}>
      <h2 className="text-lg text-muted-foreground">
        {t("ws.run.left")} <CodeTail code={tote} />
      </h2>
      <ul className={cn("flex flex-col", big ? "gap-5" : "gap-3")}>
        {shown.map(({ id, product, n }) => (
          <li key={id} className="flex items-center gap-5">
            <PackPhoto
              product={product}
              className={cn("rounded-xl", big ? "w-20 md:w-[7.5rem]" : "w-16")}
            />
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "font-semibold leading-tight",
                  big ? "line-clamp-2 text-lg md:text-2xl" : "truncate text-lg",
                )}
              >
                {product?.name ?? id}
              </p>
              <p className="text-base text-muted-foreground">{product?.sku}</p>
            </div>
            <span
              className={cn(
                "font-semibold tabular-nums",
                big ? "text-3xl md:text-4xl" : "text-2xl",
              )}
            >
              {n}
            </span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="text-lg text-muted-foreground">{t("ws.run.leftMore", { n: rest })}</p>
      )}
    </div>
  );
}
