import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import {
  connectorsRepository,
  type OrderPullResult,
  type ServerConnection,
  type ServerConnectorSystem,
} from "@/lib/data/connectorsRepository";
import type { IntegrationSpec } from "@/lib/integrations";
import { SOON_DAYS } from "@/lib/connectorAlerts";
import type { MsgKey, TFunc } from "@/lib/i18n";
import { useCommand } from "@/lib/useCommand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { selectIsOwner, useEditor } from "@/lib/store";
import { eyebrow } from "@/components/ui/eyebrow";
import { FormError } from "@/components/ui/field";
import { PartnerCard } from "@/components/account/PartnerCard";

/** Подпись второго поля: Client-Id у Ozon, номер кампании у Маркета, у WB нет. */
const CLIENT_LABEL: Partial<
  Record<ServerConnectorSystem, "integr.field.clientId" | "integr.field.campaignId">
> = {
  ozon: "integr.field.clientId",
  "yandex-market": "integr.field.campaignId",
};

/** Площадки, куда сервер выгружает остатки (`stockPush.js`); WB — после запуска. */
const STOCK_SYSTEMS: ReadonlySet<ServerConnectorSystem> = new Set(["ozon", "yandex-market"]);

/** Коды отказа подкачки на сервере → текст (`orderPull.js`). */
const PULL_ERROR: Record<string, MsgKey> = {
  rejected: "integr.error.rejected",
  rate_limit: "integr.error.rateLimit",
  warehouse: "integr.pull.error.warehouse",
  partner: "integr.pull.error.partner",
  unpaid: "integr.pull.error.unpaid",
};

/** Итог последней подкачки подключения одной строкой. */
function lastPullText(r: OrderPullResult, t: TFunc): string {
  const time = new Date(r.at).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (r.error) {
    const text = t(PULL_ERROR[r.error] ?? "integr.error.upstream");
    return t("integr.pull.lastFailed", { time, text: withPlatformReply(text, r.detail ?? null) });
  }
  const lines = [t("integr.pull.last", { time, n: r.created ?? 0 })];
  if (r.unknown?.length) lines.push(t("integr.pull.unknown", { list: r.unknown.join(", ") }));
  if (r.assembled) lines.push(t("integr.pull.assembled", { n: r.assembled }));
  if (r.cancelled) lines.push(t("integr.pull.cancelled", { n: r.cancelled }));
  if (r.assembleFailed?.length) {
    const text = t("integr.pull.assembleFailed", { list: r.assembleFailed.join(", ") });
    lines.push(withPlatformReply(text, r.assembleDetail ?? null));
  }
  if (r.stocked) lines.push(t("integr.stock.sent", { n: r.stocked }));
  if (r.stockFailed?.length) {
    const text = t("integr.stock.failed", { list: r.stockFailed.join(", ") });
    lines.push(withPlatformReply(text, r.stockDetail ?? null));
  }
  if (r.stockError === "ozon_warehouse" || r.stockError === "ym_warehouse")
    lines.push(t("integr.stock.error.warehouse"));
  else if (r.stockError) {
    const text = t(PULL_ERROR[r.stockError] ?? "integr.error.upstream");
    lines.push(t("integr.stock.error.other", { text }));
  }
  return lines.join(". ");
}

/**
 * Срок ключа (WB и Ozon; у Маркета бессрочный): тихо, пока далеко; жёлтой плашкой за 14
 * дней и когда истёк (громко — полоска над экранами). Тот же порог, что у полоски над экранами (`KeyAlerts`).
 */
