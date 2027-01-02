import { seedDockOrders } from "./seedDock";
import { nowMs, uid } from "../utils";
import { generateBoxBarcode, generatePalletBarcode } from "../barcode";
import { addressKey } from "../address";
import { allCells } from "../placement";
import { overageDisputeId } from "../disputes";
import { isDecider, resolveDoc } from "../docFlow";
import { targetCode } from "../packing";
import type {
  Box,
  CellAddress,
  Dispute,
  ExpectedShipment,
  ExpectedShipmentLine,
  DocRecord,
  FulfillmentRequest,
  OutboundBox,
  Pallet,
  Product,
  ReceivingEvent,
  Shipment,
  ShipmentSource,
  StaffMember,
  Warehouse,
} from "../types";

/**
 * История работы демо-склада (п.8): поставки, приёмки, тара, заявки и рейсы за
 * последние два с половиной месяца.
 *
 * Зачем: пустые экраны «Аналитика», «Задания» и «Документы» невозможно ни
 * оценить, ни показать — метрика без истории всегда рисует ноль, а накладную
 * не по чему сформировать. Склад в демо должен выглядеть работающим не первый
 * год, а не установленным сегодня утром.
 *
 * Числа детерминированные: свой генератор с фиксированным зерном вместо
 * `Math.random`. Иначе каждый новый запуск давал бы другую занятость и другие
 * графики, и любое «стало хуже» было бы не с чем сравнить.
 */

export const DAY = 86_400_000;

/** Простейший детерминированный ГПСЧ (mulberry32) — одинаков от запуска к запуску. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SUPPLIERS: { title: string; source: ShipmentSource }[] = [
  { title: "Ромашка Трейд", source: "1c" },
  { title: "ТехноЛайн", source: "moysklad" },
  { title: "Северный склад", source: "1c" },
  { title: "Дом и Сад", source: "manual" },
  { title: "Мамедова Л. Р.", source: "manual" },
  { title: "Ковалёв А. С.", source: "moysklad" },
];

/** Товары поставщика: в партии одного продавца чужого товара не бывает. */
export function goodsOf(title: string, warehouse: Warehouse, products: Product[]): Product[] {
  const owner = (warehouse.partners ?? []).find((p) => p.name.includes(title));
  const own = products.filter((p) => owner && p.partnerId === owner.id);
  return own.length ? own : products;
}

/** Куда уезжают собранные заявки — реальные точки выдачи и магазины. */
export const DESTINATIONS = [
  "ПВЗ Ozon, Москва, Дмитровское ш. 100",
  "Склад Ozon Хоругвино",
  "Магазин «Ромашка», Тверская 18",
  "ПВЗ Ozon, Химки, Ленинградская 1",
  "Самовывоз, ворота №3",
  "СДЭК, Москва, Шоссе Энтузиастов 56",
];

export const VEHICLES = [
  "А432ТК 777 · Соколов",
  "Е117МН 190 · Гаджиев",
  "К909ВР 777 · Титов",
  "Газель О551СН 750",
];

export interface SeededHistory {
  expectedShipments: ExpectedShipment[];
  /** Лишнее с приёмки, которое ждёт решения старшего, — оно же в акте продавца. */
  disputes: Dispute[];
  receivingEvents: ReceivingEvent[];
  boxes: Box[];
  pallets: Pallet[];
  boxSeq: number;
  palletSeq: number;
  requests: FulfillmentRequest[];
  shipments: Shipment[];
  /** Короба отгрузки: два уехавших и один открытый — сортировка и погрузка не пусты. */
  outboundBoxes: OutboundBox[];
  /** Тронутые и подтверждённые документы: лист приёмки и накладные. */
  docRecords: DocRecord[];
}

/**
 * Собрать историю. Адреса для тары берутся из СВОБОДНЫХ ячеек: занятость —
 * общая для размещений и коробок, и посадить короб в занятую ячейку означало
 * бы соврать тепловой карте на старте.
 */
