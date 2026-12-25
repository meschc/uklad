import { cn } from "@/lib/utils";
import { UkladIcon } from "./UkladLogo";

/**
 * Логотип с подписью: синий знак и «Уклад» справа. Один компонент на витрину
 * и кабинет, чтобы они не разъехались.
 *
 * Знак всегда синий, фон под ним всегда светлый (Кирилл 25 дек: «фон белый,
 * акцент внутри синий»). На светлом он стоит без подложки, поверх синего и на
 * чёрном меню (`tone="white"`) — в белой плитке, как иконка приложения.
 * `wordless` — один знак, для свёрнутой боковой панели. `slanted` — слово под
 * наклоном знака: только для названия «Уклад», имена складов остаются прямыми.
 */
export function UkladAppTile({
  tone = "blue",
  className,
  image,
}: {
  tone?: "blue" | "white";
  className?: string;
  /** Свой логотип вместо знака Уклада (логотип компании из профиля). */
  image?: string;
}) {
  const tile = tone === "white";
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
        "grid size-9 shrink-0 place-items-center rounded-[10px]",
        tile && "bg-[#FFFFFF]",
        className,
      )}
    >
      <UkladIcon className={tile ? "h-[70%]" : "h-[92%]"} />
    </span>
  );
}

export function UkladLockup({
  label = "Уклад",
  tone = "blue",
  wordless = false,
  className,
  image,
  fit = false,
  onMenu = false,
  slanted = false,
}: {
  label?: string;
  tone?: "blue" | "white";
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
  /** Наклон 15°, как у знака. */
  slanted?: boolean;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 items-center",
        slanted && tone === "blue" ? "gap-0.5" : "gap-2.5",
        className,
      )}
    >
      <UkladAppTile tone={onMenu ? "white" : tone} image={image} />
      {!wordless && (
        <span
          className={cn(
            "font-semibold tracking-[-0.03em]",
            slanted && "-skew-x-[15deg]",
            !fit
              ? "truncate text-[21px] leading-none"
              : label.length <= 10
                ? "text-[21px] leading-none"
                : "line-clamp-2 break-words text-[15px] leading-tight",
            tone === "white" || onMenu
              ? onMenu
                ? "text-menu-foreground"
                : "text-white"
              : "text-foreground",
          )}
        >
          {label}
        </span>
      )}
    </span>
  );
}