function KeyTerm({ at, t }: { at: number; t: TFunc }) {
  const [now] = useState(() => Date.now());
  const date = new Date(at).toLocaleDateString(t.lang === "en" ? "en-GB" : "ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  if (at <= now)
    return <p className="warn-chip w-fit text-xs">{t("integr.key.ended", { date })}</p>;
  const soon = at - now <= SOON_DAYS * 86_400_000;
  return (
    <p className={cn("text-xs", soon ? "warn-chip w-fit" : "text-muted-foreground")}>
      {t("integr.key.until", { date })}
    </p>
  );
}

/** Текст отказа + что ответила площадка, если она ответила. */
const withPlatformReply = (text: string, reply: string | null) =>
  reply ? `${text} (${reply})` : text;

/**
 * Подключения площадки, ключи которых хранит сервер. Магазинов у склада
 * много (у каждого селлера свой WB), поэтому это список, а не одна форма.
 * Ключ после сохранения не показывается: его нет даже в браузере.
 * «Проверить связь» — сервер сейчас же спрашивает площадку и заводит новые
 * заказы заявками (Кирилл 20.11): ответ площадки и есть доказательство, что
 * ключ рабочий. Без кнопки сервер делает то же сам раз в полторы минуты.
 */
export function ServerConnections({ spec, t }: { spec: IntegrationSpec; t: TFunc }) {
  const system = spec.id as ServerConnectorSystem;
  const clientLabel = CLIENT_LABEL[system];
  const [rows, setRows] = useState<ServerConnection[]>([]);
  const partners = useEditor((s) => s.warehouse.partners) ?? [];
  const warehouseId = useEditor((s) => s.warehouse.id);
  // "" — свой товар склада (склад без продавцов), иначе id партнёра.
  const [partnerId, setPartnerId] = useState("");
  // Продавца ещё нет в списке — заводим тут же, не уходя со страницы
  // (Кирилл 18.11): панель справа, после «Добавить» он выбран.
  const [adding, setAdding] = useState(false);
  const [clientId, setClientId] = useState("");
  const [token, setToken] = useState("");
  const [checks, setChecks] = useState<Record<string, string>>({});

  const save = useCommand(connectorsRepository.save, { exclusive: true });
  const remove = useCommand(connectorsRepository.remove);

  const [loadError, setLoadError] = useState<MsgKey | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);
  useEffect(() => {
    let alive = true;
    void connectorsRepository.list().then((res) => {
      if (!alive) return;
      setLoadError(res.ok ? null : res.error);
      // Подключения открытого склада; без склада — старые, до привязки к складу.
      const here = (r: ServerConnection) => !r.warehouseId || r.warehouseId === warehouseId;
      if (res.ok) setRows(res.data.filter((r) => r.system === system && here(r)));
    });
    return () => {
      alive = false;
    };
  }, [system, version, warehouseId]);

  const onSave = async () => {
    const label = partners.find((p) => p.id === partnerId)?.name ?? t("integr.ownGoods");
    const res = await save.run({
      system,
      label,
      token,
      ...(partnerId ? { partnerId } : {}),
      // Заказы магазина приходят заявками на склад, где его подключили.
      warehouseId,
      ...(clientLabel ? { clientId } : {}),
    });
    if (!res.ok) return;
    setToken("");
    setPartnerId("");
    setClientId("");
    reload();
  };

  const onCheck = async (id: string) => {
    setChecks((c) => ({ ...c, [id]: t("integr.check.running") }));
    const res = await connectorsRepository.pull(id);
    if (!res.ok) return setChecks((c) => ({ ...c, [id]: t(res.error) }));
    // Итог (заведено, незнакомый товар, отказ площадки) сервер записал в
    // подключение — строка покажет его из списка.
    setChecks(({ [id]: _, ...rest }) => rest);
    reload();
  };

  // Название подключения можно поменять; ключ — только заменой подключения.
  const rename = useCommand(connectorsRepository.rename);
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const onRename = async () => {
    if (!editing?.label.trim()) return;
    if (!(await rename.run({ id: editing.id, label: editing.label.trim() })).ok) return;
    setEditing(null);
    reload();
  };

  const onRemove = async (id: string) => {
    if ((await remove.run(id)).ok) reload();
  };

  // Складов FBS у магазина Ozon несколько — руководитель выбирает, куда
  // сервер выгружает остатки. Пока не выбрал, остатки не уходят никуда.
  // Выгрузка остатков выключена, пока руководитель её не включит: товар,
  // которого ещё нет в таре и коробах, ушёл бы на Ozon с нулём.
  const stock = useCommand(connectorsRepository.stock);
  const onStock = async (input: { id: string; enabled?: boolean; warehouseId?: number }) => {
    if ((await stock.run(input)).ok) reload();
  };

  // Подключение без склада при нескольких складах: заказы не приходят, пока
  // владелец не выберет склад (склады связывает только он, Кирилл 22.11).
  const owner = useEditor(selectIsOwner);
  const current = useEditor((s) => s.warehouse);
  const others = useEditor((s) => s.otherWarehouses);
  const stores = [current, ...others].filter((w) => !w.placeholder);
  const place = useCommand(connectorsRepository.place);
  const onPlace = async (id: string, target: string) => {
    if ((await place.run({ id, warehouseId: target })).ok) reload();
  };

  const error =
    loadError ?? save.error ?? remove.error ?? rename.error ?? stock.error ?? place.error;
  const canSave = !!token.trim() && (!clientLabel || !!clientId.trim());

  return (
    <div className="flex flex-col gap-3">
      {rows.length > 0 && (
        // Подключение — блок строк, а не всё в одну кашу (Кирилл 28.11: «всё
        // очень сжато и текст сумбурно разложен»): имя и кнопки, под ними
        // состояние, ниже выгрузка остатков с пояснением отдельной строкой.
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-3 text-sm first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                {editing?.id === r.id ? (
                  <span className="flex items-center gap-2">
                    <Input
                      aria-label={t("integr.rename")}
                      value={editing.label}
                      maxLength={100}
                      onChange={(e) => setEditing({ id: r.id, label: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void onRename();
                        if (e.key === "Escape") setEditing(null);
                      }}
                      className="h-8 w-48"
                    />
                    <Button
                      size="sm"
                      disabled={!editing.label.trim() || rename.pending}
                      onClick={() => void onRename()}
                    >
                      {t("common.save")}
                    </Button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="font-medium hover:underline"
                    title={t("integr.rename")}
                    onClick={() => setEditing({ id: r.id, label: r.label })}
                  >
                    {r.label}
                  </button>
                )}
                {r.clientId && (
                  <span className="text-xs tabular-nums text-muted-foreground">{r.clientId}</span>
                )}
                <span className="ml-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => void onCheck(r.id)}>
                    {t("integr.check")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    tone="destructive"
                    disabled={remove.pending}
                    onClick={() => void onRemove(r.id)}
                  >
                    {t("integr.remove")}
                  </Button>
                </span>
              </div>
              {r.expiresAt !== null && <KeyTerm at={r.expiresAt} t={t} />}
              {(checks[r.id] ?? r.lastPull) && (
                <p className="max-w-[65ch] text-pretty text-xs text-muted-foreground">
                  {checks[r.id] ?? (r.lastPull ? lastPullText(r.lastPull, t) : null)}
                </p>
              )}
              {!r.warehouseId && stores.length > 1 && (
                <span className="flex w-full flex-wrap items-center gap-2 text-xs">
                  <span className="warn-chip">{t("integr.noWarehouse")}</span>
                  {owner && (
                    <Select
                      aria-label={t("integr.pickWarehouse")}
                      value=""
                      disabled={place.pending}
                      onChange={(e) => void onPlace(r.id, e.target.value)}
                      className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm sm:w-64"
                    >
                      <option value="" disabled>
                        {t("integr.pickWarehouse")}
                      </option>
                      {stores.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </span>
              )}
              {STOCK_SYSTEMS.has(r.system) && (
                // eslint-disable-next-line jsx-a11y/label-has-associated-control -- флажок внутри подписи, текст строкой ниже
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={r.stockPush}
                    disabled={stock.pending}
                    onChange={(e) => void onStock({ id: r.id, enabled: e.target.checked })}
                    className="mt-0.5 size-4 shrink-0 accent-[hsl(var(--primary))]"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span>{t("integr.stock.enable")}</span>
                    <span className="max-w-[65ch] text-pretty text-xs text-muted-foreground">
                      {t("integr.stock.hint")}
                    </span>
                  </span>
                </label>
              )}
              {STOCK_SYSTEMS.has(r.system) &&
                r.stockPush &&
                (r.lastPull?.stockChoices?.length ?? 0) > 1 && (
                  <Select
                    aria-label={t("integr.stock.warehouse")}
                    value={String(r.lastPull?.stockWarehouseId ?? "")}
                    disabled={stock.pending}
                    onChange={(e) =>
                      void onStock({ id: r.id, warehouseId: Number(e.target.value) })
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm sm:w-64"
                  >
                    <option value="" disabled>
                      {t("integr.stock.warehouse")}
                    </option>
                    {r.lastPull?.stockChoices?.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </Select>
                )}
            </li>
          ))}
        </ul>
      )}
      <div
        className={cn(
          "grid grid-cols-1 gap-3 sm:grid-cols-3",
          rows.length > 0 && "border-t border-border pt-4",
        )}
      >
        <div className="flex flex-col gap-1">
          {/* Кнопка рядом с подписью, а не пунктом списка (Кирилл 20.11):
              пункт «+ Новый партнёр» среди продавцов не замечали. */}
          <div className="flex items-baseline justify-between gap-2">
            <span className={eyebrow()}>{t("integr.field.partner")}</span>
            <button
              type="button"
              className="inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
              onClick={() => setAdding(true)}
            >
              <Plus className="size-3" />
              {t("integr.partner.new")}
            </button>
          </div>
          <Select
            aria-label={t("integr.field.partner")}
            value={partnerId}
            onChange={(e) => setPartnerId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">{t("integr.ownGoods")}</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
        {clientLabel && (
          <label className="flex flex-col gap-1">
            <span className={eyebrow()}>{t(clientLabel)}</span>
            <Input value={clientId} onChange={(e) => setClientId(e.target.value)} className="h-9" />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className={eyebrow()}>{t("integr.field.apiKey")}</span>
          <Input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="h-9"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={!canSave || save.pending} onClick={() => void onSave()}>
          {t("integr.saveToServer")}
        </Button>
        {error && <FormError>{t(error)}</FormError>}
      </div>
      {rows.length > 0 && <p className="text-xs text-muted-foreground">{t("integr.pull.auto")}</p>}
      {adding && <PartnerCard onClose={() => setAdding(false)} onCreated={setPartnerId} />}
    </div>
  );
}
