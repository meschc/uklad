import { setApiOrg, type RequestOpts } from "../data/api";
import { makeBackup } from "../backup";
import { SECRET_INTEGRATION_FIELDS } from "../integrations";
import { diffCabinet, splitCabinet, withoutOwnerValues, type Split } from "../data/cabinetRows";
import { dropMoves, mergeOverWork } from "../data/goodsMerge";
import { deskOps } from "../data/opQueue";
import {
  snapshotRepository,
  type DeskVersion,
  type Rejected,
  type Snapshot,
} from "../data/snapshotRepository";
import { planRepository } from "../data/planRepository";
import { readLocal, removeLocal, writeLocal } from "../safeStorage";
import { readSaved, writeSaved } from "./persistStorage";
import { PERSIST_KEY, PERSIST_VERSION, persistedState, useEditor } from "./index";
import { selectIsOwner, selectRole } from "./session.slice";
import { blankWarehouse } from "./seed";
import { emptyWarehouseData } from "./warehouseData";
import { takenHere } from "../workstation";
import { nowMs } from "../utils";

/**
 * Кабинет компании живёт на сервере (ADR 0010), браузер держит его копию.
 *
 * Пока работа склада не разложена по таблицам, сервер хранит снимок целиком —
 * тот же объект, что `partialize` пишет в localStorage. Отсюда простые правила:
 *
 * — При входе сервер главнее. Снимок новее копии в браузере — копия
 *   заменяется снимком (через хранилище и перезагрузку, то есть те же
 *   миграции и проверку формы, что у обычного запуска).
 * — Новая компания начинает с пустого склада, а не с демо: демо остаётся
 *   кнопкой на экране входа без сервера.
 * — Правки уходят на сервер сами, через полторы секунды тишины. Сервер
 *   принимает запись, только если знает её версию. Версию двигает каждый
 *   скан стола, поэтому на отказ кабинет берёт свежий снимок и накладывает
 *   на него свою правку (`goodsMerge.ts`): разные записи ложатся обе, на
 *   одной и той же склад главнее, о не легших правках говорим. Не вышло
 *   (нет связи, другой формат, три раза подряд) — свежий снимок, а свои
 *   незаписанные правки человек найдёт в отложенной копии.
 * — Нет связи — работаем дальше в браузере, пометка «не записано» живёт в
 *   хранилище и переживает перезагрузку; запись повторится сама.
 * — Копия в браузере, которую нельзя признать записанной (незаписанные
 *   правки или копия до первого входа), перед заменой откладывается в
 *   `BEFORE_SYNC_KEY`. Выход с отложенной копией спрашивает и даёт её скачать.
 * — Снимок — весь кабинет, поэтому писать его может только руководитель
 *   (сервер отвечает 403 остальным). Стол с пропуском (`snapshot.desk`) снимок
 *   не пишет вовсе: его работа уходит операциями (`data/opQueue.ts`), а копию
 *   он сам подтягивает, когда версия на сервере ушла вперёд — без
 *   перезагрузки, пока в очереди нет неотправленного. Копию, которая разошлась
 *   с сервером (операцию он не принял), стол тоже забирает заново.
 *
 * Часть сохранения принадлежит устройству, а не компании: кто вошёл, какой
 * это компьютер, смена у стола, тема и язык. На сервер она не уходит и при
 * замене копии остаётся своей.
 */

/**
 * Пометка синхронизации: чья копия, какой версии, есть ли незаписанное.
 * «Чья» — компания и почта вошедшего: в одной компании люди видят разное
 * (сервер режет снимок по складу и разделам), а версия у снимка общая. По
 * одной компании копия владельца на общем компьютере доставалась следующему
 * вошедшему — начальнику другого склада (`e2e/server/roles.spec.ts`).
 *
 * Копия стола помечена ещё и его устройством (`desk`): сервер режет снимок
 * стола по его складу, а почта у стола — того руководителя, что его привязал.
 * Без этой пометки полная копия владельца после привязки оставалась на столе
 * со всеми складами, а стол, перепривязанный на другой склад, держал работу
 * первого, пока версия снимка не уйдёт вперёд.
 */
interface SyncMeta {
  orgId: string;
  /** Почта вошедшего, строчными. Нет — копия с прошлой версии, считаем чужой. */
  email?: string;
  /** Копия стола: id его устройства. Нет — копия кабинета руководителя. */
  desk?: string;
  version: number;
  dirty: boolean;
}

const SYNC_KEY = "uklad-sync-v1";
/** Сюда откладываются незаписанные правки, если сервер оказался новее. */

/** Реквизиты и тариф в правке шлёт только владелец (`withoutOwnerValues`). */
const ownerOnly: typeof withoutOwnerValues = (c) =>
  selectIsOwner(useEditor.getState()) ? c : withoutOwnerValues(c);

export const BEFORE_SYNC_KEY = `${PERSIST_KEY}.before-sync`;
/** Сказать человеку после перезагрузки, что его правки отложены. */
const NOTE_KEY = "uklad-sync-note";

const DEVICE_KEYS = [
  "session",
  "thisDeviceId",
  "stationSession",
  "stationLock",
  "packSession",
  "seenHints",
  "profile",
] as const;

/** Только у стола: приёмка идёт на своём устройстве, а не на компании. */
const DESK_LOCAL_KEYS = [...DEVICE_KEYS, "receiving"] as const;

