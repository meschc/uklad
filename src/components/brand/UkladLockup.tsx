import { cn } from "@/lib/utils";
import { UkladIcon } from "./UkladLogo";

/**
 * Знак с подписью для кабинета: справа — имя склада, прямым шрифтом. Логотип
 * «Уклад» целиком, для витрины, — `UkladWordmark`.
 *
 * Знак синий, фон под ним светлый (Кирилл 25 дек: «фон белый, акцент внутри
 * синий»). На светлом он стоит без подложки, на чёрном меню (`onMenu`) — в
 * белой плитке, как иконка приложения. `wordless` — один знак, для свёрнутой
 * боковой панели.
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
      <UkladAppTile tone={onMenu ? "white" : "blue"} image={image} />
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
