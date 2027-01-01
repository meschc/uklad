import type { EditorState } from "@/lib/store/state";
import type { MsgKey } from "@/lib/i18n";
import type { ToteKind, WorkstationKind } from "@/lib/types";
import { holdsOrders } from "@/lib/crossDock";
import { guideUnit } from "@/lib/receivingGuide";
import { TARGET_PREFIX, toteContents } from "@/lib/packing";

/**
 * Экраны стола в хабе (Кирилл 1.01.2027): не скриншоты, а настоящий
 * `WorkstationScreen` на демо-посеве. Кадр — это посев плюс действия
 * сотрудника: скан (идёт тем же путём, что сканер ТСД, — нажатиями клавиш в
 * документ, `useScannerInput`), нажатие кнопки по её тексту или привязка
 * стола. Поменяли экран в коде — кадр в хабе поменялся сам.
 *
 * Кадр, который больше не доходит до своего состояния (нет кнопки, нечего
 * сканировать, на экране нет ожидаемого текста), ловит `screens.test.tsx` и
 * называет кадр и действие. Поменяли шаги экрана — поправьте кадры здесь же.
 */
export type Act =
  /** Скан кода: строкой или из состояния стора (первая тара, товар в таре…). */
  | { scan: string | ((s: EditorState) => string | undefined) }
  /** Нажать кнопку по её тексту из словаря или карточку по её названию из стора. */
  | { tap: MsgKey | ((s: EditorState) => string | undefined) }
  /** Привязать этот браузер к столу — то же, что форма «Привязать устройство». */
  | { bind: WorkstationKind }
  /** Войти бейджем первого сотрудника посева с этой должностью. */
  | { badge: string };

export type Shot = {
  id: string;
  title: string;
  /** Что здесь важно заметить — одной строкой. */
  note: string;
  acts: Act[];
  /** Текст из словаря, который обязан быть на экране после действий. */
  see: MsgKey;
};

export type ShotGroup = {
  id: string;
  title: string;
  sub: string;
  /** Операции стола этого экрана: шаг «Процессов» с ними получает кнопку «Экраны». */
  ops: string[];
  shots: Shot[];
};

const PACKER = "Кладовщик";
/** Последняя тара с товаром: стол показывает её первой в списке «Тара у стола». */
const lastTote = (s: EditorState) =>
  s.boxes.filter((b) => toteContents(b).size > 0).at(-1)?.barcode;
const sourceBox = (s: EditorState) => s.boxes.find((b) => b.id === s.packSession?.sourceBoxId);
/** Штрихкод товара, который лежит в таре на столе. */
const itemInTote = (s: EditorState) => {
  const box = sourceBox(s);
  const id = box && [...toteContents(box).keys()][0];
  return s.products.find((p) => p.id === id)?.barcode;
};
/** Товар, которого в таре нет: упаковщик взял не то. */
const itemNotInTote = (s: EditorState) => {
  const box = sourceBox(s);
  const inside = box ? toteContents(box) : new Map<string, number>();
  return s.products.find((p) => p.barcode && !inside.has(p.id))?.barcode;
};
const pendingLabel = (s: EditorState) =>
  s.packSession?.units.find((u) => !u.confirmedAt)?.labelCode;

const login: Act[] = [{ bind: "pack" }];
const onShift: Act[] = [...login, { badge: PACKER }, { tap: "ws.mark.shift_start" }];
const toteOpen: Act[] = [...onShift, { scan: lastTote }];
const running: Act[] = [...toteOpen, { scan: `${TARGET_PREFIX}000001` }];
const itemTaken: Act[] = [...running, { scan: itemInTote }];

// --- Приёмка: поставка дня, на часть товара уже есть заказы Ozon (посев) -----

const due = (s: EditorState) => s.expectedShipments.find((x) => x.status === "pending");
/** Товар поставки, который сейчас поедет в тару такого типа. */
const dueItem = (kind: ToteKind) => (s: EditorState) => {
  const shipment = due(s) ?? s.expectedShipments.find((x) => x.id === s.receiving.shipmentId);
  if (!shipment) return undefined;
  const data = { shipment, requests: s.requests, boxes: s.boxes, totes: [] };
  return shipment.lines
    .map((l) => s.products.find((p) => p.id === l.productId))
    .find((p) => p && !p.marked && guideUnit(p, data).kind === kind)?.barcode;
};
const freeTotes = (s: EditorState) =>
  s.boxes.filter(
    (b) => !b.address && !b.sealed && b.lines.length === 0 && !holdsOrders(s.requests, b.id),
  );
const freeTote = (s: EditorState) => freeTotes(s)[0]?.barcode;
const smallTote = (s: EditorState) =>
  s.boxes.find((b) => b.id === s.receiving.totes?.find((x) => x.kind === "small")?.boxId)?.barcode;