/**
 * Правки руководителя копятся столько и уходят одной записью. Закрыл вкладку
 * раньше — запись уходит сразу при уходе (`onLeave`): иначе после закрытия
 * склад успевал сдвинуть версию сканами, и при следующем входе правка
 * (например, новая работа) уходила в отложенную копию, а не на сервер.
 */
const SAVE_DELAY_MS = 5000;
/** Как часто стол спрашивает версию снимка. */
const DESK_POLL_MS = 20_000;
// Кабинет руководителя спрашивает номер версии так часто…
const LIVE_POLL_MS = 3_000;
/** Кабинет только для чтения забирает снимок не чаще: версия растёт от чужих сканов. */
const VIEWER_LOAD_MS = 15_000;
// …а снимок целиком забирает не чаще этого: при сплошных сканах иначе
// браузер качал бы весь кабинет каждые три секунды.
const LIVE_LOAD_MS = 6_000;
// Подряд наложить правку на свежий снимок — не больше стольких раз.
const MAX_REBASES = 3;
const RETRY_MS = 30_000;

type Persisted = ReturnType<typeof persistedState>;

/**
 * Записи кабинета идут по одной: запись снимка и пачка операций стола не
 * обгоняют друг друга, иначе версия, сдвинутая операциями, не совпала бы с
 * той, что запись снимка только что отправила.
 */
let lane: Promise<unknown> = Promise.resolve();
function inLane<T>(fn: () => Promise<T>): Promise<T> {
  const run = lane.then(fn);
  lane = run.catch(() => undefined);
  return run;
}

/**
 * Отправить операции стола в общей очереди записей. Операции меняют снимок
 * на сервере, а в копии здесь то же уже лежит (отметка поставлена до
 * отправки): копия, которая была на версии `before`, сдвигается на
 * `version`. Была на другой — кто-то писал ещё, и следующая запись снимка
 * честно получит конфликт.
 */
export function sendDeskOps<T extends { before: number; version: number } | null>(
  send: () => Promise<T>,
): Promise<T> {
  return inLane(async () => {
    const out = await send();
    const meta = readMeta();
    if (out && meta && meta.version === out.before && out.version !== out.before) {
      writeMeta({ ...meta, version: out.version });
    }
    return out;
  });
}

/**
 * Вход этого стола перехвачен: тот же бейдж отсканировали за другим столом.
 * Сервер уже не пишет сюда работу этого человека — стол выходит и говорит,
 * где он теперь (`BadgeLogin`).
 */
function noteTaken(t: NonNullable<DeskVersion["taken"]>) {
  const s = useEditor.getState();
  if (takenHere(s.stationSession, t, nowMs())) s.stationTakenOver({ at: t.at, by: t.by });
}

function readMeta(): SyncMeta | null {
  try {
    const raw = JSON.parse(readLocal(SYNC_KEY) ?? "null") as Partial<SyncMeta> | null;
    if (!raw || typeof raw.orgId !== "string" || typeof raw.version !== "number") return null;
    return {
      orgId: raw.orgId,
      ...(typeof raw.email === "string" ? { email: raw.email } : {}),
      ...(typeof raw.desk === "string" && raw.desk ? { desk: raw.desk } : {}),
      version: raw.version,
      dirty: raw.dirty === true,
    };
  } catch {
    return null;
  }
}

function writeMeta(meta: SyncMeta) {
  writeLocal(SYNC_KEY, JSON.stringify(meta));
}

/**
 * Есть ли правки, которых нет на сервере. Неотправленные операции стола
 * тоже считаются: у стола копия «чистая», но очередь — единственное место,
 * где живёт его работа.
 */
export function hasUnsyncedChanges(): boolean {
  return readMeta()?.dirty === true || deskOps.pending().count > 0;
}

/**
 * Лежит ли в браузере копия кабинета компании. Пока лежит, демо по ссылке не
 * открывается: под демо-пропуском человек увидел бы не демо, а чужой склад
 * (вход кончился, `sessionLost`, а данные остались).
 */
export function holdsCompanyCopy(): boolean {
  return Boolean(readMeta()?.orgId);
}

/** Копия в браузере — копия этого стола (а не кабинета, открытого на нём). */
export function holdsDeskCopy(): boolean {
  const desk = readMeta()?.desk;
  return Boolean(desk) && desk === useEditor.getState().thisDeviceId;
}

/** Есть ли отложенная копия — правки, проигравшие свежему снимку. */
export function hasDeferredCopy(): boolean {
  return readLocal(BEFORE_SYNC_KEY) !== null;
}

/**
 * Отложенная копия файлом резервной копии (`lib/backup.ts`): её можно
 * восстановить в профиле тем же путём, что и любую копию. `null` — копии нет.
 */
export function deferredCopyFile(): { fileName: string; text: string } | null {
  try {
    const raw = JSON.parse(readSaved(BEFORE_SYNC_KEY) ?? "null") as {
      state?: Record<string, unknown>;
      version?: number;
      savedAt?: number;
    } | null;
    if (!raw?.state || typeof raw.version !== "number") return null;
    const at = typeof raw.savedAt === "number" ? raw.savedAt : Date.now();
    return {
      fileName: `uklad-deferred-${new Date(at).toISOString().slice(0, 10)}.json`,
      text: JSON.stringify(makeBackup(raw.state, raw.version, at)),
    };
  } catch {
    return null;
  }
}

