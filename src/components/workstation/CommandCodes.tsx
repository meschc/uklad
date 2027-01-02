import { QrSvg } from "@/components/table/QrSvg";
import { deskCommandCode, type DeskCommand } from "@/lib/deskCommands";

export interface CommandCode {
  /** Команда стола или готовый код (перерыв). */
  code: DeskCommand | { raw: string };
  label: string;
  onSelect: () => void;
}

/**
 * Кнопки стола с QR-кодом: навёл сканер на монитор — сработало, мышью тоже
 * можно. Стоят с разрывом, чтобы сканер не зацепил соседний код.
 */
export function CommandCodes({ items }: { items: CommandCode[] }) {
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-3">
      {items.map((it) => {
        const code = typeof it.code === "string" ? deskCommandCode(it.code) : it.code.raw;
        return (
          <button
            key={code}
            type="button"
            aria-label={it.label}
            className="flex min-h-11 items-center gap-3 rounded-2xl border border-border p-2.5 pr-5 text-left text-lg font-semibold leading-tight hover:bg-wash focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:px-4"
            onClick={(e) => {
              // Фокус на кнопке ловил бы пробел и Enter следующего скана.
              e.currentTarget.blur();
              it.onSelect();
            }}
          >
            <QrSvg
              code={code}
              size={88}
              showCode={false}
              className="overflow-hidden rounded-lg max-md:hidden"
            />
            <span className="max-w-28">{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}
