import { nowMs, uid } from "../utils";
import { OWNER_PERM } from "../permModules";
import type { Session, UserRole } from "../types";
import type { SessionSlice, SliceCreator } from "./state";

/**
 * Сессия текущего пользователя (п.0.5).
 *
 * Две сессии одной формы. Демо (`setRole`) — локальный переключатель роли без
 * пароля. Сервер (`startServerSession`) — вход паролем: токен в куке `HttpOnly`,
 * роль по компании. Экраны спрашивают «кто я и что мне можно» одинаково
 * (`selectRole`) и не знают, откуда пришла сессия.
 */

/** Мок-токен: локальная строка вместо JWT. В сеть, разумеется, не уходит. */
function mockToken(): string {
  return `local.${uid("tok")}`;
}

export function makeSession(role: UserRole, warehouseId: string): Session {
  return {
    user: {
      id: uid("user"),
      email: role === "seller" ? "seller@uklad.local" : "warehouse@uklad.local",
      role,
      warehouseId,
    },
    token: mockToken(),
    startedAt: nowMs(),
  };
}

/** Роль текущего пользователя — единственный правильный способ её спросить. */
export const selectRole = (s: { session: Session }): UserRole => s.session.user.role;

/**
 * Есть ли у вошедшего право. Демо — все права. Серверная сессия без прав —
 * никаких: «нет прав» не значит «можно всё» (разбор «Безопасности продукта»
 * 29.11, #351 — начальник без прав видел экраны владельца).
 */
export const selectCan =
  (perm: string) =>
  (s: { session: Session }): boolean =>
    s.session.source !== "server" || Boolean(s.session.permissions?.includes(perm));

/**
 * Можно ли менять это поле кабинета. Режим просмотра (`session.readOnly`)
 * правку компании в стор не пустит (`readOnlyGuard.ts`), кроме полей из
 * `session.writable`, — экран по этому же правилу прячет кнопки, а не
 * отказывает после заполненной формы (прогон FBS 04.12, п. 5).
 */
export const selectMayWrite =
  (key: string) =>
  (s: { session: Session }): boolean =>
    !s.session.readOnly || Boolean(s.session.writable?.includes(key));

/**
 * Владелец компании — единственный, кому видны все склады (Кирилл 24.11):
 * список складов, логотип «Все склады», реквизиты и тариф. Начальник склада,
 * старший, продавец после входа сразу в своём складе. Демо — всегда владелец.
 */
export const selectIsOwner = selectCan(OWNER_PERM);

export const createSessionSlice: SliceCreator<SessionSlice> = (set, get) => ({
  // Склад проставится при первой же смене роли; на старте важна только роль.
  session: makeSession("warehouse", ""),

  setRole: (role) =>
    set((s) => ({
      session: {
        ...s.session,
        user: {
          ...s.session.user,
          role,
          warehouseId: s.warehouse.id,
          // Прототип: входим первым партнёром склада. С сервером партнёр
          // придёт из учётной записи, а не из списка.
          partnerId: role === "seller" ? s.warehouse.partners?.[0]?.id : undefined,
        },
      },
      // Экран склада продавцу не показываем и наоборот: уводим на «свой» старт.
      // Один сценарий для обеих ролей: складов несколько — сначала список, склад
      // один — сразу его рабочий экран (с выходом на главную через логотип).
      appView:
        s.otherWarehouses.length === 0 ? (role === "seller" ? "seller" : "editor") : "dashboard",
    })),

  // Данные кабинета пока в браузере (переезд на сервер — по модулям), поэтому
  // после входа навигация та же, что у демо: `setRole` уводит на «свой» экран.
  sessionLost: (unbound) =>
    set((s) => ({
      session: {
        ...s.session,
        source: undefined,
        ...(unbound ? { resumeHere: true } : {}),
        ...(unbound?.email ? { user: { ...s.session.user, email: unbound.email } } : {}),
      },
      appView: "login",
      selection: [],
      activeShelf: null,
    })),

  startServerSession: (email, role, orgId, permissions, partnerId) => {
    const resumeHere = get().session.resumeHere === true;
    set((s) => ({
      session: {
        user: { ...s.session.user, id: orgId, email },
        token: "cookie",
        startedAt: nowMs(),
        source: "server",
        orgId,
        ...(permissions ? { permissions } : {}),
      },
    }));
    get().setRole(role);
    // Стол отвязали здесь же — вошедший в том же складе, где стол стоял.
    if (resumeHere && role === "warehouse") get().goToEditor();
    // Продавец склада: партнёр — из учётной записи на сервере (миграция 039),
    // а не первый в списке, как в демо.
    if (role === "seller" && partnerId) {
      set((s) => ({ session: { ...s.session, user: { ...s.session.user, partnerId } } }));
    }
  },
});
