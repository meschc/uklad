// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { useEditor } from "@/lib/store";
import { OWNER_PERM } from "@/lib/permModules";
import { useT } from "@/lib/i18n";
import type { TeamMember, TeamState } from "@/lib/data/teamRepository";
import type { StaffMember } from "@/lib/types";
import { StaffPanel } from "../StaffPanel";

/**
 * Своя ставка («Безопасность» 06.12): поднял себе ставку — поднял сумму за
 * все свои часы без поправки. Поле своей ставки закрыто заранее, а не ждёт
 * отказа сервера (`selfRate` в `snapshot.js`).
 */
const OLEG: StaffMember = { id: "stf-oleg", name: "Олег", role: "Начальник", hourlyRate: 400 };

const member = (id: string, staffRef: string | null): TeamMember => ({
  id,
  name: "Олег",
  email: "oleg@sklad.ru",
  roleId: "r1",
  roleName: "Начальник",
  status: "active",
  hasLogin: true,
  hasBadge: false,
  lastSeenAt: null,
  inviteExpiresAt: null,
  staffRef,
});

const team = (me: string): TeamState => ({
  me,
  members: [
    member("m-oleg", "stf-oleg"),
    member("m-boss", "stf-boss"),
    member("m-new", null),
    member("m-gone", "stf-deleted"),
  ],
  sellers: [],
  roles: [],
  ownerRoles: [],
  myPermissions: [],
  permissions: [],
  deskRoles: {},
});

beforeEach(() =>
  useEditor.setState((s) => ({
    warehouse: { ...s.warehouse, staff: [OLEG, { ...OLEG, id: "stf-boss" }] },
  })),
);

function Panel({ me, owner = false }: { me: string; owner?: boolean }) {
  const t = useT();
  return (
    <StaffPanel
      member={OLEG}
      team={{ ...team(me), myPermissions: owner ? [OWNER_PERM] : [] }}
      onTeamChanged={() => {}}
      onClose={() => {}}
      t={t}
    />
  );
}

const rate = () => screen.getByPlaceholderText("Не задана") as HTMLInputElement;

describe("карточка сотрудника: свою ставку не меняют", () => {
  test("своя карточка — поле ставки закрыто, с объяснением", () => {
    render(<Panel me="m-oleg" />);
    expect(rate().disabled).toBe(true);
    expect(screen.getByText(/Свою ставку меняет другой руководитель/)).toBeTruthy();
  });

  test("чужая карточка — ставку править можно", () => {
    render(<Panel me="m-boss" />);
    expect(rate().disabled).toBe(false);
  });

  test.each(["m-new", "m-gone"])("руководитель без живой карточки (%s) — ставка закрыта", (me) => {
    render(<Panel me={me} />);
    expect(rate().disabled).toBe(true);
    expect(screen.getByText(/Попросите владельца вписать вашу почту/)).toBeTruthy();
  });

  test("владелец без карточки — ставку править можно", () => {
    render(<Panel me="m-new" owner />);
    expect(rate().disabled).toBe(false);
  });
});