export function seedHistory(
  warehouse: Warehouse,
  products: Product[],
  placements: Record<string, CellAddress>,
  now = nowMs(),
): SeededHistory {
  if (!products.length) return empty();

  const rand = rng(20260820);
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

  const staff = warehouse.staff ?? [];
  const receivers = staff.filter((s) => /приём|кладов/i.test(s.role));
  const pickers = staff.filter((s) => /комплект|кладов/i.test(s.role));
  const staffId = (pool: StaffMember[]) => (pool.length ? pick(pool).id : undefined);

  // Свободные ячейки под тару: всё, что не занято прямым размещением товара.
  const taken = new Set(Object.values(placements).map(addressKey));
  const freeCells = allCells(warehouse)
    .filter((c) => c.pickable && !taken.has(addressKey(c.addr)))
    .map((c) => c.addr);
  let freeIdx = 0;
  const takeCell = (): CellAddress | undefined => freeCells[freeIdx++];

  const expectedShipments: ExpectedShipment[] = [];
  const receivingEvents: ReceivingEvent[] = [];
  const boxes: Box[] = [];
  const pallets: Pallet[] = [];
  let boxSeq = 0;
  let palletSeq = 0;

  // --- Поставки и приёмка ---------------------------------------------------
  // Тринадцать партий за 70 дней, и большая часть — в последние две недели:
  // именно за 14 дней считается график приёмки, и одна-две палки на нём
  // выглядели бы как склад, куда завозят раз в месяц.
  const PLAN: { daysAgo: number; status: ExpectedShipment["status"] }[] = [
    { daysAgo: 68, status: "closed" },
    { daysAgo: 55, status: "closed" },
    { daysAgo: 41, status: "closed" },
    { daysAgo: 33, status: "closed" },
    { daysAgo: 26, status: "closed" },
    { daysAgo: 19, status: "closed" },
    { daysAgo: 13, status: "closed" },
    { daysAgo: 11, status: "closed" },
    { daysAgo: 8, status: "closed" },
    { daysAgo: 6, status: "closed" },
    { daysAgo: 4, status: "closed" },
    { daysAgo: 2, status: "receiving" },
    { daysAgo: 0, status: "pending" },
  ];

  for (const plan of PLAN) {
    const supplier = pick(SUPPLIERS);
    const goods = goodsOf(supplier.title, warehouse, products);
    const createdAt = now - plan.daysAgo * DAY - between(2, 9) * 3_600_000;
    const lineCount = between(4, 8);
    const lines: ExpectedShipmentLine[] = [];
    const shipmentId = uid("exp");

    for (let i = 0; i < lineCount; i++) {
      const product = pick(goods);
      if (lines.some((l) => l.productId === product.id)) continue;
      const expectedQty = between(6, 40);
      lines.push({
        id: uid("expl"),
        productId: product.id,
        expectedQty,
        receivedQty: 0,
      });
    }

    // Что из партии реально приняли. Закрытая — принята почти целиком (иногда
    // с недостачей), «в работе» — наполовину, «не начата» — вовсе нет.
    const share = plan.status === "closed" ? 1 : plan.status === "receiving" ? 0.5 : 0;

    let box: Box | null = null;
    let inBox = 0;
    const closeBox = () => {
      if (!box) return;
      box.address = takeCell();
      boxes.push(box);
      box = null;
      inBox = 0;
    };

    for (const line of lines) {
      if (share === 0) break;
      // Недостача — редкая, но настоящая: примерно одна строка из двадцати.
      // Больше — и склад в демо выглядел бы как склад с проблемным поставщиком,
      // а доля расхождений на дашборде читается именно как оценка качества.
      const shortage = share === 1 && rand() < 0.05;
      const got = shortage
        ? Math.max(1, line.expectedQty - between(1, 3))
        : Math.round(line.expectedQty * share);
      if (got <= 0) continue;
      line.receivedQty = got;

      const ts = createdAt + between(1, 6) * 3_600_000;
      if (!box) {
        boxSeq += 1;
        box = {
          id: uid("box"),
          barcode: generateBoxBarcode(boxSeq),
          createdAt: ts,
          // Ярлык печатают при выпуске номера; изредка — повторно (порвался).
          printedAt: ts,
          printCount: rand() < 0.1 ? 2 : 1,
          lines: [],
        };
      }
      box.lines = [...box.lines, { productId: line.productId, qty: got }];
      inBox += 1;

      receivingEvents.push({
        id: uid("rcv"),
        productId: line.productId,
        qty: got,
        boxId: box.id,
        staffId: staffId(receivers),
        timestamp: ts,
        expectedShipmentLineId: line.id,
        discrepancy: shortage ? "shortage" : undefined,
      });

      // Три позиции в короб — дальше берут новый: так же, как руками.
      if (inBox >= 3) closeBox();
    }
    closeBox();

    expectedShipments.push({
      id: shipmentId,
      source: supplier.source,
      title: `Поставка ${fmtDate(createdAt)} · ${supplier.title}`,
      lines,
      createdAt,
      status: plan.status,
      closedAt: plan.status === "closed" ? createdAt + 8 * 3_600_000 : undefined,
    });
  }

  const disputes = seedOverage(warehouse, products, expectedShipments, receivingEvents, boxes, now);

  // --- Паллеты --------------------------------------------------------------
  // Часть коробов стоит на паллетах: так возят крупные партии, и экран «Что
  // это?» должен уметь показать паллету с содержимым, а не только короб.
  for (let i = 0; i < 4; i++) {
    const chunk = boxes.slice(i * 3, i * 3 + 3).filter((b) => b.address);
    if (chunk.length < 2) break;
    palletSeq += 1;
    const pallet: Pallet = {
      id: uid("plt"),
      barcode: generatePalletBarcode(palletSeq),
      createdAt: chunk[0].createdAt,
      boxIds: chunk.map((b) => b.id),
      address: chunk[0].address,
      printedAt: chunk[0].createdAt,
      printCount: 1,
    };
    for (const b of chunk) b.palletId = pallet.id;
    pallets.push(pallet);
  }

  // --- Заявки и рейсы -------------------------------------------------------
  const requests: FulfillmentRequest[] = [];
  const shipments: Shipment[] = [];

  // Заявки выписываем на то, что на складе реально есть и в заметном
  // количестве. Случайный товар из каталога лежит в одном экземпляре, и весь
  // экран заданий покраснел бы от «нужно 14, на складе 1» — склад выглядел бы
  // не работающим, а безнадёжно пустым.
  const inStock = new Map<string, number>();
  for (const b of boxes) {
    if (!b.address) continue;
    for (const l of b.lines) {
      inStock.set(l.productId, (inStock.get(l.productId) ?? 0) + l.qty);
    }
  }
  const stockPool = [...inStock.entries()]
    .filter(([, qty]) => qty >= 4)
    .map(([productId, qty]) => ({ productId, qty }));

  /** Товар для заявки и посильное количество: из остатков, если они есть. */
  const orderLine = (): { productId: string; qty: number } => {
    if (!stockPool.length) {
      return { productId: pick(products).id, qty: between(2, 12) };
    }
    const s = pick(stockPool);
    return { productId: s.productId, qty: between(2, Math.min(20, s.qty)) };
  };

  // Шесть состоявшихся рейсов за два месяца: по ним считаются среднее время
  // сборки и график отгрузок, и по ним же печатается накладная.
  for (let r = 0; r < 6; r++) {
    const shippedAt = now - (62 - r * 10) * DAY + between(9, 17) * 3_600_000;
    const destination = DESTINATIONS[r % DESTINATIONS.length];
    const vehicle = pick(VEHICLES);
    const ids: string[] = [];

    for (let i = 0; i < between(2, 5); i++) {
      const { productId, qty } = orderLine();
      const createdAt = shippedAt - between(2, 5) * DAY;
      const startedAt = shippedAt - between(3, 9) * 3_600_000;
      // Изредка собрали меньше заказанного — и это видно в накладной.
      const partial = rand() < 0.15;
      const req: FulfillmentRequest = {
        id: uid("req"),
        productId,
        qty,
        note: destination,
        truckDate: shippedAt,
        vehicle,
        status: "shipped",
        createdAt,
        updatedAt: shippedAt,
        startedAt,
        pickedQty: partial ? Math.max(1, qty - between(1, 3)) : qty,
        partial: partial || undefined,
        shippedAt,
      };
      requests.push(req);
      ids.push(req.id);
    }

    shipments.push({
      id: uid("shp"),
      destination,
      requestIds: ids,
      vehicle,
      staffId: staffId(pickers),
      shippedAt,
    });
  }

  // Текущая работа: собрано и ждёт погрузки, в работе, только что принято.
  const OPEN: {
    status: FulfillmentRequest["status"];
    daysAhead: number;
    count: number;
  }[] = [
    { status: "done", daysAhead: 0, count: 3 },
    { status: "in_progress", daysAhead: 1, count: 2 },
    { status: "new", daysAhead: 1, count: 4 },
    { status: "new", daysAhead: 3, count: 3 },
    { status: "new", daysAhead: 6, count: 2 },
  ];

  for (const group of OPEN) {
    const destination = pick(DESTINATIONS);
    const truckDate = dayStart(now) + group.daysAhead * DAY + 10 * 3_600_000;
    for (let i = 0; i < group.count; i++) {
      const { productId, qty } = orderLine();
      const createdAt = now - between(1, 6) * DAY;
      const started = group.status !== "new";
      requests.push({
        id: uid("req"),
        productId,
        qty,
        note: destination,
        truckDate,
        vehicle: rand() < 0.5 ? pick(VEHICLES) : undefined,
        // Машину через три дня завёл продавец из своего кабинета: склад видит отметку.
        ...(group.status === "new" && group.daysAhead === 3 ? { by: "seller" as const } : {}),
        status: group.status,
        createdAt,
        updatedAt: now - between(1, 20) * 3_600_000,
        startedAt: started ? now - between(2, 26) * 3_600_000 : undefined,
        pickedQty:
          group.status === "done"
            ? qty
            : group.status === "in_progress"
              ? between(1, Math.max(1, qty - 1))
              : undefined,
      });
    }
  }

  // Заявки «в работе» собраны частично — собранное лежит в их таре сборки,
  // снятое с полки. Без тары демо-сборщик не мог бы продолжить такую заявку:
  // начатая собирается только в свою тару (`pickToteProblem`, `recordPick`).
  // Случайных чисел не берём: остальная история не сдвигается.
  for (const r of requests) {
    if (r.status !== "in_progress" || !r.pickedQty) continue;
    let left = r.pickedQty;
    for (const b of boxes) {
      if (!left || !b.address) continue;
      b.lines = b.lines.map((l) => {
        if (l.productId !== r.productId || !left) return l;
        const take = Math.min(l.qty, left);
        left -= take;
        return { ...l, qty: l.qty - take };
      });
      b.lines = b.lines.filter((l) => l.qty > 0);
    }
    const got = r.pickedQty - left;
    if (!got) {
      r.pickedQty = undefined;
      continue;
    }
    boxSeq += 1;
    const at = r.startedAt ?? r.updatedAt;
    const tote: Box = {
      id: uid("box"),
      barcode: generateBoxBarcode(boxSeq),
      createdAt: at,
      printedAt: at,
      printCount: 1,
      lines: [{ productId: r.productId, qty: got }],
    };
    boxes.push(tote);
    r.pickedQty = got;
    r.toteId = tote.id;
  }

  requests.push(...seedDockOrders(expectedShipments, products, now));

  const outboundBoxes = seedOutbound(requests, shipments, boxes, staffId(pickers));
  const docRecords = seedDocRecords(
    { warehouse, products, requests, shipments, expectedShipments, receivingEvents, boxes },
    staff,
    now,
  );

  return {
    expectedShipments,
    disputes,
    receivingEvents,
    boxes,
    pallets,
    boxSeq,
    palletSeq,
    requests,
    shipments,
    outboundBoxes,
    docRecords,
  };
}

