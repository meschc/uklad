import { useSyncExternalStore } from "react";
import { apiRequest } from "./api";
import { takeTyped } from "../typedCodes";
import { readLocal, writeLocal } from "../safeStorage";
import type { MsgKey } from "../i18n";

/**
 * Очередь операций стола (миграция 015, `server/api/src/cabinet/deskOps.js`).
 *
 * Отметка смены ставится в стор сразу — человек не ждёт сети, — и тут же
 * ложится сюда операцией с ключом повтора. Очередь уходит на сервер пачками,
 * переживает перезагрузку и обрыв связи: повтор того же ключа сервер не
 * задвоит. Пока в очереди что-то есть дольше `STUCK_MS`, рабочее место
 * показывает «не отправлено» — человек видит, что сервер ещё не знает о
 * его работе.
 *
 * Стол с пропуском снимок не пишет вовсе: операция, которую сервер не принял
 * или потерял, возвращает серверную копию (`resyncDesk`).
 *
 * 404 — рабочее место под входом руководителя или сервер без этого
 * маршрута: очередь выбрасывается молча, та же работа уходит записью снимка.
 * 400 — сервер не признал операции вовсе: они выбрасываются, но человек
 * узнаёт, сколько отметок не дошло. Отказ стола (403) и «снимка ещё нет»
 * (409) — не повод терять часы: очередь ждёт и повторяет, «не отправлено»
 * остаётся в шапке.
 */

export type DeskOpKind =
  | "shift_mark"
  | "shift_undo"
  | "pack_event"
  | "pack_done"
  | "pack_merge"
  | "pack_move"
  | "pick_unit"
  | "pick_done"
  | "pick_undo"
  | "pick_missing"
  | "recv_undo"
  | "recv_open"
  | "recv_unit"
  | "recv_place"
  | "recv_attach"
  | "recv_close"
  | "ship_run"
  | "dispute_resolve"
  | "cancel_putback"
  | "recv_cargo"
  | "recv_tote"
  | "inv_count"
  | "inv_cell"
  | "sort_place"
  | "sort_undo"
  | "sort_close"
  | "task_take"
  | "task_done";
