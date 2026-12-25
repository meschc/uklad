import { UkladWordmark } from "@/components/brand/UkladLogo";
import { useT } from "../lib/copy";
import { useLang } from "../lib/lang";
import { BRAND } from "../data/brand";

/** Логотип витрины: знак и слово одним рисунком (`UkladWordmark`). */
export function Logo({
  tone = "blue",
  className,
}: {
  tone?: "blue" | "white";
  className?: string;
}) {
  const t = useT();
  return (
    <UkladWordmark latin={useLang() === "en"} tone={tone} label={t(BRAND)} className={className} />
  );
}
