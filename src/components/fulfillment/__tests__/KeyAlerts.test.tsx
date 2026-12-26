// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import { connectorsRepository, type ServerConnection } from "@/lib/data/connectorsRepository";
import { KeyAlerts } from "../KeyAlerts";

// Запросы уже несут компанию — иначе полоска ждёт синхронизацию.
vi.mock("@/lib/data/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/data/api")>()),
  apiOrg: () => "org-1",
}));

const DAY = 86_400_000;
const conn = (p: Partial<ServerConnection>): ServerConnection => ({
  id: "c1",
  system: "wildberries",
  label: "ИП Иванов",
  clientId: null,
  partnerId: null,
  warehouseId: null,
  stockPush: false,
  lastPull: null,
  expiresAt: null,
  ...p,
});

const asServer = (permissions: string[]) =>
  useEditor.setState((s) => ({
    session: { ...s.session, source: "server", orgId: "org-1", permissions } as never,
  }));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

/** Полоска спрашивает сервер не сразу, а когда синхронизация назвала компанию. */
const settle = () => vi.advanceTimersByTimeAsync(3_100);

/** «Разнести Уклад» 25.12, п. 7: протухший ключ — заказы молча не приходят. */
describe("полоска о ключах площадок", () => {
  test("ключ WB истекает через 5 дней — видно руководителю с правом", async () => {
    asServer(["integrations.manage"]);
    vi.spyOn(connectorsRepository, "list").mockResolvedValue({
      ok: true,
      data: [conn({ expiresAt: Date.now() + 5 * DAY + 60_000 })],
    });
    render(<KeyAlerts />);
    await settle();
    expect(await screen.findByRole("status")).toHaveTextContent(/Wildberries «ИП Иванов» истекает/);
  });

  test("площадка отклонила ключ Ozon — тревога", async () => {
    asServer(["integrations.manage"]);
    vi.spyOn(connectorsRepository, "list").mockResolvedValue({
      ok: true,
      data: [conn({ system: "ozon", label: "Озон", lastPull: { at: 1, error: "rejected" } })],
    });
    render(<KeyAlerts />);
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent(/не принимает ключ Ozon «Озон»/);
  });

  test("без права на интеграции — ни полоски, ни запроса", async () => {
    asServer(["stock.view"]);
    const list = vi.spyOn(connectorsRepository, "list");
    const { container } = render(<KeyAlerts />);
    await settle();
    await waitFor(() => expect(list).not.toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