const KINDS: readonly DeskOpKind[] = [
  "shift_mark",
  "shift_undo",
  "pack_event",
  "pack_done",
  "pack_merge",
  "pack_move",
  "pick_unit",
  "pick_done",
  "pick_undo",
  "pick_missing",
  "recv_undo",
  "recv_open",
  "recv_unit",
  "recv_place",
  "recv_attach",
  "recv_close",
  "ship_run",
  "dispute_resolve",
  "cancel_putback",
  "recv_cargo",
  "recv_tote",
  "inv_count",
  "inv_cell",
  "sort_place",
  "sort_undo",
  "sort_close",
  "task_take",
  "task_done",
];
export interface DeskOpBody {
  eventId: string;
  staffId: string;
  at: number;
  type?: string;
  station?: string;
  reason?: string;
  // Упаковка (`pack_event`, `pack_done`).
  toteId?: string;
  code?: string;
  productId?: string;
  orderId?: string;
  ms?: number;
  dispute?: { id: string; kind: string; qty: number };
  outboundCode?: string;
  outboundId?: string;
  lines?: { productId: string; qty: number }[];
  requestIds?: string[];
  shortages?: { id: string; productId: string; qty: number }[];
  /** Заказ в двух тарах (`pack_merge`): тара, которую пересыпали в `toteId`. */
  fromToteId?: string;
  // Сборка (`pick_unit`, `pick_done`, `pick_undo` — `pickId` отменяемого скана).
  requestId?: string;
  pickId?: string;
  /** Отмена скана приёмки (`recv_undo`): id отменяемого события. */
  undoes?: string;
  cell?: { floorId: string; moduleId: string; shelfIndex: number; cellIndex: number };
  partial?: boolean;
  // Приёмка (`recv_*`).
  unitId?: string;
  boxId?: string;
  palletId?: string;
  shipmentId?: string;
  lineId?: string;
  qty?: number;
  discrepancy?: "shortage" | "overage";
  // Грузовая приёмка (`recv_cargo`): сколько мест приехало и по накладной.
  pallets?: number;
  boxes?: number;
  declaredPallets?: number;
  declaredBoxes?: number;
  // Рейс (`ship_run`) и решение старшего (`dispute_resolve`).
  vehicle?: string;
  units?: string[];
  disputeId?: string;
  resolution?: string;
  // Куда переложить: решение спорного и отменённое без места (`cancel_putback`).
  toBoxId?: string;
  // Сортировка: посылка → место (`sort_place`), закрытие отгрузки (`sort_close`,
  // сколько паллет и коробок — те же `pallets`/`boxes`, что у грузовой приёмки).
  sortCode?: string;
  placeIds?: string[];
  note?: string;
  /** Коды, набранные руками вместо скана перед этим действием (`typedCodes.ts`). */
  typed?: string[];
  // Работа склада (`task_take`, `task_done`; сколько сделали — `qty`).
  taskId?: string;
}
export interface DeskOp {
  key: string;
  kind: DeskOpKind;
  body: DeskOpBody;
}
/** Почему сервер не положил операцию в снимок. */
type OpFlag =
  | "nobody"
  | "not_present"
  | "time"
  | "bad"
  | "not_yours"
  | "late"
  | "backdated"
  // Операция не того процесса, в котором человек сейчас (смена процесса —
  // только по бейджу старшего, `POST /desk/switch`).
  | "station"
  // Устройства стола нет ни на одном складе: работу вести негде.
  | "warehouse"
  // Работа не сошлась с тем, что уже записано (двое на одном, чужой продавец,
  // занятое место): сервер знает причину, человеку нужно её сказать.
  | "stock"
  | "tote"
  | "mixed"
  | "busy"
  | "taken"
  | "closed"
  // Заказ посылки отменили после упаковки (`orderCancel.js`) или пока он
  // лежал в таре упаковки.
  | "cancelled"
  // Этикетка не того заказа или посылка без своих этикеток (`deskPack.js`).
  | "label"
  // В машину грузят собранное, но не упакованное (`deskShip.js`).
  | "unpacked";

/**
 * Причина отказа и что делать — вместо общего «позовите старшего». Ключ — вид
 * работы и причина сервера; чего здесь нет, говорится общей фразой по виду.
 */
const REASON_KEYS: Record<string, MsgKey> = {
  "pick:stock": "ws.opPickStock",
  "pick:tote": "ws.opPickTote",
  "pick:mixed": "ws.opPickMixed",
  "pack:stock": "ws.opPackStock",
  "pack:mixed": "ws.opPackMixed",
  "pack:label": "ws.opPackLabel",
  "pack:cancelled": "ws.opPackCancelled",
  "pack:tote": "ws.opPackTote",
  "pack:late": "ws.opPackLate",
  "recv:tote": "ws.opRecvTote",
  "recv:stock": "ws.opRecvStock",
  "recv:mixed": "ws.opRecvMixed",
  "recv:busy": "ws.opRecvBusy",
  "ship:stock": "ws.opShipStock",
  "ship:mixed": "ws.opShipMixed",
  "ship:cancelled": "ws.opShipCancelled",
  "ship:unpacked": "ws.opShipUnpacked",
  "task:taken": "ws.opTaskTaken",
  "task:closed": "ws.opTaskClosed",
};

/**
 * Вход сервер не подтвердил (бейдж истёк без связи, за столом уже другой): эта
 * работа с товаром ушла в «Спорное» (`deskRejected.js`, тот же список).
 */
export const UNVERIFIED_KINDS: readonly DeskOpKind[] = [
  "pick_unit",
  "pack_done",
  "recv_unit",
  "recv_place",
  "sort_place",
  "inv_count",
  "inv_cell",
  "pick_undo",
  "pick_missing",
  "recv_undo",
  "pack_merge",
  "pack_move",
  "cancel_putback",
  "ship_run",
];
const UNVERIFIED_REASONS = ["nobody", "not_present", "backdated", "time"];

