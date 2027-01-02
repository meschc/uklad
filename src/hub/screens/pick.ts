import type { EditorState } from "@/lib/store/state";
import { toteContents } from "@/lib/packing";
import { pickableBoxes } from "@/lib/inventory";
import { onShift, type Act, type ShotGroup } from "./types";

/** Заявка, которую стол даёт первой: начатая, с самым ранним сроком отгрузки. */
const first = (s: EditorState) =>
  s.requests
    .filter((r) => r.status === "in_progress")
    .sort((a, b) => (a.truckDate ?? Infinity) - (b.truckDate ?? Infinity))[0];
/** Короба на полках: с товаром первой заявки или без него. */
const shelf = (has: boolean) => (s: EditorState) =>
  pickableBoxes(s.boxes, s.disputes ?? []).find(
    (b) => b.address && toteContents(b).has(first(s)?.productId ?? "") === has,
  )?.barcode;
const item = (own: boolean) => (s: EditorState) =>
  s.products.find((p) => p.barcode && (p.id === first(s)?.productId) === own)?.barcode;

const ready = onShift("picking", "Комплектовщик");
const started: Act[] = [...ready, { tap: "pick.next.start" }];
const atPlace: Act[] = [...started, { scan: shelf(true) }];
const counted: Act[] = [...atPlace, { scan: item(true) }];
// В посеве две заявки начаты и уже со своей тарой: третья, новая, просит тару.
const fresh: Act[] = [
  ...ready,
  { tap: "pick.next.skip" },
  { tap: "pick.next.skip" },
  { tap: "pick.next.start" },
];

export const PICK: ShotGroup = {
  id: "pick",
  title: "Сборка",
  sub: "Задание → тара → ячейка → каждая штука",
  ops: ["pick_unit", "pick_done", "pick_undo", "pick_missing"],
  shots: [
    {
      id: "next",
      title: "Следующее задание",
      note: "Сборщик заявку не выбирает: стол даёт самую срочную.",
      acts: ready,
      see: "pick.next.start",
    },
    {
      id: "tote",
      title: "Скан тары",
      note: "Новое задание: сначала пустая тара, в неё и собираем.",
      acts: fresh,
      see: "pick.tote.label",
    },
    {
      id: "tote-busy",
      title: "Тара не подходит",
      note: "Отсканирован короб с полки: стол просит пустую тару.",
      acts: [...fresh, { scan: shelf(true) }],
      see: "pick.tote.placed",
    },
    {
      id: "place",
      title: "Скан ячейки",
      note: "Куда идти и сколько там лежит. Можно сканировать сам короб.",
      acts: started,
      see: "pick.where",
    },
    {
      id: "place-wrong",
      title: "Не та ячейка",
      note: "Нужного товара здесь нет, стол называет верный адрес.",
      acts: [...started, { scan: shelf(false) }],
      see: "pick.place.wrongWithHint",
    },
    {
      id: "item",
      title: "Скан товара",
      note: "Место подтверждено, каждую штуку сканируют отдельно.",
      acts: atPlace,
      see: "pick.item.label",
    },
    {
      id: "counted",
      title: "Штука посчитана",
      note: "Счётчик вырос; последний скан можно отменить.",
      acts: counted,
      see: "pick.undo.start",
    },
    {
      id: "wrong",
      title: "Не тот товар",
      note: "Другой артикул: штука не засчитана, видно, какой ждём.",
      acts: [...atPlace, { scan: item(false) }],
      see: "pick.item.wrong",
    },
    {
      id: "undo",
      title: "Отмена скана",
      note: "Говорит, в какой короб вернуть штуку.",
      acts: [...counted, { tap: "pick.undo.start" }],
      see: "pick.undo.confirm",
    },
    {
      id: "missing",
      title: "Товара нет на месте",
      note: "Короб уходит старшему на пересчёт, сборщик идёт дальше.",
      acts: [...atPlace, { tap: "pick.missing.start" }],
      see: "pick.missing.done",
    },
    {
      id: "partial",
      title: "Закрыть частично",
      note: "Товара не хватило: стол переспрашивает перед закрытием.",
      acts: [...atPlace, { tap: "pick.partial.start" }],
      see: "pick.partial.yes",
    },
  ],
};
