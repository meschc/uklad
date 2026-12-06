import { useState } from "react";
import { Ban, Check } from "lucide-react";
import { type MsgKey, type TFunc } from "@/lib/i18n";
import { checkMarkScan, maskMarkingCode, type MarkingCode } from "@/lib/markingCode";
import { Button } from "@/components/ui/button";
import { eyebrow } from "@/components/ui/eyebrow";
import { card } from "@/components/ui/card";
import { ScanField, type ScanStatus } from "../ScanField";
import type { Draft } from "./types";

/**
 * Шаг «коды ЧЗ» для товара с отметкой «Нужен Честный знак» (Кирилл 05.12):
 * после количества сканируется код каждой штуки. Чужой, нечитаемый или
 * повторный код стол не берёт сразу, пока штука в руках. Нет кода — кнопка
 * «Нет кода»: штука уходит спорным старшему, как спорное, а не как брак.
 * Когда кодов и «нет кода» столько же, сколько штук, — кнопка «Принять».
 * Отказ записи шаг не сбрасывает: коды остаются, кнопка — повтор.
 */
export function MarkStep({
  draft,
  status,
  ok,
  fail,
  onDone,
  onBack,
  t,
}: {
  draft: Draft;
  status: ScanStatus;
  ok: (key: MsgKey) => void;
  fail: (key: MsgKey) => void;
  /** Полные коды (только серверу) и сколько штук без кода. */
  onDone: (marks: string[], unmarked: number) => void;
  onBack: () => void;
  t: TFunc;
}) {
  const [codes, setCodes] = useState<MarkingCode[]>([]);
  const [unmarked, setUnmarked] = useState(0);
  const done = codes.length + unmarked;
  const full = done >= draft.qty;
  const onScan = (raw: string) => {
    if (full) return;
    const r = checkMarkScan(draft.product, raw, codes);
    if (!r.ok) {
      fail(`recv.mark.${r.problem}`);
      return;
    }
    setCodes([...codes, r.code]);
    ok("recv.mark.ok");
  };
  return (
    <div className="flex flex-col gap-4">
      <div className={card()}>
        <p className="text-sm font-semibold">{draft.product.name}</p>
        <p className="mt-2 text-xs text-warning-ink">{t("recv.mark.banner")}</p>
      </div>

      {!full && (
        <ScanField
          label={t("recv.mark.label", { n: done + 1, total: draft.qty })}
          hint={t("recv.mark.hint")}
          status={status}
          onSubmit={onScan}
        />
      )}

      <div className="flex items-center gap-2">
        {full ? (
          <Button
            onClick={() =>
              onDone(
                codes.map((c) => c.full),
                unmarked,
              )
            }
          >
            <Check />
            {t("recv.qty.confirm")}
          </Button>
        ) : (
          <Button variant="warning" onClick={() => setUnmarked(unmarked + 1)}>
            <Ban />
            {t("recv.mark.none")}
          </Button>
        )}
        <Button variant="ghost" onClick={onBack}>
          {t("recv.qty.cancel")}
        </Button>
      </div>

      {done > 0 && (
        <div className="flex flex-col gap-1">
          <span className={eyebrow()}>
            {t("recv.mark.progress", { n: codes.length, none: unmarked, total: draft.qty })}
          </span>
          <ul className="flex flex-col gap-0.5 font-mono text-xs text-muted-foreground">
            {codes.map((c) => (
              <li key={c.cis} className="truncate">
                {maskMarkingCode(c)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