const areaOf = (kind: DeskOpKind): string | null =>
  kind.startsWith("pick_")
    ? "pick"
    : kind === "pack_move"
      ? null
      : kind.startsWith("pack_")
        ? "pack"
        : kind.startsWith("recv_")
          ? "recv"
          : kind === "ship_run" || kind.startsWith("sort_")
            ? "ship"
            : kind === "task_take" || kind === "task_done"
              ? "task"
              : null;

/**
 * Сообщение с причиной для первой помеченной операции, у которой она известна.
 * `reasons[i]` — причина операции `kinds[i]`.
 */
export function flagReasonKey(kinds: DeskOpKind[], reasons: string[]): MsgKey | undefined {
  if (kinds.some((k, i) => UNVERIFIED_KINDS.includes(k) && UNVERIFIED_REASONS.includes(reasons[i])))
    return "ws.opUnverified";
  for (let i = 0; i < kinds.length; i++) {
    const area = areaOf(kinds[i]);
    const key = area ? REASON_KEYS[`${area}:${reasons[i]}`] : undefined;
    if (key) return key;
  }
  return undefined;
}

/** Места, которые завёл сервер, с номерами ярлыков (`recv_cargo`). */
interface CargoMade {
  pallets: { id: string; barcode: string }[];
  boxes: { id: string; barcode: string }[];
}

/** Тара, которую завёл сервер на приёмке (`recv_tote`). */
interface ToteMade {
  id: string;
  barcode: string;
}

interface OpResult {
  key: string;
  status: "applied" | "flagged";
  reason?: string;
  duplicate?: boolean;
  made?: CargoMade | ToteMade;
}
/**
 * Ответ на операцию, которую ждут, а не ставят в очередь. `local` — сервер
 * не знает этот стол (рабочее место под входом руководителя): та же работа
 * уходит снимком.
 */
type NowOutcome = { kind: "ok"; result: OpResult } | { kind: "local" } | { kind: "fail" };
export type SendOutcome =
  { kind: "ok"; results: OpResult[] } | { kind: "drop"; lost: boolean } | { kind: "retry" };

export interface Pending {
  count: number;
  /** С какого времени очередь не пуста. */
  since: number | null;
}

export interface OpQueue {
  enqueue: (kind: DeskOpKind, body: DeskOpBody) => void;
  /**
   * Отправить одну операцию сразу и дождаться ответа — когда без ответа
   * сервера дальше идти нельзя (номера ярлыков грузовой приёмки). Повтор
   * после обрыва — с тем же ключом: сервер ответит тем же.
   */
  sendNow: (key: string, kind: DeskOpKind, body: DeskOpBody) => Promise<NowOutcome>;
  flush: () => Promise<void>;
  pending: () => Pending;
  subscribe: (fn: () => void) => () => void;
}

const OPS_KEY = "uklad-desk-ops-v1";
/** Как `MAX_OPS` на сервере. */
const BATCH = 50;
/**
 * Предел работы без связи: столько действий или столько времени стол копит
 * без сервера, дальше работа на нём встаёт (`offlineLimitReached`). Чем дольше
 * стол живёт сам, тем больше его остатки расходятся с тем, что за это время
 * сделали другие столы, — сервер разберёт и это, но спорного станет много.
 * Сами операции очередь не выбрасывает никогда: прежде она молча теряла
 * самые старые после 2000.
 */
export const OFFLINE_MAX_OPS = 1000;
export const OFFLINE_MAX_MS = 4 * 3_600_000;
const RETRY_MS = [2_000, 5_000, 15_000, 30_000];
/** Через сколько неотправленное становится заметным. */
export const STUCK_MS = 10_000;

interface Stored {
  ops: DeskOp[];
  since: number | null;
}

export interface QueueDeps {
  send: (ops: DeskOp[]) => Promise<SendOutcome>;
  read: () => string | null;
  write: (text: string) => void;
  /** Сервер пометил операции: сказать человеку один раз на пачку. */
  onFlagged: (reasons: OpFlag[], kinds: DeskOpKind[]) => void;
  /** Операции выброшены непринятыми: сказать человеку, сколько. */
  onLost: (count: number) => void;
  later: (fn: () => void, ms: number) => void;
  now: () => number;
  newKey: () => string;
}

