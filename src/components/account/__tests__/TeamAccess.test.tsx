// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TeamMember, TeamState } from "@/lib/data/teamRepository";
import { TeamAccess } from "../TeamAccess";

/**
 * Прогон FBS 04.12, п. 13: у владельца без имени почта стояла в колонке
 * «Человек», а «Почта» была пустой. Почта — всегда в своей колонке.
 */
const member = (over: Partial<TeamMember>): TeamMember => ({
  id: "u1",
  name: null,
  email: "owner@sklad.ru",
  roleId: "r-owner",
  roleName: "Владелец",
  status: "active",
  hasLogin: true,
  hasBadge: false,
  lastSeenAt: null,
  inviteExpiresAt: null,
  ...over,
});
const state: TeamState = {
  me: "u1",
  members: [member({})],
  sellers: [],
  roles: [],
  ownerRoles: ["r-owner"],
  myPermissions: [],
  permissions: [],
  deskRoles: {},
};
vi.mock("../useTeam", () => ({
  useTeam: () => ({ state, failed: null, reload: () => {} }),
}));

describe("«Доступ»: колонки человека и почты", () => {
  test("у владельца без имени почта — в колонке «Почта», в «Человек» — прочерк", () => {
    render(<TeamAccess />);
    const cell = screen.getByText("owner@sklad.ru").closest("td");
    expect(cell?.getAttribute("data-label")).toBe("Почта");
    expect(cell?.parentElement?.querySelector("td")?.textContent).toMatch(/^—/);
  });
});
