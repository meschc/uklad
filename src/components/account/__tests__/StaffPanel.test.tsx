// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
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

const member = (id: string, staffRef: string): TeamMember => ({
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
  members: [member("m-oleg", "stf-oleg")],
  sellers: [],
  roles: [],
  ownerRoles: [],
  myPermissions: [],
  permissions: [],
  deskRoles: {},
});

function Panel({ me }: { me: string }) {
  const t = useT();
  return (
    <StaffPanel member={OLEG} team={team(me)} onTeamChanged={() => {}} onClose={() => {}} t={t} />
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
});
