import type { MsgKey } from "../i18n";
import { apiRequest, type ApiResponse } from "./api";
import { attempt, fail, ok, type Result } from "./result";
import { OWNER_PERM } from "../permModules";

/**
 * Команда компании на сервере (`server/api/src/cabinet/team.js`): люди,
 * приглашения, роли. Права решает сервер — роль нельзя дать выше своих прав,
 * себя и владельца не тронуть, — здесь только перевод отказов на язык
 * интерфейса. Экран ничего из этих правил не дублирует: иначе две копии
 * разъедутся, а верна только серверная.
 */

export interface TeamMember {
  id: string;
  name: string | null;
  email: string | null;
  roleId: string;
  roleName: string;
  status: "invited" | "active" | "sleeping" | "expired" | "disabled";
  hasLogin: boolean;
  hasBadge: boolean;
  lastSeenAt: string | null;
  inviteExpiresAt: string | null;
  /** Склад человека в кабинете (id склада); `null` — не назначен. */
  warehouseRef?: string | null;
  /** Карточка сотрудника на этом складе; `null` — входа у карточки нет. */
  staffRef?: string | null;
  /** Продавец склада (миграция 039): за каким партнёром закреплён. */
  partnerRef?: string | null;
}

/** Где человек работает: склад и (если есть) его карточка на складе. */
export interface TeamPlace {
  warehouseRef: string;
  staffRef?: string;
}

export interface TeamRole {
  id: string;
  name: string;
  permissions: string[];
  /** Роль из набора по умолчанию (её можно править и удалять, 058). */
  builtIn: boolean;
  /** Склад роли: у каждого склада свои (058); `null` — роль компании. */
  warehouseRef: string | null;
}

interface TeamPermission {
  code: string;
  title: string;
}

export interface TeamState {
  me: string;
  /** Люди склада. Продавцы — отдельно (`sellers`): им не дают ролей склада. */
  members: TeamMember[];
  /** Позванные продавцы: их видно на карточке продавца, а не в «Доступе». */
  sellers: TeamMember[];
  /** Роли, которые можно дать. Владельца и продавца здесь нет. */
  roles: TeamRole[];
  /** Роли владельца: по ним узнаём владельца в списке людей. */
  ownerRoles: string[];
  /** Права того, кто смотрит (у владельца — все, хоть его роли и нет в `roles`). */
  myPermissions: string[];
  permissions: TeamPermission[];
  /** Роли сотрудников стола (вход по бейджу): `staffRef → roleId`. */
  deskRoles: Record<string, string>;
}

/**
 * Руководитель, не привязанный к карточке сотрудника (или её удалили): оплату
 * людей и списание спорного сервер ему не даёт (`ownPay`, `selfDecision` в
 * `fourEyes.js`) — не знает, какая карточка его. Владельца это не касается. Команды нет (демо) — не касается.
 */
export function isCardless(team: TeamState | null, staff: { id: string }[]): boolean {
  if (!team || team.myPermissions.includes(OWNER_PERM)) return false;
  const ref = team.members.find((m) => m.id === team.me)?.staffRef;
  return !ref || !staff.some((m) => m.id === ref);
}

/** Роль «Продавец» (миграция 039): по умолчанию и без прав. */
const isSellerRole = (r: TeamRole) =>
  r.builtIn && r.name === "Продавец" && r.permissions.length === 0;

/**
 * Роль владельца (`org.manage`): одна, у того, кто завёл компанию. В общей
 * таблице ролей её нет — дать её другому нельзя (057), передача — через поддержку.
 */
const isOwnerRole = (r: TeamRole) => r.permissions.includes(OWNER_PERM);

/** Кто из персонала стола решает по товару: роль с `goods.decide`. */
export function decidersOf(state: Pick<TeamState, "roles" | "deskRoles">): string[] {
  const deciding = new Set(
    state.roles.filter((r) => r.permissions.includes("goods.decide")).map((r) => r.id),
  );
  return Object.entries(state.deskRoles)
    .filter(([, roleId]) => deciding.has(roleId))
    .map(([staffRef]) => staffRef);
}

/** Что показать человеку, когда сервер отказал. */
function teamError(res: ApiResponse): MsgKey {
  if (res.status === 429) return "team.err.tooOften";
  if (res.status === 402) return "plan.err.unpaid";
  switch (res.body.error) {
    case "plan_limit":
      return res.body.limit === "sellers" ? "plan.err.sellerLimit" : "plan.err.staffLimit";
    case "role_not_allowed":
      return "team.err.roleNotAllowed";
    case "self":
      return "team.err.self";
    case "default_role":
      return "team.err.defaultRole";
    case "owner_role":
      return "team.err.ownerRole";
    case "already_member":
      return "team.err.alreadyMember";
    case "role_in_use":
      return "team.err.roleInUse";
    case "too_many_invites":
      return "team.err.tooManyInvites";
    case "not_found":
      return "team.err.notFound";
    case "no_warehouse":
      return "team.err.noWarehouse";
    case "role_name":
      return "team.err.roleName";
    case "role_warehouse":
      return "team.err.roleWarehouse";
    case "card_taken":
      return "team.err.cardTaken";
    case "bad_name":
    case "bad_request":
      return "team.err.badInput";
    default:
      return res.status === 403 ? "team.err.forbidden" : "data.failed";
  }
}