const receiving: Act[] = [
  { bind: "receiving" },
  { badge: PACKER },
  { tap: "ws.mark.shift_start" },
  { tap: (s) => due(s)?.title },
];
const firstSmall: Act[] = [...receiving, { scan: dueItem("small") }];
const smallIn: Act[] = [...firstSmall, { scan: freeTote }];

export const GROUPS: ShotGroup[] = [
  {
    id: "receiving",
    title: "Приёмка",
    sub: "Приёмщик, ТСД",
    ops: ["recv_unit"],
    shots: [
      {
        id: "start",
        title: "Ждёт товар",
        note: "Поставка выбрана. Тары заранее не сканируют.",
        acts: receiving,
        see: "recv.scan.label",
      },
      {
        id: "first",
        title: "Первый мелкий товар",
        note: "Есть заказ: на упаковку. Тары под мелкий товар ещё нет, нужна пустая.",
        acts: firstSmall,
        see: "recv.guide.takeEmpty",
      },
      {
        id: "accepted",
        title: "Тара верная",
        note: "Штука принята, экран снова ждёт товар.",
        acts: smallIn,
        see: "recv.guide.in.small",
      },
      {
        id: "next",
        title: "Следующий мелкий товар",
        note: "Тара уже назначена: экран называет её номер.",
        acts: [...smallIn, { scan: dueItem("small") }],
        see: "recv.guide.putAndScan",
      },
      {
        id: "large",
        title: "Крупный товар",
        note: "Не влезает в ящик 60 × 40 × 40 см или тяжелее 15 кг.",
        acts: [...receiving, { scan: dueItem("large") }],
        see: "recv.guide.kind.large",
      },
      {
        id: "multi",
        title: "Мультизаказ",
        note: "В заказе больше одной штуки: у таких заказов своя тара.",
        acts: [...receiving, { scan: dueItem("multi") }],
        see: "recv.guide.kind.multi",
      },
      {
        id: "store",
        title: "Заказов нет",
        note: "Товар никто не ждёт: на хранение.",
        acts: [...receiving, { scan: dueItem("store") }],
        see: "recv.guide.kind.store",
      },
      {
        id: "wrong",
        title: "Не та тара",
        note: "Красное поле держится до верной тары, штука не принята.",
        acts: [...smallIn, { scan: dueItem("store") }, { scan: smallTote }],
        see: "recv.guide.wrongKind",
      },
      {
        id: "close",
        title: "Закрыть тару",
        note: "Тары на упаковку отдают упаковщику, хранение ставят в ячейку.",
        acts: [...smallIn, { tap: "recv.guide.close" }],
        see: "recv.guide.closeWhich",
      },
    ],
  },
  {
    id: "pack",
    title: "Упаковка",
    sub: "Тара с товаром → короб отгрузки → штука → этикетка",
    ops: ["pack_event", "pack_done", "pack_merge"],
    shots: [
      {
        id: "login",
        title: "Вход по бейджу",
        note: "Стол привязан к упаковке; сотрудник сканирует свой QR.",
        acts: login,
        see: "ws.login.title",
      },
      {
        id: "shift",
        title: "Смена не начата",
        note: "Бейдж принят, но задания откроются только на смене.",
        acts: [...login, { badge: PACKER }],
        see: "ws.gate.off",
      },
      {
        id: "tote",
        title: "Скан тары с товаром",
        note: "Первый шаг: откуда берём товар.",
        acts: onShift,
        see: "ws.tote.step1",
      },
      {
        id: "target",
        title: "Скан короба отгрузки",
        note: "Тара принята; куда кладём упакованное (поставка FBO).",
        acts: toteOpen,
        see: "ws.tote.step2",
      },
      {
        id: "item",
        title: "Сканируйте товар",
        note: "Цикл начался: что в таре и сколько осталось.",
        acts: running,
        see: "ws.idle.item",
      },
      {
        id: "label",
        title: "Товар принят, нужна этикетка",
        note: "Штука совпала с тарой; этикетку наклеить и отсканировать.",
        acts: itemTaken,
        see: "ws.idle.label",
      },
      {
        id: "labelled",
        title: "Этикетка принята",
        note: "Штука упакована, стол ждёт следующую. Зелёная вспышка — 0,7 с.",
        acts: [...itemTaken, { scan: pendingLabel }],
        see: "ws.idle.item",
      },
      {
        id: "wrong",
        title: "Не тот товар",
        note: "Товара нет в этой таре: красное поле держится до следующего скана.",
        acts: [...running, { scan: itemNotInTote }],
        see: "ws.run.not_in_tote",
      },
    ],
  },
];

export function findShot(group: string, shot: string) {
  const g = GROUPS.find((x) => x.id === group);
  const s = g?.shots.find((x) => x.id === shot);
  return g && s ? { group: g, shot: s } : null;
}

/** Группы экранов, которые показывают этот шаг процесса (по операциям стола). */
export const groupsForOps = (ops: string[] | undefined) =>
  GROUPS.filter((g) => ops?.some((o) => g.ops.includes(o)));
