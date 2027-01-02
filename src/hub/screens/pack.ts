import type { EditorState } from "@/lib/store/state";
import { TARGET_PREFIX, toteContents } from "@/lib/packing";
import { deskCommandCode } from "@/lib/deskCommands";
import { onShift, type Act, type ShotGroup } from "./types";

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
const ready = onShift("pack", PACKER);
const toteOpen: Act[] = [...ready, { scan: lastTote }];
const running: Act[] = [...toteOpen, { scan: `${TARGET_PREFIX}000001` }];
const itemTaken: Act[] = [...running, { scan: itemInTote }];

export const PACK: ShotGroup = {
  id: "pack",
  title: "Упаковка",
  sub: "Тара с товаром → короб отгрузки → штука → этикетка",
  desktop: true,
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
      acts: ready,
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
      note: "Что осталось в таре — крупно, с фото: берут любую штуку.",
      acts: running,
      see: "ws.idle.item",
    },
    {
      id: "label",
      title: "Товар принят, нужна этикетка",
      note: "Крупнее всего товар в руках; печать и брак — кодом с монитора.",
      acts: itemTaken,
      see: "ws.idle.label",
    },
    {
      id: "defect",
      title: "Брак: переспросить",
      note: "Ответ тоже кодом с монитора, без мыши.",
      acts: [...itemTaken, { scan: deskCommandCode("defect") }],
      see: "ws.reject.title",
    },
    {
      id: "labelled",
      title: "Этикетка принята",
      note: "Штука упакована, стол ждёт следующую; последнюю можно отменить.",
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
};