/**
 * Короба отгрузки: товар в коробе — тот же, что собран по заявкам, поэтому
 * заявки получают `toteId` и `packedAt` (книга `ledger.ts` считает собранное
 * один раз — по коробу). Два последних рейса уже уехали, собранное по
 * сегодняшнему назначению упаковано и ждёт погрузки. Генератор случайных
 * чисел не трогаем: остальная история не сдвигается.
 */
function seedOutbound(
  requests: FulfillmentRequest[],
  shipments: Shipment[],
  boxes: Box[],
  packer: string | undefined,
): OutboundBox[] {
  const tote = boxes[0]?.id;
  if (!tote) return [];
  const by = packer ? [packer] : [];
  const pack = (
    rs: FulfillmentRequest[],
    destination: string,
    at: number,
    shipment?: Shipment,
  ): OutboundBox | null => {
    const lines = new Map<string, number>();
    for (const r of rs) {
      if (!r.pickedQty) continue;
      lines.set(r.productId, (lines.get(r.productId) ?? 0) + r.pickedQty);
      r.toteId = tote;
      r.packedAt = at;
    }
    if (!lines.size) return null;
    return {
      id: uid("out"),
      code: targetCode(destination),
      lines: [...lines].map(([productId, qty]) => ({ productId, qty })),
      requestIds: rs.map((r) => r.id),
      packedBy: by,
      createdAt: at,
      updatedAt: at,
      shipmentId: shipment?.id,
      shippedAt: shipment?.shippedAt,
    };
  };
  const out: OutboundBox[] = [];
  for (const shp of shipments.slice(-2)) {
    const rs = requests.filter((r) => shp.requestIds.includes(r.id));
    const box = pack(rs, shp.destination, shp.shippedAt - 3 * 3_600_000, shp);
    if (box) out.push(box);
  }
  const ready = requests.filter((r) => r.status === "done" && r.pickedQty && !r.packedAt);
  const dest = ready[0]?.note;
  if (dest) {
    const box = pack(
      ready.filter((r) => r.note === dest),
      dest,
      Math.max(...ready.map((r) => r.updatedAt)),
    );
    if (box) out.push(box);
  }
  return out;
}