/**
 * Пометка «здесь ничьей работы нет» — вместе со стиранием данных на выходе.
 * После выхода кабинет заново сеет демо; без пометки следующий вход принял
 * бы его за неизвестную работу и отложил копию, а выход каждый раз
 * спрашивал бы про неё.
 */
export function markSignedOut() {
  writeMeta({ orgId: "", version: 0, dirty: false });
}

/**
 * Пароли и токены подключений (WB, Ozon, Честный знак…) в снимок не идут:
 * снимок лежит в базе и в её копиях открытым JSON. Они остаются на этом
 * устройстве, пока подключения не переедут на сервер с шифрованием.
 */
const SECRET_FIELDS = [...SECRET_INTEGRATION_FIELDS];
type Integrations = Persisted["integrations"];

function withoutSecrets(all: Integrations): Integrations {
  const out: Integrations = {};
  for (const [id, cfg] of Object.entries(all ?? {})) {
    const copy = { ...cfg };
    for (const f of SECRET_FIELDS) delete copy[f];
    out[id] = copy;
  }
  return out;
}

/** Вернуть пароли и токены этого устройства в пришедшие с сервера подключения. */
function withLocalSecrets(fromServer: unknown, local: Integrations): Integrations {
  const out: Integrations = { ...((fromServer as Integrations | undefined) ?? {}) };
  for (const [id, cfg] of Object.entries(local ?? {})) {
    if (!out[id]) continue;
    for (const f of SECRET_FIELDS) if (cfg[f]) out[id] = { ...out[id], [f]: cfg[f] };
  }
  return out;
}

/** Что уходит на сервер: всё сохранение, кроме частей устройства и секретов. */
export function companyPart(state: Persisted): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ...state,
    integrations: withoutSecrets(state.integrations),
  };
  for (const key of DEVICE_KEYS) delete out[key];
  return out;
}

/** Как стор принимает сохранённое — тем же путём кладём свежий снимок. */
const persistMerge = () => useEditor.persist.getOptions().merge;

/** Части устройства из текущего сохранения — остаются своими при замене. */
function devicePart(state: Persisted): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of DEVICE_KEYS) out[key] = state[key];
  return out;
}

/**
 * Пустой кабинет новой компании: ни одного склада (только место под него,
 * `placeholder`), без товаров, истории и демо-переписки. Склад человек
 * заводит сам — подставленный без спроса «Мой склад» читался как ошибка
 * (Кирилл 1 ноя). Настройки, которые не являются данными (категории, шаблоны
 * полок и наклеек, адресация, тариф), остаются заводскими. Экспорт — для теста.
 */
export function blankCabinet(current: Persisted, email: string): Persisted {
  const warehouse = {
    ...blankWarehouse("", "mezzanine", ""),
    staff: [],
    partners: [],
    placeholder: true,
  };
  return {
    ...current,
    ...emptyWarehouseData(),
    warehouse,
    otherWarehouses: [],
    warehouseData: {},
    activeFloorId: warehouse.floors[0].id,
    products: [],
    placements: {},
    fieldValues: {},
    account: { type: "company", name: "" },
    profile: { ...current.profile, name: "", email },
    integrations: {},
    chats: {},
    staffEvents: [],
    payAdjustments: [],
    stationSession: null,
    packSession: null,
    // Номера тары и паллет — с начала: счётчик демо (UK-BOX-741) в новой
    // компании читался как чужая тара (прогон FBS 04.12, п. 18).
    boxSeq: 0,
    palletSeq: 0,
  };
}

/**
 * Страница уже перезагружается на новую копию. С этой минуты старая копия в
 * памяти ничего не пишет: иначе правка в последний миг пометила бы свежую
 * копию незаписанной, а уход со страницы отправил бы отклонённое ещё раз.
 */
let leaving = false;

/** Заменить копию в браузере и перезапустить кабинет на ней. */
function replaceWith(state: Record<string, unknown>, format: number, meta: SyncMeta) {
  try {
    writeSaved(PERSIST_KEY, JSON.stringify({ state, version: format }));
  } catch (err) {
    // Как раньше с `writeLocal`: сбой записи не останавливает вход, но виден.
    console.warn("[uklad] копия сервера не записалась на устройство", err);
  }
  writeMeta(meta);
  leaving = true;
  window.location.reload();
}

let activeFlush: (() => Promise<boolean>) | null = null;
let activeResync: (() => Promise<void>) | null = null;
let activeRestart: (() => Promise<void>) | null = null;

/**
 * Компьютер только что стал столом: в памяти и на устройстве ещё копия
 * кабинета руководителя со всеми складами. Сверяемся заново — сервер теперь
 * отдаёт снимок стола, и копия заменяется им (с перезагрузкой страницы).
 */
export function restartServerSync(): Promise<void> {
  return activeRestart ? activeRestart() : Promise.resolve();
}

/**
 * Стол: операцию сервер не принял или потерял — копия здесь разошлась с
 * сервером, пора забрать серверную. Руководителю и демо не нужно: там работу
 * пишет снимок.
 */
export function resyncDesk(): Promise<void> {
  return activeResync ? activeResync() : Promise.resolve();
}

/**
 * Запустить синхронизацию для вошедшей компании. Возвращает остановку —
 * её зовут при выходе и при потере сессии.
 */
