import { cn } from "@/lib/utils";
import { UkladIcon } from "./UkladLogo";

/**
 * Знак с подписью для кабинета: справа — имя склада, прямым шрифтом. Логотип
 * «Уклад» целиком, для витрины, — `UkladWordmark`.
 *
 * Знак без слова «Уклад» — всегда иконка: белый на градиенте `brand-glow`, со
 * скруглением как у приложений iOS (Кирилл 28 дек). На светлом и на чёрном меню
 * она одна и та же. `wordless` — одна иконка, для свёрнутой боковой панели.
 */
export function UkladAppTile({
  className,
  image,
}: {
  className?: string;
  /** Свой логотип вместо знака Уклада (логотип компании из профиля). */
  image?: string;
}) {
  if (image) {
    return (
      <img
        src={image}
        alt=""
        aria-hidden
        className={cn("size-9 shrink-0 rounded-[10px] object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "brand-mark brand-icon brand-glow flex size-9 shrink-0 items-center justify-center",
        className,
      )}
    >
      <UkladIcon tone="white" className="h-[62%]" />
    </span>
  );
}

export function UkladLockup({
  label = "Уклад",
  wordless = false,
  className,
  image,
  fit = false,
  onMenu = false,
}: {
  label?: string;
  wordless?: boolean;
  /**
   * Название целиком, без многоточия: длинное — мельче и до двух строк.
   * Так в меню видно полное имя склада, а не «Логопарк Ше…».
   */
  fit?: boolean;
  className?: string;
  image?: string;
  /** Подпись на чёрном меню кабинета — светлая. */
  onMenu?: boolean;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <UkladAppTile image={image} />
      {!wordless && (
        <span
          className={cn(
            "font-semibold tracking-[-0.03em]",
            !fit
              ? "truncate text-[21px] leading-none"
              : label.length <= 10
                ? "text-[21px] leading-none"
                : "line-clamp-2 break-words text-[15px] leading-tight",
            onMenu ? "text-menu-foreground" : "text-foreground",
          )}
        >
          {label}
        </span>
      )}
    </span>
  );
}