const isOpLike = (x: unknown): x is DeskOp => {
  if (!x || typeof x !== "object") return false;
  const op = x as DeskOp;
  return (
    typeof op.key === "string" &&
    KINDS.includes(op.kind) &&
    !!op.body &&
    typeof op.body.at === "number"
  );
};

export function createOpQueue(deps: QueueDeps): OpQueue {
  const listeners = new Set<() => void>();
  let sending: Promise<void> | null = null;
  let attempt = 0;

  const load = (): Stored => {
    try {
      const raw = JSON.parse(deps.read() ?? "null") as Partial<Stored> | null;
      const ops = Array.isArray(raw?.ops) ? raw.ops.filter(isOpLike) : [];
      const since = ops.length > 0 && typeof raw?.since === "number" ? raw.since : null;
      return { ops, since: ops.length > 0 ? (since ?? deps.now()) : null };
    } catch {
      return { ops: [], since: null };
    }
  };
  const first = load();
  // Ссылка меняется только вместе с содержимым: этого ждёт useSyncExternalStore.
  let snapshot: Pending = { count: first.ops.length, since: first.since };

  const save = (s: Stored) => {
    deps.write(JSON.stringify(s));
    if (s.ops.length !== snapshot.count || s.since !== snapshot.since) {
      snapshot = { count: s.ops.length, since: s.since };
      for (const fn of listeners) fn();
    }
  };

  const flush = (): Promise<void> => {
    if (sending) return sending;
    sending = (async () => {
      for (;;) {
        const batch = load().ops.slice(0, BATCH);
        if (batch.length === 0) return;
        const out = await deps.send(batch);
        if (out.kind === "retry") {
          const ms = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)];
          attempt += 1;
          deps.later(() => void flush(), ms);
          return;
        }
        attempt = 0;
        // Пока пачка летела, могли прийти новые: снимаем только отправленное.
        const sent = new Set(batch.map((op) => op.key));
        const s = load();
        const rest = s.ops.filter((op) => !sent.has(op.key));
        save({ ops: rest, since: rest.length > 0 ? s.since : null });
        if (out.kind === "drop" && out.lost) deps.onLost(batch.length);
        if (out.kind === "ok") {
          const kindOf = new Map(batch.map((op) => [op.key, op.kind]));
          // Причина и вид — парой: по ним выбирается, что сказать человеку.
          const flagged = out.results.filter(
            (r) => r.status === "flagged" && !r.duplicate && kindOf.has(r.key),
          );
          if (flagged.length > 0) {
            deps.onFlagged(
              flagged.map((r) => r.reason as OpFlag),
              flagged.map((r) => kindOf.get(r.key)!),
            );
          }
        }
      }
    })().finally(() => {
      sending = null;
    });
    return sending;
  };

  // Что осталось с прошлого раза, уходит само.
  if (snapshot.count > 0) deps.later(() => void flush(), 0);

  return {
    enqueue: (kind, body) => {
      const s = load();
      const ops = [...s.ops, { key: deps.newKey(), kind, body }];
      save({ ops, since: s.since ?? deps.now() });
      void flush();
    },
    sendNow: async (key, kind, body) => {
      const out = await deps.send([{ key, kind, body }]);
      if (out.kind === "drop") return out.lost ? { kind: "fail" } : { kind: "local" };
      const result = out.kind === "ok" ? out.results.find((r) => r.key === key) : undefined;
      return result ? { kind: "ok", result } : { kind: "fail" };
    },
    flush,
    pending: () => snapshot,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** Стол копит работу без сервера слишком долго или слишком много. */
export function offlineLimitReached(p: Pending, now: number): boolean {
  if (p.count === 0) return false;
  return p.count >= OFFLINE_MAX_OPS || (p.since != null && now - p.since >= OFFLINE_MAX_MS);
}

/** Отправка пачки. Синхронизация импортируется лениво: стор зависит от слоя данных. */
async function sendToServer(ops: DeskOp[]): Promise<SendOutcome> {
  try {
    const { sendDeskOps } = await import("../store/serverSync");
    const res = await sendDeskOps(async () => {
      const r = await apiRequest("POST", "/desk/ops", { ops });
      if (r.status !== 200) return { status: r.status, before: 0, version: 0, results: [] };
      return {
        status: 200,
        before: Number(r.body.before),
        version: Number(r.body.version),
        results: Array.isArray(r.body.results) ? (r.body.results as OpResult[]) : [],
      };
    });
    if (res.status === 200) return { kind: "ok", results: res.results };
    if (res.status === 404) return { kind: "drop", lost: false };
    // 413 — снимок компании упёрся в лимит: повтор не поможет, человек
    // узнаёт, сколько не дошло.
    if (res.status === 400 || res.status === 413) return { kind: "drop", lost: true };
    return { kind: "retry" };
  } catch {
    return { kind: "retry" };
  }
}

const randomKey = () => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};