/**
 * Документы, которых уже коснулись: накладная последнего рейса подтверждена
 * старшим (бумага — снимок), у предпоследнего правили машину и пломбу, лист
 * приёмки закрытой поставки подтверждён. Остальное — черновики «на лету».
 */
function seedDocRecords(
  src: Parameters<typeof resolveDoc>[2],
  staff: StaffMember[],
  now: number,
): DocRecord[] {
  const senior = staff.find((m) => isDecider(m, null, false));
  const records: DocRecord[] = [];
  const confirm = (kind: DocRecord["kind"], sourceId: string, at: number) => {
    const snapshot = resolveDoc(kind, sourceId, src);
    if (!snapshot || !senior) return;
    records.push({
      id: uid("doc"),
      kind,
      sourceId,
      status: "confirmed",
      edits: {},
      updatedAt: at,
      confirmedAt: at,
      confirmedBy: senior.id,
      snapshot,
    });
  };
  const last = src.shipments.at(-1);
  const prev = src.shipments.at(-2);
  if (last) confirm("shipment", last.id, last.shippedAt + 3_600_000);
  if (prev && resolveDoc("shipment", prev.id, src)) {
    records.push({
      id: uid("doc"),
      kind: "shipment",
      sourceId: prev.id,
      status: "draft",
      edits: { seals: "№ 04817", comment: "Сверено при погрузке" },
      updatedAt: prev.shippedAt + 1_800_000,
    });
  }
  const closed = src.expectedShipments.filter((x) => x.status === "closed").at(-1);
  if (closed) confirm("receiving", closed.id, now - 2 * 86_400_000);
  return records;
}

