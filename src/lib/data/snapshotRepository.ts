import { apiRequest, type RequestOpts } from "./api";
import type { Changes } from "./cabinetRows";
import { attempt, fail, ok, type Result } from "./result";

/**
 * Кабинет компании на сервере одним снимком (ADR 0010).
 *
 * Снимок — тот же объект, что кабинет держит в браузере (`persistedState`),
 * без частей, которые принадлежат устройству, а не компании (см.
 * `store/serverSync.ts`). Сервер его не разбирает; разбирает кабинет при
 * загрузке — теми же миграциями и проверкой формы, что и обычный запуск.
 */
export interface Snapshot {
  version: number;
  /** Версия формата данных (`PERSIST_VERSION`). */
  format: number;
  data: Record<string, unknown>;
  /**
   * Снимок отдан столу: стол его не пишет, работа уходит операциями
   * (`opQueue.ts`), а свежее он подтягивает сам.
   */
  desk?: boolean;
  /**
   * Снимок отдан на просмотр: роль без «Персонала» (кладовщик, приёмщик…)
   * кабинет смотрит, но не пишет — запись сервер всё равно не примет.
   */
  viewer?: boolean;
  /** При `viewer` — поля, которые роль вправе менять (`writeScope.js`). */
  writable?: string[];
}

/** Итог записи: новая версия или «на сервере уже новее». */
/**
 * `stock` — сервер не принял движение товара со стола (сверка остатков,
 * `cabinet/deskStock.js`): остальное записано, копию нужно забрать заново.
 */
/**
 * `rejected` — сервер отказал не из-за версии: `stock` — движение товара со
 * стола не сошлось, `products` — запись убрала бы больше половины каталога,
 * `warehouse` — склад удалял не владелец.
 */
/**
 * `diverged` — правка «только изменённое» не сошлась с тем, что на сервере
 * (копия считала её не от той версии): ничего не записано, кабинет пишется
 * целиком.
 */
/** Ответ стола на «какая версия»: и заодно — не перехватили ли вход. */
export interface DeskVersion {
  version: number | null;
  taken?: { staffRef: string; at: number; by: string | null };
}

/** Почему сервер не принял запись (кроме версии): тост после перезагрузки копии. */
export type Rejected = "stock" | "products" | "history" | "records" | "warehouse" | "prices";

export type SaveOutcome =
  { saved: number } | { conflict: number; rejected?: Rejected } | { diverged: true };

type Reply = { status: number; body: Record<string, unknown> };

function outcome({ status, body }: Reply): Result<SaveOutcome> {
  if (status === 200 && typeof body.version === "number") return ok({ saved: body.version });
  if (status === 409 && body.error === "diverged") return ok({ diverged: true });
  if (status === 409 && body.error === "plan_limit") return fail("plan.err.warehouseLimit");
  if (status === 409)
    return ok({
      conflict: typeof body.version === "number" ? body.version : 0,
      ...(body.error === "stock_mismatch" ? { rejected: "stock" as const } : {}),
      ...(body.error === "products_mass_delete" ? { rejected: "products" as const } : {}),
      // Товар с остатком или историей (`productHistory.js`).
      ...(body.error === "product_history" ? { rejected: "history" as const } : {}),
      ...(body.error === "records_mass_delete" || body.error === "staff_mass_delete"
        ? { rejected: "records" as const }
        : {}),
      // Склад удаляет только владелец (миграция 057, `warehouses.js`).
      ...(body.error === "warehouse_delete_owner" || body.error === "warehouse_owner"
        ? { rejected: "warehouse" as const }
        : {}),
      // Прошлые цены услуг сервер не даёт переписать (`servicePrices.js`).
      ...(body.error === "prices_past" ? { rejected: "prices" as const } : {}),
    });
  if (status === 413) return fail("sync.err.tooBig");
  if (status === 402) return fail("plan.err.unpaid");
  if (status === 400) return fail("sync.err.badData");
  if (status === 403) return fail("sync.err.forbidden");
  return fail("sync.err.network");
}

export const snapshotRepository = {
  /** Снимок компании. `null` — компания ещё ничего не сохраняла. */
  load: async (): Promise<Result<Snapshot | null>> => {
    const res = await attempt(() => apiRequest("GET", "/cabinet/snapshot"), "sync.err.network");
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status === 403) {
      if (body.error === "no_warehouse") return fail("sync.err.noWarehouse");
      // Стол, чьего устройства нет ни на одном складе (`deskPlace.js`).
      return fail(body.error === "desk_warehouse" ? "ws.deskNoWarehouse" : "sync.err.forbidden");
    }
    if (status !== 200) return fail("sync.err.network");
    const s = body.snapshot as Snapshot | null | undefined;
    if (!s) return ok(null);
    if (typeof s.version !== "number" || typeof s.format !== "number" || !s.data) {
      return fail("sync.err.network");
    }
    return ok({
      version: s.version,
      format: s.format,
      data: s.data,
      ...(body.desk === true ? { desk: true } : {}),
      ...((s as { viewer?: unknown }).viewer === true
        ? { viewer: true, writable: stringList((s as { writable?: unknown }).writable) }
        : {}),
    });
  },

  /** Версия снимка для кабинета руководителя: забрать свежее, если ушла вперёд. */
  liveVersion: async (): Promise<Result<number | null>> => {
    const res = await attempt(
      () => apiRequest("GET", "/cabinet/snapshot/version"),
      "sync.err.network",
    );
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status !== 200) return fail("sync.err.network");
    return ok(typeof body.version === "number" ? body.version : null);
  },

  /**
   * Версия снимка на сервере (только стол). `null` — снимка ещё нет.
   * `taken` — сотрудника этого стола сняли входом за другим (миграция 049).
   */
  version: async (): Promise<Result<DeskVersion>> => {
    const res = await attempt(() => apiRequest("GET", "/desk/version"), "sync.err.network");
    if (!res.ok) return res;
    const { status, body } = res.data;
    if (status !== 200) return fail("sync.err.network");
    const t = body.taken as { staffRef?: unknown; at?: unknown; by?: unknown } | undefined;
    const taken =
      t && typeof t.staffRef === "string" && typeof t.at === "number"
        ? { staffRef: t.staffRef, at: t.at, by: typeof t.by === "string" ? t.by : null }
        : undefined;
    return ok({
      version: typeof body.version === "number" ? body.version : null,
      ...(taken ? { taken } : {}),
    });
  },

  /** Записать снимок поверх версии `version` (0 — первая запись). */
  save: async (
    version: number,
    format: number,
    data: Record<string, unknown>,
    opts?: RequestOpts,
  ): Promise<Result<SaveOutcome>> => {
    const res = await attempt(
      () => apiRequest("POST", "/cabinet/snapshot", { version, format, data }, opts),
      "sync.err.network",
    );
    if (!res.ok) return res;
    return outcome(res.data as Reply);
  },

  /** Записать только изменённое поверх версии `version` (`cabinetRows.ts`). */
  saveChanges: async (
    version: number,
    format: number,
    changes: Changes,
    opts?: RequestOpts,
  ): Promise<Result<SaveOutcome>> => {
    const res = await attempt(
      () => apiRequest("POST", "/cabinet/snapshot/changes", { version, format, ...changes }, opts),
      "sync.err.network",
    );
    if (!res.ok) return res;
    return outcome(res.data as Reply);
  },
};

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
