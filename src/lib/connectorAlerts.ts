/**
 * Ключ площадки, из-за которого заказы скоро перестанут приходить или уже не
 * приходят. Без этого склад узнаёт о протухшем ключе, только когда продавец
 * спросит, где его заказы: ошибка видна лишь в строке подключения на
 * «Интеграциях», куда никто не заходит каждый день («Разнести Уклад» 25.12, п. 7).
 *
 * - `expired` — срок ключа прошёл (WB — 180 дней, Ozon — 90 с 03.09.2026);
 * - `rejected` — площадка отказала на последней подкачке: ключ удалили или
 *   он истёк (у Api-Key Маркета срока нет, только этот путь);
 * - `soon` — до конца срока не больше `SOON_DAYS` дней.
 *
 * Чистое правило: о сервере и экране не знает.
 */
export const SOON_DAYS = 14;
const DAY_MS = 86_400_000;

export interface KeyAlertInput {
  id: string;
  system: string;
  label: string;
  expiresAt: number | null;
  lastPull: { error?: string } | null;
}

export interface KeyAlert {
  id: string;
  system: string;
  label: string;
  kind: "expired" | "rejected" | "soon";
  /** Срок ключа, когда он известен. */
  expiresAt: number | null;
}

/** Что сломано сильнее — выше: не работает раньше, чем «скоро». */
const ORDER: Record<KeyAlert["kind"], number> = { expired: 0, rejected: 1, soon: 2 };

export function keyAlerts(rows: readonly KeyAlertInput[], now: number): KeyAlert[] {
  const out: KeyAlert[] = [];
  for (const r of rows) {
    const exp = r.expiresAt;
    let kind: KeyAlert["kind"] | null = null;
    if (exp !== null && exp <= now) kind = "expired";
    else if (r.lastPull?.error === "rejected") kind = "rejected";
    else if (exp !== null && exp - now <= SOON_DAYS * DAY_MS) kind = "soon";
    if (kind) out.push({ id: r.id, system: r.system, label: r.label, kind, expiresAt: exp });
  }
  return out.sort(
    (a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.expiresAt ?? 0) - (b.expiresAt ?? 0),
  );
}

/** Сколько полных дней осталось до срока (0 — истекает сегодня). */
export const daysLeft = (expiresAt: number, now: number) =>
  Math.max(0, Math.floor((expiresAt - now) / DAY_MS));