async function act(path: string, body: Record<string, unknown>): Promise<Result<void>> {
  const res = await attempt(() => apiRequest("POST", path, body));
  if (!res.ok) return res;
  return res.data.status === 200 ? ok(undefined) : fail(teamError(res.data));
}

/**
 * Название роли — слова, без цифр (Кирилл 22.11): буквы, пробел, дефис, косая
 * черта, скобки, точка, запятая. То же правило держит база (058).
 */
const ROLE_NAME_RE = /^[A-Za-zА-Яа-яЁё /().,-]+$/;
export const roleNameOk = (name: string) =>
  ROLE_NAME_RE.test(name.trim()) && /[A-Za-zА-Яа-яЁё]/.test(name);

export const teamRepository = {
  list: async (): Promise<Result<TeamState>> => {
    const res = await attempt(() => apiRequest("GET", "/team"));
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status !== 200 || !Array.isArray(body.members)) return fail(teamError(res.data));
    const state = body as unknown as TeamState;
    const all = state.members;
    const myRole = all.find((m) => m.id === state.me)?.roleId;
    return ok({
      ...state,
      myPermissions: state.roles.find((r) => r.id === myRole)?.permissions ?? [],
      // Роль «Продавец» склад сотруднику не назначает: её ставит приглашение
      // продавца, а в списках ролей её нет.
      roles: state.roles.filter((r) => !isSellerRole(r) && !isOwnerRole(r)),
      ownerRoles: state.roles.filter(isOwnerRole).map((r) => r.id),
      members: all.filter((m) => !m.partnerRef),
      sellers: all.filter((m) => Boolean(m.partnerRef)),
      deskRoles: state.deskRoles ?? {},
    });
  },
  /** Позвать продавца в кабинет: он увидит только товар своего партнёра. */
  inviteSeller: (
    email: string,
    name: string,
    place: { warehouseRef: string; partnerRef: string },
  ) => act("/team/invite", { email, name, ...place }),
  /** Склад обязателен роли без «Персонала»: кабинет ей показывается только по нему. */
  invite: (email: string, roleId: string, name: string, place: TeamPlace) =>
    act("/team/invite", { email, roleId, name, ...place }),
  /** Перевести человека на склад и привязать к карточке. */
  setPlace: (memberId: string, place: TeamPlace) => act("/team/place", { memberId, ...place }),
  revokeInvite: (memberId: string) => act("/team/invite/revoke", { memberId }),
  changeRole: (memberId: string, roleId: string) => act("/team/role", { memberId, roleId }),
  setDisabled: (memberId: string, disabled: boolean) =>
    act("/team/disable", { memberId, disabled }),
  saveRole: (role: { id?: string; name: string; permissions: string[]; warehouseRef: string }) =>
    act("/team/roles/save", {
      ...(role.id ? { roleId: role.id } : {}),
      name: role.name,
      permissions: role.permissions,
      warehouseRef: role.warehouseRef,
    }),
  deleteRole: (roleId: string) => act("/team/roles/delete", { roleId }),
  /** Роль сотрудника стола; `null` — снять. */
  setDeskRole: (staffRef: string, roleId: string | null) =>
    act("/team/desk-role", { staffRef, roleId }),
};

/** Приглашение по ссылке из письма: что в нём и принять. */
export interface InviteInfo {
  company: string;
  role: string;
  email: string;
  /** У почты уже есть кабинет: нужен её пароль, а не новый. */
  hasAccount: boolean;
}

export const inviteRepository = {
  info: async (token: string): Promise<Result<InviteInfo | null>> => {
    const res = await attempt(() => apiRequest("POST", "/auth/invite/info", { token }));
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status === 404) return ok(null);
    if (status !== 200) return fail(teamError(res.data));
    return ok(body as unknown as InviteInfo);
  },
  accept: async (token: string, password: string, consent: boolean): Promise<Result<void>> => {
    const res = await attempt(() =>
      apiRequest("POST", "/auth/invite/accept", { token, password, consent }),
    );
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status === 200) return ok(undefined);
    if (status === 401) return fail("login.err.badCredentials");
    if (status === 404) return fail("team.invite.gone");
    if (body.error === "weak_password") return fail("login.err.weakPassword");
    if (status === 429) return fail("login.err.locked");
    return fail(teamError(res.data));
  },
};
