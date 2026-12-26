import { describe, expect, it } from "vitest";
import { daysLeft, keyAlerts, type KeyAlertInput } from "../connectorAlerts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 26, 12);
const row = (p: Partial<KeyAlertInput>): KeyAlertInput => ({
  id: "c1",
  system: "wildberries",
  label: "ИП Иванов",
  expiresAt: null,
  lastPull: null,
  ...p,
});

describe("keyAlerts", () => {
  it("рабочий ключ без срока и с далёким сроком — тишина", () => {
    expect(keyAlerts([row({}), row({ expiresAt: NOW + 60 * DAY })], NOW)).toEqual([]);
  });

  it("за 14 дней — «скоро», за 15 — ещё нет", () => {
    expect(keyAlerts([row({ expiresAt: NOW + 14 * DAY })], NOW)[0]?.kind).toBe("soon");
    expect(keyAlerts([row({ expiresAt: NOW + 15 * DAY })], NOW)).toEqual([]);
  });

  it("срок прошёл — «истёк», даже если подкачка ещё не отказала", () => {
    expect(keyAlerts([row({ expiresAt: NOW - 1 })], NOW)[0]?.kind).toBe("expired");
  });

  it("отказ площадки у бессрочного ключа Ozon — «отклонён»", () => {
    const a = keyAlerts([row({ system: "ozon", lastPull: { error: "rejected" } })], NOW);
    expect(a[0]?.kind).toBe("rejected");
  });

  it("лимит запросов или сбой площадки — не про ключ", () => {
    const rows = [
      row({ lastPull: { error: "rate_limit" } }),
      row({ lastPull: { error: "upstream" } }),
    ];
    expect(keyAlerts(rows, NOW)).toEqual([]);
  });

  it("сначала то, что уже не работает", () => {
    const a = keyAlerts(
      [
        row({ id: "soon", expiresAt: NOW + 3 * DAY }),
        row({ id: "rej", lastPull: { error: "rejected" } }),
        row({ id: "exp", expiresAt: NOW - DAY }),
      ],
      NOW,
    );
    expect(a.map((x) => x.id)).toEqual(["exp", "rej", "soon"]);
  });

  it("дни до срока: сегодня — 0", () => {
    expect(daysLeft(NOW + 3 * DAY + 5, NOW)).toBe(3);
    expect(daysLeft(NOW + 5, NOW)).toBe(0);
  });
});
