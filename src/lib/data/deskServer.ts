import { apiRequest } from "./api";
import { attempt, fail, ok, type Result } from "./result";

/**
 * Вход стола на сервере (`server/api/src/cabinet/desks.js`). Руководитель,
 * сидя за компьютером, делает его столом: его вход здесь гаснет, браузер
 * получает пропуск стола с узким правом. Стол гасят бейджем руководителя на
 * самом столе или с экрана «Устройства» другого компьютера.
 */
/** Чем руководитель подтверждает привязку стола: своим бейджем или паролем. */
export type BindConfirm = { code: string } | { email: string; password: string };

/** Строка журнала устройства: операция стола и кто был за ним. */
export interface DeviceJournalEntry {
  at: number;
  /** Сотрудник (`warehouse.staff[].id`); нет — за столом никого не было. */
  staffRef: string | null;
  /** Вид операции стола (`DeskOpKind` на сервере) или отметки в демо. */
  kind: string;
  /** Сервер не смог применить факт как есть — разбирает старший. */
  flagged?: boolean;
  /** С чем была операция: товар, тара, заказ, отправление (миграция 028). */
  refs?: JournalRefs;
}

export interface JournalRefs {
  productId?: string;
  toteId?: string;
  boxId?: string;
  palletId?: string;
  orderId?: string;
  outboundCode?: string;
  code?: string;
  qty?: number;
  /** Смена процесса (`station_switch`): на какой процесс перешёл. */
  station?: string;
  /** Кто из старших подтвердил смену процесса. */
  approvedBy?: string;
}

/**
 * Привязали или отвязали стол — по пропускам на сервере (миграция 040), с
 * тем, кто это сделал: руководитель по имени или сотрудник по бейджу.
 */
export interface DeviceEvent {
  at: number;
  kind: "bound" | "revoked";
  byName?: string;
  byStaff?: string;
}

export interface DeviceJournalData {
  entries: DeviceJournalEntry[];
  /** Нет — сервер старше миграции 040 или демо: события берём из устройства. */
  events?: DeviceEvent[];
}

export interface DeskServer {
  /**
   * Сделать этот браузер столом. Перед этим правки руководителя дописываются
   * на сервер: после открытия стола писать от его имени уже некому.
   */
  /**
   * Сделать этот браузер столом. Руководитель — здесь и сейчас (миграция 052):
   * вошёл паролем только что или подтверждает бейджем либо паролем, иначе
   * отказ `devices.confirmNeeded`.
   */
  open: (deviceRef: string, name: string, confirm?: BindConfirm) => Promise<Result<void>>;
  /** То же подтверждение без привязки: до того как завести устройство у себя. */
  checkBind: (confirm: BindConfirm | undefined, warehouseRef: string) => Promise<Result<void>>;
  revoke: (deviceRef: string) => Promise<Result<void>>;
  /** Журнал устройства (миграция 026), новые сверху. */
  journal: (deviceRef: string) => Promise<Result<DeviceJournalData>>;
  /**
   * Отвязать стол бейджем руководителя: `false` — бейдж не руководителя,
   * `null` — этот браузер не стол с пропуском (привязан ещё под входом
   * руководителя), отвязывать надо по-старому.
   */
  unbind: (code: string) => Promise<Result<boolean | null>>;
  /**
   * Отвязать стол паролем руководителя — когда бейджа старшего нет под рукой.
   * `false` — учётная запись не управляет персоналом этой компании. Почта и
   * пароль — это и вход: сервер вместе с отвязкой открывает вход руководителя.
   */
  unbindByPassword: (email: string, password: string) => Promise<Result<boolean>>;
  /**
   * Сотрудник вышел со стола: сервер перестаёт принимать отметки за него.
   * Не стол (рабочее место под входом руководителя) — у сервера такого
   * маршрута нет, ответ 404, и выход идёт как обычно.
   */
  leave: () => Promise<Result<void>>;
}

/** Ответ сервера на привязку и её проверку (миграция 052) — ключ словаря. */
function bindAnswer(status: number, body: { error?: unknown }): Result<void> {
  if (status === 200) return ok(undefined);
  if (status === 428) return fail("devices.confirmNeeded");
  if (status === 422) {
    if (body.error === "not_manager") return fail("ws.device.notManager");
    // Руководитель другого склада: склады связывает только владелец.
    if (body.error === "other_warehouse") return fail("ws.device.otherWarehouse");
    return fail("login.err.badCredentials");
  }
  if (status === 429) return fail("login.err.tooOften");
  if (status === 409 && body.error === "desk_warehouse") return fail("ws.deskNoWarehouse");
  return fail("data.failed");
}

export const serverDesks: DeskServer = {
  open: async (deviceRef, name, confirm) => {
    // Динамический импорт: синхронизация живёт в сторе, а стор зависит от
    // слоя данных — прямой импорт замкнул бы круг.
    const { flushServerSync, restartServerSync } = await import("../store/serverSync");
    if (!(await flushServerSync())) return fail("data.failed");
    const res = await attempt(() =>
      apiRequest("POST", "/cabinet/desks", { deviceRef, name, ...confirm }),
    );
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status === 409 && body.error === "desk_warehouse") return fail("ws.deskNoWarehouse");
    const answer = bindAnswer(status, body);
    // Стол открыт: копия кабинета руководителя (все склады) здесь больше не
    // нужна и не положена — её сменит снимок стола.
    if (answer.ok) await restartServerSync();
    return answer;
  },
  checkBind: async (confirm, warehouseRef) => {
    const res = await attempt(() =>
      apiRequest("POST", "/cabinet/desks/check", { ...confirm, warehouseRef }),
    );
    return res.ok ? bindAnswer(res.data.status, res.data.body) : res;
  },
  revoke: async (deviceRef) => {
    const res = await attempt(() => apiRequest("POST", "/cabinet/desks/revoke", { deviceRef }));
    if (!res.ok) return res;
    return res.data.status === 200 ? ok(undefined) : fail("data.failed");
  },
  journal: async (deviceRef) => {
    const res = await attempt(() =>
      apiRequest("GET", `/cabinet/desks/journal?device=${encodeURIComponent(deviceRef)}`),
    );
    if (!res.ok) return res;
    if (res.data.status !== 200) return fail("data.failed");
    const body = res.data.body as { entries?: DeviceJournalEntry[]; events?: DeviceEvent[] };
    return ok({
      entries: Array.isArray(body.entries) ? body.entries : [],
      ...(Array.isArray(body.events) ? { events: body.events } : {}),
    });
  },
  unbind: async (code) => {
    const res = await attempt(() => apiRequest("POST", "/desk/unbind", { code }));
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status === 200) return ok(true);
    if (status === 404 && body.error === "not_manager") return ok(false);
    if (status === 429 || status >= 500) return fail("data.failed");
    return ok(null);
  },
  unbindByPassword: async (email, password) => {
    const res = await attempt(() => apiRequest("POST", "/desk/unbind", { email, password }));
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status === 200) return ok(true);
    if (status === 404 && body.error === "not_manager") return ok(false);
    if (status === 422) return fail("login.err.badCredentials");
    if (status === 429)
      return fail(body.error === "locked" ? "login.err.locked" : "login.err.tooOften");
    return fail("data.failed");
  },
  leave: async () => {
    const res = await attempt(() => apiRequest("POST", "/desk/leave", {}));
    if (!res.ok) return res;
    return res.data.status === 200 ? ok(undefined) : fail("data.failed");
  },
};
