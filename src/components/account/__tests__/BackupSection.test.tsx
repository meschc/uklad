// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import { OWNER_PERM } from "@/lib/permModules";
import { BackupSection } from "../BackupSection";
import { Dashboard } from "../Dashboard";

/**
 * Кирилл 29.11: копию на почту не шлём («на почту не будем класть»), но
 * каждый кабинет должен знать, что архив надо скачать хотя бы раз, — мало
 * ли что будет с серверами. Напоминание регулярное, и с сервером тоже.
 */
function asServer(permissions: string[]) {
  useEditor.setState((s) => ({
    session: { ...s.session, source: "server", orgId: "org-1", permissions, readOnly: false },
    subscription: { ...s.subscription, backup: { remindEveryDays: 7 } },
  }));
}

beforeEach(() => {
  useEditor.setState((s) => ({
    session: {
      ...s.session,
      source: undefined,
      orgId: undefined,
      permissions: undefined,
      readOnly: false,
    },
    subscription: { ...s.subscription, backup: { remindEveryDays: 7 } },
  }));
});

describe("резервная копия в профиле", () => {
  test("переключателя «Копия на почту» нет ни в демо, ни с сервером", () => {
    const { unmount } = render(<BackupSection />);
    expect(screen.queryByText(/на почту/i)).toBeNull();
    unmount();

    asServer([OWNER_PERM]);
    render(<BackupSection />);
    expect(screen.queryByText(/на почту/i)).toBeNull();
  });

  test("с сервером владелец выбирает срок напоминания", () => {
    asServer([OWNER_PERM]);
    render(<BackupSection />);
    expect(screen.getByText("Напоминать")).toBeTruthy();
    expect(screen.getByText(/сервер сохраняет сам каждую ночь/)).toBeTruthy();
  });
});

describe("напоминание о первой копии на главной", () => {
  test("владелец кабинета с сервером видит его, пока копии не было", () => {
    asServer([OWNER_PERM]);
    render(<Dashboard />);
    expect(screen.getByText("Пора сделать резервную копию")).toBeTruthy();
  });

  test("сотрудник без прав владельца — нет: архив и срок — дело владельца", () => {
    asServer(["warehouse.view"]);
    render(<Dashboard />);
    expect(screen.queryByText("Пора сделать резервную копию")).toBeNull();
  });
});

describe("подпись на главной", () => {
  // Прогон FBS 04.12, п. 7: владелец был подписан «… · Кладовщик».
  test("владелец без должности подписан «Владелец», а не «Кладовщик»", () => {
    asServer([OWNER_PERM]);
    useEditor.setState((s) => ({ account: { ...s.account, title: "" } }));
    render(<Dashboard />);
    expect(screen.getByText(/· Владелец$/)).toBeTruthy();
    expect(screen.queryByText(/· Кладовщик$/)).toBeNull();
  });
});
