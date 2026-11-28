import { useState } from "react";
import { Check, X } from "lucide-react";
import type { ServiceKind, ServiceUnit } from "@/lib/types";
import { allServices, customUnitLocked, isServiceOn } from "@/lib/operations";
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

/** Единицы своей услуги. Встроенные считаются в своей и её не меняют. */
export const UNITS: ServiceUnit[] = ["unit", "order", "box", "pallet", "cell", "trip", "vehicle"];

const showPrice = (n: number | null | undefined) =>
  n == null ? "" : formatPrice(String(n).replace(".", ","));

/**
 * Правка услуги панелью справа (Кирилл 22.11: «карандаш, и сайдбар для
 * редактирования; можно давать описание услуги»). Название встроенной услуги
 * можно заменить своим: пустое поле возвращает подпись по умолчанию.
 * Описание видно под названием в каталоге и продавцу.
 *
 * Цена и «за что» — здесь же (Кирилл 28.11: «установка цены должна быть и
 * оплата за что»); в строке каталога цена тоже правится, это одно значение.
 * Единицу меняют только у своей услуги: встроенная считается в своей.
 */
export function ServiceEditPanel({ kind, onClose }: { kind: ServiceKind; onClose: () => void }) {
  const t = useT();
  const settings = useEditor((s) => s.serviceSettings);
  const update = useEditor((s) => s.updateService);
  const setPrice = useEditor((s) => s.setServicePrice);
  const setEnabled = useEditor((s) => s.setServiceEnabled);
  const svc = allServices(settings).find((s) => s.kind === kind);
  const [unit, setUnit] = useState<ServiceUnit>(svc?.unit ?? "unit");
  const [price, setPriceText] = useState(showPrice(settings.prices?.[kind]));
  const custom = kind.startsWith("custom:");
  const tasks = useEditor((s) => s.tasks);
  // По своей услуге уже есть задания — единица закреплена, как у встроенной.
  const unitLocked = customUnitLocked(tasks, kind);
  const unitEditable = custom && !unitLocked;
  const fallback = custom ? "" : t(`ops.svc.${kind}` as MsgKey);
  const [name, setName] = useState(
    custom
      ? (settings.custom?.find((c) => c.kind === kind)?.name ?? "")
      : (settings.names?.[kind] ?? ""),
  );
  const [note, setNote] = useState(serviceNote(settings, kind, t) ?? "");
  // Своей услуге без названия быть нельзя — встроенная вернётся к словарю.
  const ok = !custom || name.trim().length >= 2;

  return (
    <DialogShell size="sm" onClose={onClose}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          update(kind, { name, note, ...(unitEditable ? { unit } : {}) });
          const next = parsePrice(price);
          if (next !== (settings.prices?.[kind] ?? null)) {
            setPrice(kind, next);
            // Цена у выключенной услуги — тупик: ввод цены её включает, как в строке.
            if (next != null && !isServiceOn(settings, kind)) setEnabled(kind, true);
          }
          onClose();
        }}
      >
        <DialogHeader>
          <h2 className="text-sm font-semibold">{t("ops.edit.title")}</h2>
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
              {unitEditable ? (
                <Select
                  id="svc-edit-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as ServiceUnit)}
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
          {!unitEditable && (
            <p className="-mt-2 text-xs text-muted-foreground">
              {t(unitLocked ? "ops.edit.unitUsed" : "ops.edit.unitFixed")}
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
            <Check /> {t("common.save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogShell>
  );
}