/**
 * Излишек в последней закрытой поставке (Кирилл 17.11): две штуки сверх
 * строки товара продавца, которого показывает демо (первый партнёр склада).
 * Лежат в той же таре, в карантине до решения старшего: в «Подтверждениях»
 * склада это «Лишнее с приёмки», у продавца — отметка «Расхождение» и акт.
 * Без генератора случайных чисел: остальная история не сдвигается.
 */
function seedOverage(
  warehouse: Warehouse,
  products: Product[],
  shipments: ExpectedShipment[],
  events: ReceivingEvent[],
  boxes: Box[],
  now: number,
): Dispute[] {
  const seller = warehouse.partners?.[0]?.id;
  const owner = new Map(products.map((p) => [p.id, p.partnerId]));
  const closed = shipments.filter((s) => s.status === "closed").at(-1);
  const lines = closed?.lines.filter((l) => l.receivedQty >= l.expectedQty) ?? [];
  const line = lines.find((l) => seller && owner.get(l.productId) === seller) ?? lines[0];
  const first = line && events.find((e) => e.expectedShipmentLineId === line.id);
  const box = first && boxes.find((b) => b.id === first.boxId);
  if (!line || !first || !box) return [];
  const qty = 2;
  line.receivedQty += qty;
  box.lines = box.lines.map((l) =>
    l.productId === line.productId ? { ...l, qty: l.qty + qty } : l,
  );
  const event: ReceivingEvent = {
    ...first,
    id: `${first.id}-over`,
    qty,
    timestamp: first.timestamp + 60_000,
    discrepancy: "overage",
  };
  events.push(event);
  // Закрыли вчера: у посетителя демо есть время ответить продавцом на акт
  // (трое суток с закрытия), а не только посмотреть «срок вышел».
  if (closed) closed.closedAt = Math.max(event.timestamp, now - DAY);
  return [
    {
      id: overageDisputeId(event.id),
      kind: "receive_overage",
      boxId: box.id,
      toteCode: box.barcode,
      productId: line.productId,
      qty,
      lineId: line.id,
      raisedBy: event.staffId ?? "manager",
      raisedAt: event.timestamp,
    },
  ];
}

function empty(): SeededHistory {
  return {
    expectedShipments: [],
    disputes: [],
    receivingEvents: [],
    boxes: [],
    pallets: [],
    boxSeq: 0,
    palletSeq: 0,
    requests: [],
    shipments: [],
    outboundBoxes: [],
    docRecords: [],
  };
}

export function dayStart(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function fmtDate(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
}
