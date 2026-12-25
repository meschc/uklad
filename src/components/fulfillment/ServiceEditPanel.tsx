import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import type { ServiceKind, ServiceUnit } from "@/lib/types";
import { serviceSpec } from "@/lib/operations";
import { formatPrice, parsePrice } from "@/lib/priceText";
import { digitsFor } from "@/lib/numberLimits";
import { Select } from "@/components/ui/select";
import { useEditor } from "@/lib/store";
import { useT, type MsgKey } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DialogFooter, DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { serviceNote } from "./serviceNote";

/** За что можно брать деньги, если услугу делают заданием. */
const UNITS: ServiceUnit[] = ["unit", "order", "box", "pallet", "cell", "trip", "vehicle"];

const showPrice = (n: number | null | undefined) =>
  n == null ? "" : formatPrice(String(n).replace(".", ","));

/**
 * Услуга в панели справа: новая (`kind` нет) и правка — одна форма с одними
 * полями (Кирилл 8.12: «должно быть сразу меню, как при редактировании»).
 * Название встроенной услуги можно заменить своим: пустое поле возвращает
 * подпись по умолчанию. Описание видно под названием в каталоге и продавцу.
 *
 * «За что» меняется у любой услуги, которую делают заданием. То, что Уклад
 * считает сам по сканам, единицу не меняет: посчитанные короба не стали бы
 * паллетами от подписи. Новая единица действует с этой минуты, прошлые
 * отчёты и уже заведённые задания остаются в прежней (`withUnit`); цена была
 * за прежнюю единицу, поэтому её просим заново.
 */
export function ServiceEditPanel({ kind, onClose }: { kind?: ServiceKind; onClose: () => void }) {
  const t = useT();
  const settings = useEditor((s) => s.serviceSettings);
  const update = useEditor((s) => s.updateService);
  const add = useEditor((s) => s.addCustomService);
  const spec = kind && serviceSpec(kind, settings);
  const wasUnit = spec?.unit ?? "unit";
  const wasPrice = kind ? showPrice(settings.prices?.[kind]) : "";
  const [unit, setUnit] = useState<ServiceUnit>(wasUnit);
  const [price, setPriceText] = useState(wasPrice);
  const auto = !!spec?.auto;
  const unitChanged = !!kind && unit !== wasUnit;
  const custom = !kind || kind.startsWith("custom:");
  const fallback = custom ? t("ops.custom.example") : t(`ops.svc.${kind}` as MsgKey);
  const [name, setName] = useState(
    !kind
      ? ""
      : custom
        ? (settings.custom?.find((c) => c.kind === kind)?.name ?? "")
        : (settings.names?.[kind] ?? ""),
  );
  const [note, setNote] = useState((kind && serviceNote(settings, kind, t)) ?? "");
  // Своей услуге без названия быть нельзя — встроенная вернётся к словарю.
  const ok = !custom || name.trim().length >= 2;

  const pickUnit = (next: ServiceUnit) => {
    setUnit(next);
    // Прежняя цена — за прежнюю единицу: не переносим её молча на новую.
    if (!kind) return;
    if (next === wasUnit) setPriceText(wasPrice);
    else if (!unitChanged) setPriceText("");
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const fields = { name, note, unit, price: parsePrice(price) };
    if (kind) update(kind, fields);
    else add(fields);
    onClose();
  };

  return (
    <DialogShell size="sm" onClose={onClose}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogHeader>
          <h2 className="text-sm font-semibold">{t(kind ? "ops.edit.title" : "ops.custom.add")}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("support.close")}
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </DialogHeader>
        <div className="flex flex-1 flex-col gap-4 p-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="svc-edit-name">{t("ops.custom.name")}</Label>
            <Input
              id="svc-edit-name"
              value={name}
              maxLength={80}
              placeholder={fallback}
              onChange={(e) => setName(e.target.value)}
              // eslint-disable-next-line jsx-a11y/no-autofocus -- новую услугу открывают ради названия
              autoFocus={!kind}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="svc-edit-price">{t("ops.edit.price")}</Label>
              <Input
                id="svc-edit-price"
                inputMode="decimal"
                maxLength={digitsFor("price") + 1}
                value={price}
                placeholder={t("ops.services.noPrice")}
                onChange={(e) => setPriceText(formatPrice(e.target.value))}
                className="text-right tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="svc-edit-unit">{t("ops.services.col.unit")}</Label>
              {!auto ? (
                <Select
                  id="svc-edit-unit"
                  value={unit}
                  onChange={(e) => pickUnit(e.target.value as ServiceUnit)}
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {t(`ops.unit.${u}` as MsgKey)}
                    </option>
                  ))}
                </Select>
              ) : (
                <p
                  id="svc-edit-unit"
                  className="flex h-9 items-center text-sm text-muted-foreground"
                >
                  ₽ / {t(`ops.unit.${unit}` as MsgKey)}
                </p>
              )}
            </div>
          </div>
          {(auto || unitChanged) && (
            <p className="-mt-2 text-xs text-muted-foreground">
              {auto
                ? t("ops.edit.unitFixed")
                : t("ops.edit.unitChanged", { unit: t(`ops.unit.${wasUnit}` as MsgKey) })}
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="svc-edit-note">{t("ops.edit.note")}</Label>
            <textarea
              id="svc-edit-note"
              value={note}
              maxLength={500}
              rows={4}
              placeholder={t("ops.edit.notePlaceholder")}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:text-base"
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!ok}>
            {kind ? <Check /> : <Plus />} {t(kind ? "common.save" : "ops.custom.add")}
          </Button>
        </DialogFooter>
      </form>
    </DialogShell>
  );
}
