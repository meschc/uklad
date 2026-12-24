// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ok } from "@/lib/data/result";

/**
 * Начальник склада может узнать об удалении компании только отсюда: письмо
 * теряется. Он видит дату и архив, но не кнопку «Отменить»: решает владелец.
 */
const download = vi.fn();
vi.mock("../backupDownload", () => ({ downloadBackup: () => download() }));
vi.mock("@/lib/store", () => ({
  useEditor: (pick: (s: unknown) => unknown) =>
    pick({ session: { source: "server" }, profile: { language: "ru" } }),
}));
const repo = vi.hoisted(() => ({ info: vi.fn(), restore: vi.fn() }));
vi.mock("@/lib/data/accountRepository", () => ({ accountRepository: repo }));

const { DeletionBanner } = await import("../DeletionBanner");
const info = { email: "a@b.ru", deleteAt: null, companyDeleteAt: null, otherSessions: 0 };
const AT = "2027-01-15T10:00:00.000Z";

beforeEach(() => {
  download.mockReset().mockResolvedValue(ok(undefined));
  repo.restore.mockResolvedValue(ok(undefined));
});

describe("Плашка удаления", () => {
  test("компанию удаляет владелец: дата и архив, отменить нельзя", async () => {
    repo.info.mockResolvedValue(ok({ ...info, companyDeleteAt: AT }));
    render(<DeletionBanner />);
    expect(await screen.findByText("Компанию удалят 15 января")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Отменить удаление" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Скачать архив" }));
    expect(download).toHaveBeenCalledOnce();
  });

  test("свой аккаунт: отмена убирает плашку", async () => {
    repo.info.mockResolvedValue(ok({ ...info, deleteAt: AT }));
    render(<DeletionBanner />);
    await userEvent.click(await screen.findByRole("button", { name: "Отменить удаление" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("ничего не назначено — плашки нет", async () => {
    repo.info.mockResolvedValue(ok(info));
    const { container } = render(<DeletionBanner />);
    await vi.waitFor(() => expect(repo.info).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });
});
