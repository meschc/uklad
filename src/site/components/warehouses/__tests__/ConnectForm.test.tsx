// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const sent: unknown[] = [];
vi.mock("../../../lib/leads", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../lib/leads")>();
  return {
    ...real,
    hasLeadsEndpoint: () => true,
    sendLead: async (lead: unknown) => {
      sent.push(lead);
      return { ok: true };
    },
  };
});

const { ConnectForm } = await import("../ConnectForm");

const next = () => screen.getByRole("button", { name: "Дальше" });

/** Заявка по шагам: дальше пускает только верный ответ, уходит всё сразу. */
describe("ConnectForm", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  test("без имени и без согласия дальше не пройти", async () => {
    const user = userEvent.setup();
    render(<ConnectForm idPrefix="t" />);
    await user.click(next());
    expect(screen.getByText(/Напишите имя/)).toBeInTheDocument();

    const field = screen.getByLabelText(/Как к вам обращаться/);
    await user.type(field, "12345{Enter}");
    expect(screen.getByText(/не бывает цифр/)).toBeInTheDocument();
    await user.clear(field);

    await user.type(field, "Анна{Enter}");
    // Фокус уже в новом поле: печатать можно сразу.
    expect(screen.getByLabelText(/Как с вами связаться/)).toHaveFocus();
    await user.keyboard("anna@example.ru{Enter}");
    expect(screen.getByText(/Отметьте согласие/)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  test("неверный контакт не пускает дальше", async () => {
    const user = userEvent.setup();
    render(<ConnectForm idPrefix="t" />);
    await user.type(screen.getByLabelText(/Как к вам обращаться/), "Анна{Enter}");
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.type(screen.getByLabelText(/Как с вами связаться/), "анна{Enter}");
    expect(screen.queryByText(/Как сейчас ведёте учёт/)).not.toBeInTheDocument();
  });

  test("ответы сохраняются при возврате и уходят одной заявкой", async () => {
    const user = userEvent.setup();
    render(<ConnectForm idPrefix="t" />);
    await user.type(screen.getByLabelText(/Как к вам обращаться/), "Анна{Enter}");
    await user.type(screen.getByLabelText(/Как с вами связаться/), "anna@example.ru");
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.click(next());

    await user.click(screen.getByRole("button", { name: "Изменить: Анна" }));
    expect(screen.getByLabelText(/Как к вам обращаться/)).toHaveValue("Анна");
    await user.click(next());
    await user.click(next());

    await user.click(screen.getByRole("button", { name: /Excel/ }));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "connect",
      fields: [{ value: "Анна" }, { value: "anna@example.ru" }, { value: "Excel и таблицы" }],
      consent: { data: true, ads: false },
    });
    expect(await screen.findByText("Спасибо, Анна!")).toBeInTheDocument();
  });
});