/**
 * Что делать с копией в браузере перед заменой снимком сервера.
 * `drop` — копия другого человека (вход кончился, сел следующий): не наша
 * работа, отложить её значило бы отдать её на скачивание этому входу; заодно
 * уходит и отложенная раньше. `keep` — терять нечего: пометка чистая или её
 * нет вовсе. Нет пометки — чистый браузер, в копии только посев демо (его
 * сеет первая загрузка страницы); раньше такую копию откладывали, и тост
 * «правки отложены» видел каждый новый человек сразу после первого входа
 * (staging 25.12, l-sync-note-fresh-login). Работа в браузере без сервера
 * была до запуска, живых таких копий нет. `defer` — незаписанные правки:
 * это может быть единственная их копия.
 */
export function beforeReplace(meta: SyncMeta | null, mine: boolean): "drop" | "keep" | "defer" {
  if (meta?.orgId && !mine) return "drop";
  return meta?.dirty ? "defer" : "keep";
}

export function startServerSync(orgId: string): () => void {
  setApiOrg(orgId);
  const email = (useEditor.getState().session.user.email ?? "").trim().toLowerCase();
  const same = (m: SyncMeta | null): m is SyncMeta => m?.orgId === orgId && m.email === email;
  /** Копия кабинета этого человека в этой компании, а не чья-то ещё и не стола. */
  const mine = (m: SyncMeta | null): m is SyncMeta => same(m) && !m.desk;
  /** Устройство стола — то, на котором открыта страница сейчас. */
  const deskRef = () => useEditor.getState().thisDeviceId ?? "";
  /** Копия этого стола: тот же вход и то же устройство. */
  const mineDesk = (m: SyncMeta | null): m is SyncMeta =>
    same(m) && Boolean(m.desk) && m.desk === deskRef();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Запись назначена и ещё не началась: при уходе со страницы её пора отправить.
  let queued = false;
  let inflight: Promise<boolean> | null = null;
  let lastSent = "";
  // До сверки с сервером писать нечего и сравнивать не с чем: шум стора на
  // старте (тосты, выбор этажа) иначе поднял бы версию без единой правки.
  let booted = false;
  let rejected: Rejected | null = null;
  // Сервер отдал снимок столу: писать его не нужно и нельзя.
  let desk = false;
  // Тот же режим, но это не стол, а кабинет только для чтения (продавец,
  // роль без записи): версию он спрашивает у кабинета, а не у стола —
  // `/api/desk/version` ему 404, и снимок ему приходит без пометки `desk`
  // (прогон FBS 04.12: продавец не видел ни сборки, ни своей отмены до
  // перезагрузки).
  let viewer = false;
  // Копия стола разошлась с сервером: забрать серверную, как только очередь пуста.
  let needsResync = false;
  // Что лежит на сервере на версии `version`, разложенное по строкам: от
  // него считается правка «только изменённое». Нет его или версия другая
  // (стол сдвинул её операциями) — пишем кабинет целиком.
  let base: { version: number; split: Split; data: Record<string, unknown> } | null = null;
  // Сколько раз подряд правка накладывалась на свежий снимок: столы могут
  // успеть ещё раз, но бесконечно догонять их не будем.
  let rebases = 0;
  let stripped = false;

  /** Снимок не для этой роли: не пишем и не повторяем, говорим один раз. */
  /**
   * Режим просмотра — по ответу сервера, а не по сохранённому: роль могли
   * поменять. Включился — человеку говорим один раз, почему правки не идут.
   */
  const markReadOnly = (on: boolean, writable: string[] = []) => {
    const s = useEditor.getState();
    const keys = on && writable.length > 0 ? writable : undefined;
    const same = JSON.stringify(s.session.writable ?? null) === JSON.stringify(keys ?? null);
    if (Boolean(s.session.readOnly) === on && same) return;
    useEditor.setState({ session: { ...s.session, readOnly: on || undefined, writable: keys } });
    if (on && !keys && !s.session.readOnly) s.notify("info", "sync.readOnly");
  };
  // Роль пишет часть кабинета: правка уходит «только изменённым», а копию
  // целиком сервер у неё не примет.
  let scoped = false;

  const forbid = (error: "sync.err.forbidden" | "sync.err.noWarehouse" = "sync.err.forbidden") => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    // В браузере не копия этой компании (демо после выхода, другая
    // компания): показать её под этим входом нельзя — человек принял бы
    // демо-склады за свои. Пустой кабинет, и запись не идёт.
    const meta = readMeta();
    if (!mine(meta) && !mineDesk(meta)) {
      // Отказ повторится после перезагрузки — тогда человек его и увидит.
      const current = persistedState(useEditor.getState());
      return replaceWith(blankCabinet(current, current.session.user.email), PERSIST_VERSION, {
        orgId,
        email,
        version: 0,
        dirty: false,
      });
    }
    useEditor.getState().notify("error", error);
  };

  const schedule = (ms = SAVE_DELAY_MS) => {
    if (stopped || leaving) return;
    clearTimeout(timer);
    queued = true;
    timer = setTimeout(() => void flush(), ms);
  };

  /** Записать на сервер. `true` — на сервере то же, что здесь. */
  const flush = (opts?: RequestOpts): Promise<boolean> => {
    if (leaving) return Promise.resolve(false);
    if (inflight) return inflight;
    queued = false;
    inflight = inLane(async () => {
      const meta = readMeta();
      if (stopped || leaving || !booted || !mine(meta)) return false;
      if (desk) return true;
      const data = companyPart(persistedState(useEditor.getState()));
      const text = JSON.stringify(data);
      if (text === lastSent) {
        if (meta.dirty) writeMeta({ ...meta, dirty: false });
        return true;
      }
      const next = splitCabinet(data);
      const changes = base && meta.version > 0 && base.version === meta.version ? base : null;
      if (scoped && !changes) {
        // Целиком пишет только «Персонал»: забираем свежее и считаем от него.
        writeMeta({ ...meta, dirty: true });
        void inLane(boot);
        return false;
      }
      const res = changes
        ? await snapshotRepository.saveChanges(
            meta.version,
            PERSIST_VERSION,
            ownerOnly(diffCabinet(changes.split, next, data.products)),
            opts,
          )
        : await snapshotRepository.save(meta.version, PERSIST_VERSION, data, opts);
      if (!res.ok) {
        writeMeta({ ...meta, dirty: true });
        if (res.error === "sync.err.forbidden") forbid();
        else schedule(RETRY_MS);
        // Сервер не принял данные — повтор не поможет, человеку нужно знать.
        if (res.error === "sync.err.badData" || res.error === "sync.err.tooBig") {
          useEditor.getState().notify("error", res.error);
        }
        return false;
      }
      if ("diverged" in res.data) {
        // Правка считалась не от того, что на сервере: ничего не записано,
        // сразу пишем кабинет целиком (роль с частью модулей — забирает свежее).
        base = null;
        if (scoped) {
          writeMeta({ ...meta, dirty: true });
          void inLane(boot);
          return false;
        }
        writeMeta({ ...meta, dirty: true });
        schedule(0);
        return false;
      }
      if ("conflict" in res.data && !res.data.rejected && changes && rebases < MAX_REBASES) {
        // Версию сдвинул склад (сканы) или другой руководитель: наложить свою
        // правку на свежий снимок, а не откладывать её (`goodsMerge.ts`).
        rebases += 1;
        if (await rebase(changes.data, data)) return false;
      }
      if ("conflict" in res.data && res.data.rejected === "stock" && changes && !stripped) {
        // Товар не сошёлся (`stockBalance.js`): движения снимаем, остальную
        // правку пишем. Не приняли и её — обычная перезагрузка.
        stripped = true;
        if (withoutGoods(changes.data, data)) {
          writeMeta({ ...meta, dirty: true });
          schedule(0);
          return false;
        }
      }
      if ("conflict" in res.data) {
        // Кто-то записал раньше нас: забираем свежее, своё откладываем.
        // Сервер не принял движение товара или удаление каталога — человеку
        // говорим именно это.
        if (res.data.rejected) rejected = res.data.rejected;
        // Отказ не из-за версии: на сервере та же, и перезагрузка с ней сочла
        // бы копию свежей и слала бы отклонённое по кругу. Версия 0 — забрать
        // кабинет с сервера, своё отложить.
        writeMeta({ ...meta, ...(res.data.rejected ? { version: 0 } : {}), dirty: true });
        void inLane(boot);
        return false;
      }
      lastSent = text;
      base = { version: res.data.saved, split: next, data };
      rebases = 0;
      stripped = false;
      writeMeta({ orgId, email, version: res.data.saved, dirty: false });
      return true;
    }).finally(() => {
      inflight = null;
    });
    return inflight;
  };

  /** Своя правка без движений товара — в стор; `false` — снять не вышло. */
  const withoutGoods = (was: Record<string, unknown>, mine: Record<string, unknown>) => {
    const kept = dropMoves(was, mine);
    const keep = persistMerge();
    if (!kept || !keep) return false;
    const current = persistedState(useEditor.getState());
    const persisted = {
      ...kept,
      integrations: withLocalSecrets(kept.integrations, current.integrations),
      ...devicePart(current),
    };
    useEditor.setState(keep(persisted, useEditor.getState()), true);
    useEditor.getState().notify("error", "sync.goodsRefused");
    return true;
  };

  /**
   * Свежий снимок с сервера и поверх — своя правка с прошлой версии. Склад
   * главнее на той же записи: такие места не легли, человеку говорим.
   * `false` — наложить не вышло (нет связи, другой формат), пусть решает
   * обычная перезагрузка.
   */
  const rebase = async (was: Record<string, unknown>, mine: Record<string, unknown>) => {
    const res = await snapshotRepository.load();
    if (stopped || !res.ok || !res.data || res.data.desk || res.data.viewer) return false;
    const snap = res.data;
    if (snap.format !== PERSIST_VERSION) return false;
    const merged = mergeOverWork(was, mine, snap.data);
    if (!merged) return false;
    const keep = persistMerge();
    if (!keep) return false;
    const current = persistedState(useEditor.getState());
    const persisted = {
      ...merged.data,
      integrations: withLocalSecrets(merged.data.integrations, current.integrations),
      ...devicePart(current),
    };
    useEditor.setState(keep(persisted, useEditor.getState()), true);
    base = { version: snap.version, split: splitCabinet(snap.data), data: snap.data };
    writeMeta({ orgId, email, version: snap.version, dirty: true });
    if (merged.goods) useEditor.getState().notify("warning", "sync.goodsLost");
    else if (merged.lost > 0) useEditor.getState().notify("warning", "sync.rebaseLost");
    schedule(0);
    return true;
  };

  const boot = async () => {
    const res = await snapshotRepository.load();
    if (stopped) return;
    if (!res.ok) {
      if (res.error === "sync.err.forbidden" || res.error === "sync.err.noWarehouse") {
        return forbid(res.error);
      }
      schedule(RETRY_MS);
      return;
    }
    const meta = readMeta();
    const current = persistedState(useEditor.getState());
    const snap = res.data;
    markReadOnly(snap?.viewer === true, snap?.writable);
    scoped = snap?.viewer === true && (snap.writable?.length ?? 0) > 0;

    // Чистая пометка или её нет — копия совпадает с сервером (своя) или здесь
    // только демо (после выхода или в чистом браузере): терять нечего.
    // Незаписанные правки перед заменой откладываем: это может быть
    // единственная их копия.
    const deferIfNeeded = () => {
      const what = beforeReplace(meta, mine(meta));
      if (what === "drop") removeLocal(BEFORE_SYNC_KEY);
      if (what !== "defer") return;
      try {
        writeSaved(
          BEFORE_SYNC_KEY,
          JSON.stringify({ state: current, version: PERSIST_VERSION, savedAt: Date.now() }),
        );
      } catch (err) {
        // Отложить негде (хранилище переполнено). Выход тогда копию не
        // предложит: `hasDeferredCopy` видит только записанное.
        console.warn("[uklad] данные до входа не отложились", err);
      }
      try {
        // Причину, которую ещё не показали, общей не подменяем.
        const known = rejected ?? sessionStorage.getItem(NOTE_KEY);
        sessionStorage.setItem(NOTE_KEY, known ?? "conflict");
      } catch {
        // без пометки человек просто не увидит тост
      }
    };

    if (!snap) {
      // На сервере пусто. Своя работа в браузере — отправляем её; чужая
      // (демо или другая компания) — начинаем с пустого склада.
      if (mine(meta)) {
        writeMeta({ ...meta, version: 0, dirty: true });
        booted = true;
        void flush();
        return;
      }
      deferIfNeeded();
      const blank = blankCabinet(current, current.session.user.email);
      return replaceWith(blank, PERSIST_VERSION, { orgId, email, version: 0, dirty: true });
    }

    if (snap.desk && !deskRef()) {
      // Пропуск стола жив, а устройство из сохранения пропало (например,
      // запись не влезла в хранилище). Пометить копию столом нечем: замена
      // снимком крутилась бы перезагрузками по кругу. Копию — пустым
      // кабинетом (версия 0 — уже пустой, второй раз не меняем) и ошибка.
      if (mine(meta) && meta.version === 0) return forbid();
      removeLocal(BEFORE_SYNC_KEY);
      return replaceWith(blankCabinet(current, current.session.user.email), PERSIST_VERSION, {
        orgId,
        email,
        version: 0,
        dirty: false,
      });
    }

    if (snap.desk && !mineDesk(meta)) {
      // Стол, а копия здесь — кабинета (руководитель привязал стол там, где
      // работал) или другого стола (перепривязали на другой склад). Её
      // заменяем снимком стола целиком и не откладываем: отложенную можно
      // скачать при выходе, а писать её стол всё равно не вправе.
      removeLocal(BEFORE_SYNC_KEY);
      const device = devicePart(current);
      return replaceWith(
        {
          ...snap.data,
          integrations: withLocalSecrets(snap.data.integrations, current.integrations),
          ...device,
          // Смена и начатая упаковка — того стола, не этого.
          stationSession: null,
          stationLock: null,
          packSession: null,
        },
        snap.format,
        { orgId, email, desk: deskRef(), version: snap.version, dirty: false },
      );
    }

    if ((snap.desk && mineDesk(meta)) || (snap.viewer && !scoped && mine(meta))) {
      // Стол копию не пишет, поэтому «незаписанного» у него нет.
      desk = true;
      viewer = !snap.desk;
      booted = true;
      if (meta.dirty) writeMeta({ ...meta, dirty: false });
      if (meta.version !== snap.version) applyDeskCopy(snap);
      return;
    }

    if (mine(meta) && meta.version === snap.version) {
      // Незаписанное с прошлого раза сравниваем с тем, что на сервере, а не
      // с собой — иначе оно так и не уйдёт.
      lastSent = meta.dirty ? JSON.stringify(snap.data) : JSON.stringify(companyPart(current));
      base = { version: snap.version, split: splitCabinet(snap.data), data: snap.data };
      booted = true;
      if (meta.dirty) void flush();
      return;
    }

    deferIfNeeded();
    const integrations = withLocalSecrets(snap.data.integrations, current.integrations);
    // Профиль живёт на устройстве. На новом устройстве в нём заводской
    // «Кирилл» из демо — чужое имя и почта в настоящем аккаунте, поэтому
    // профиль чужой копии берёт имя и почту из сессии.
    const device = devicePart(current);
    if (!mine(meta)) {
      device.profile = {
        ...current.profile,
        name: current.session.user.name ?? "",
        email: current.session.user.email,
      };
    }
    replaceWith({ ...snap.data, integrations, ...device }, snap.format, {
      orgId,
      email,
      version: snap.version,
      dirty: false,
    });
  };

  /**
   * Заменить копию стола свежим снимком, не перезагружая страницу: открытый
   * шаг сборки или приёмки остаётся на экране. Пока в очереди есть
   * неотправленная работа, копию не трогаем — она уйдёт, и тогда подтянется.
   */
  const applyDeskCopy = (snap: Snapshot): boolean => {
    if (deskOps.pending().count > 0) return false;
    if (snap.format !== PERSIST_VERSION) {
      // Другая версия формата: нужны миграции, их проходит только загрузка.
      replaceWith(snap.data, snap.format, {
        orgId,
        email,
        ...(snap.desk ? { desk: deskRef() } : {}),
        version: snap.version,
        dirty: false,
      });
      return true;
    }
    const current = persistedState(useEditor.getState());
    const keep: Record<string, unknown> = {};
    for (const key of DESK_LOCAL_KEYS) keep[key] = current[key];
    const persisted = {
      ...snap.data,
      integrations: withLocalSecrets(snap.data.integrations, current.integrations),
      ...keep,
    };
    const merge = persistMerge();
    if (!merge) return false;
    useEditor.setState(merge(persisted, useEditor.getState()), true);
    writeMeta({
      orgId,
      email,
      ...(snap.desk ? { desk: deskRef() } : {}),
      version: snap.version,
      dirty: false,
    });
    needsResync = false;
    return true;
  };

  /** Один заход стола: версия ушла вперёд или копия разошлась — забрать снимок. */
  const deskTick = async () => {
    if (stopped || !desk || !booted) return;
    // Свой заход у кабинета только для чтения — в `liveTick`; здесь только
    // просьба забрать снимок сейчас (`resyncDesk` после отмены продавцом).
    if (viewer) return needsResync ? viewerTick() : undefined;
    // Версию спрашиваем и с неотправленной работой: в том же ответе сервер
    // говорит, что вход этого стола перехвачен другим (миграция 049).
    const v = await snapshotRepository.version();
    if (stopped) return;
    if (v.ok && v.data.taken) noteTaken(v.data.taken);
    if (deskOps.pending().count > 0) return;
    if (!needsResync) {
      const meta = readMeta();
      if (!v.ok || v.data.version === null || !mineDesk(meta)) return;
      if (meta.version === v.data.version) return;
    }
    const res = await snapshotRepository.load();
    if (stopped || !res.ok || !res.data?.desk) return;
    applyDeskCopy(res.data);
  };
  /**
   * Заход кабинета только для чтения: версия кабинета ушла вперёд — забрать
   * снимок. Версия общая на компанию и у живого склада растёт почти с каждым
   * сканом, а снимок продавца — самый тяжёлый ответ сервера: без своей
   * просьбы (`resyncDesk`) — не чаще раза в `VIEWER_LOAD_MS` («Безопасность»
   * #366). Скрытая вкладка не спрашивает вовсе (`liveTimer`).
   */
  let viewerLoadedAt = 0;
  const viewerTick = async () => {
    const meta = readMeta();
    if (!mine(meta)) return;
    if (!needsResync) {
      if (Date.now() - viewerLoadedAt < VIEWER_LOAD_MS) return;
      const v = await snapshotRepository.liveVersion();
      if (stopped || !v.ok || v.data === null || v.data === meta.version) return;
    }
    viewerLoadedAt = Date.now();
    const res = await snapshotRepository.load();
    // Просьба забрать снимок исполнена; не вышло — следующий заход сверит версию.
    needsResync = false;
    if (stopped || !res.ok || !res.data?.viewer || res.data.desk) return;
    markReadOnly(true, res.data.writable);
    applyDeskCopy(res.data);
  };
  const deskTimer = setInterval(() => {
    if (document.visibilityState === "visible") void inLane(deskTick);
  }, DESK_POLL_MS);

  /**
   * Кабинет руководителя видит работу склада без перезагрузки: раз в три
   * секунды спрашивает номер версии (одно число), ушёл вперёд — забирает
   * снимок и кладёт его в стор, как копию стола. Своя незаписанная правка —
   * сначала запись: на отказ она сама наложится на свежее (`rebase`).
   * Тысяча сканов подряд — всё равно один снимок раз в шесть секунд. Нет
   * сети — тихо ждём следующего захода. Скрытая вкладка не спрашивает.
   */
  let liveLoadedAt = 0;
  const liveTick = async () => {
    // Кабинет только для чтения видит работу склада так же быстро, как
    // руководитель: заказ собирают — продавец видит это без перезагрузки.
    if (viewer && booted && !stopped) return viewerTick();
    if (stopped || desk || !booted || inflight) return;
    const meta = readMeta();
    if (!mine(meta)) return;
    const v = await snapshotRepository.liveVersion();
    if (stopped || !v.ok || v.data === null || v.data === meta.version) return;
    if (meta.dirty) {
      schedule(0);
      return;
    }
    if (Date.now() - liveLoadedAt < LIVE_LOAD_MS) return;
    liveLoadedAt = Date.now();
    const res = await snapshotRepository.load();
    if (stopped || !res.ok || !res.data || res.data.desk) return;
    const snap = res.data;
    // Пока качали, человек начал править — его правка важнее, её запишет flush.
    const now = readMeta();
    if (!now || now.dirty || now.version !== meta.version || inflight) return;
    if (snap.version === meta.version) return;
    if (snap.format !== PERSIST_VERSION) return void boot();
    const keep = persistMerge();
    if (!keep) return;
    const current = persistedState(useEditor.getState());
    const persisted = {
      ...snap.data,
      integrations: withLocalSecrets(snap.data.integrations, current.integrations),
      ...devicePart(current),
    };
    useEditor.setState(keep(persisted, useEditor.getState()), true);
    markReadOnly(snap.viewer === true, snap.writable);
    base = { version: snap.version, split: splitCabinet(snap.data), data: snap.data };
    lastSent = JSON.stringify(companyPart(persistedState(useEditor.getState())));
    writeMeta({ orgId, email, version: snap.version, dirty: false });
  };
  const liveTimer = setInterval(() => {
    if (document.visibilityState === "visible") void inLane(liveTick);
  }, LIVE_POLL_MS);

  // Правки — любые изменения стора; лишние (выделение, зум) отсекает
  // сравнение с последним отправленным в `flush`.
  const unsubscribe = useEditor.subscribe(() => {
    if (!booted || desk || leaving) return;
    const meta = readMeta();
    if (mine(meta) && !meta.dirty) writeMeta({ ...meta, dirty: true });
    schedule();
  });

  /** Почему прошлая загрузка отложила правки — один раз и только осевшей странице. */
  const tellNote = () => {
    try {
      const note = sessionStorage.getItem(NOTE_KEY);
      if (
        note === "conflict" ||
        note === "stock" ||
        note === "products" ||
        note === "history" ||
        note === "records" ||
        note === "warehouse" ||
        note === "prices"
      ) {
        sessionStorage.removeItem(NOTE_KEY);
        const toast = {
          conflict: "sync.conflict",
          stock: "sync.stockRejected",
          products: "sync.productsRejected",
          history: "sync.historyRejected",
          records: "sync.recordsRejected",
          warehouse: "sync.warehouseRejected",
          prices: "sync.pricesRejected",
        } as const;
        useEditor.getState().notify(note === "conflict" ? "warning" : "error", toast[note]);
      }
    } catch {
      // нет sessionStorage — нет и пометки
    }
  };
  // Тариф назначает Уклад (`cabinet/plan.js`): функции кабинета — по тарифу с
  // сервера, а не по выбранному когда-то в браузере. Владелец получает его
  // сразу и пишет в копию, остальные — с копией. Нет права — ничего не меняем.
  void boot().then(async () => {
    // Склад сдвинул версию, пока страница открывалась, — она перезагрузится ещё
    // раз и унесла бы сообщение с собой: человек не узнал бы об отказе.
    if (leaving) return;
    tellNote();
    if (stopped) return;
    // Тариф и функции — от сервера (админка Уклада), для любого сотрудника
    // кабинета. Столу и продавцу этот маршрут закрыт (403 на каждой загрузке,
    // прогон FBS 04.12): функции у них приходят готовыми в снимке.
    if ((desk && !viewer) || selectRole(useEditor.getState()) === "seller") return;
    const plan = await planRepository.features();
    if (stopped || !plan.ok || !plan.data) return;
    useEditor
      .getState()
      .setPlanFeatures(plan.data.tariff, plan.data.features, plan.data.warehouseLimit);
  });

  // Вкладка снова на экране — сначала свежее с сервера: правка с другого
  // устройства придёт до того, как здесь начнут править устаревшее. С
  // незаписанным здесь не тянем: его сначала нужно отправить.
  // Вернулись на вкладку: стол сверяется заново, руководитель забирает свежее
  // без перезагрузки страницы (`liveTick`).
  const onVisible = () => {
    if (document.visibilityState !== "visible" || hasUnsyncedChanges()) return;
    liveLoadedAt = 0;
    void inLane(desk ? boot : liveTick);
  };
  document.addEventListener("visibilitychange", onVisible);

  // Уходят со страницы (закрыли вкладку, свернули браузер на телефоне), а
  // запись ещё ждёт своей очереди — отправляем сейчас, запросом, который
  // переживает закрытие вкладки. Идёт запись — следом за ней.
  const onLeave = () => {
    if (stopped || desk || !queued) return;
    clearTimeout(timer);
    const leave = () => void flush({ keepalive: true });
    if (inflight) void inflight.then(leave);
    else leave();
  };
  const onHidden = () => {
    if (document.visibilityState === "hidden") onLeave();
  };
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onLeave);

  activeFlush = flush;
  activeResync = async () => {
    if (!desk) return;
    needsResync = true;
    await inLane(deskTick);
  };
  activeRestart = () =>
    inLane(async () => {
      clearTimeout(timer);
      queued = false;
      booted = false;
      desk = false;
      viewer = false;
      await boot();
    });
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(deskTimer);
    clearInterval(liveTimer);
    activeResync = null;
    activeRestart = null;
    document.removeEventListener("visibilitychange", onVisible);
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", onLeave);
    unsubscribe();
    setApiOrg(null);
    if (activeFlush === flush) activeFlush = null;
  };
}

/** Дописать незаписанное сейчас (перед выходом). `true` — на сервере всё. */
export async function flushServerSync(): Promise<boolean> {
  if (!activeFlush) return !hasUnsyncedChanges();
  return activeFlush();
}