/**
 * Сервер не положил отметку: обычно он не знает, кто за столом (бейдж не
 * дошёл или сотрудник сменился). Здесь отметка уже стоит, поэтому человеку
 * нужно сказать, что на сервере её нет.
 */
async function sayFlagged(kinds: DeskOpKind[], reasons: OpFlag[]) {
  const { useEditor } = await import("../store");
  const why = flagReasonKey(kinds, reasons);
  if (why) {
    useEditor.getState().notify("error", why);
    return;
  }
  const moving = kinds.includes("pack_move");
  const packing = kinds.some((k) => k.startsWith("pack_"));
  const picking = kinds.some((k) => k.startsWith("pick_"));
  const receiving = kinds.some((k) => k.startsWith("recv_"));
  const shipping = kinds.includes("ship_run") || kinds.some((k) => k.startsWith("sort_"));
  const deciding = kinds.includes("dispute_resolve") || kinds.includes("cancel_putback");
  const counting = kinds.includes("inv_count") || kinds.includes("inv_cell");
  const tasking = kinds.includes("task_take") || kinds.includes("task_done");
  useEditor
    .getState()
    .notify(
      "error",
      moving
        ? "ws.opMoveRejected"
        : packing
          ? "ws.opPackRejected"
          : picking
            ? "ws.opPickRejected"
            : receiving
              ? "ws.opRecvRejected"
              : shipping
                ? "ws.opShipRejected"
                : deciding
                  ? "ws.opDisputeRejected"
                  : counting
                    ? "ws.opCountRejected"
                    : tasking
                      ? "ws.opTaskRejected"
                      : "ws.opRejected",
    );
}

/**
 * Сервер не принял операцию: копия стола уже содержит эту работу, а на
 * сервере её нет. Снимок стол не пишет, поэтому забирает серверный сам.
 */
async function resync() {
  const { resyncDesk } = await import("../store/serverSync");
  await resyncDesk();
}

async function sayNoWarehouse() {
  const { useEditor } = await import("../store");
  useEditor.getState().notify("error", "ws.deskNoWarehouse");
}

async function sayLost(n: number) {
  const { useEditor } = await import("../store");
  useEditor.getState().notify("error", "ws.opLost", { vars: { n } });
}

const queue = createOpQueue({
  send: sendToServer,
  read: () => readLocal(OPS_KEY),
  write: (text) => writeLocal(OPS_KEY, text),
  onFlagged: (reasons, kinds) => {
    if (reasons.includes("warehouse")) void sayNoWarehouse();
    else void sayFlagged(kinds, reasons);
    void resync();
  },
  onLost: (n) => {
    void sayLost(n);
    void resync();
  },
  later: (fn, ms) => void setTimeout(fn, ms),
  now: () => Date.now(),
  newKey: randomKey,
});

/** Отметка смены — не работа с кодом: набранное ждёт следующего действия. */
const withTyped = (kind: DeskOpKind, body: DeskOpBody): DeskOpBody =>
  kind === "shift_mark" || kind === "shift_undo" ? body : { ...body, ...takeTyped() };

export const deskOps: OpQueue = {
  ...queue,
  enqueue: (kind, body) => queue.enqueue(kind, withTyped(kind, body)),
  sendNow: (key, kind, body) => queue.sendNow(key, kind, withTyped(kind, body)),
};

/** Неотправленное — для пометки на рабочем месте. */
export function usePendingOps(): Pending {
  return useSyncExternalStore(deskOps.subscribe, deskOps.pending, deskOps.pending);
}
