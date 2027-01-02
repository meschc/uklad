import type { EditorState } from "@/lib/store/state";
import { currentSortPoint, sortPointCode, unsorted } from "@/lib/sorting";
import { onShift, type Act, type ShotGroup } from "./types";

const parcel = (s: EditorState) => unsorted(s.outboundBoxes ?? [], s.requests)[0];
const code = (s: EditorState) => parcel(s)?.box.code;
const point = (s: EditorState) => {
  const p = parcel(s);
  return p && currentSortPoint(s.outboundBoxes ?? [], p.destination);
};
/** Посылка, которую уже положили на место. */
const placedCode = (s: EditorState) =>
  (s.outboundBoxes ?? []).find((b) => b.sortCode && !b.shipmentId && !b.place)?.code;

const ready = onShift("sorting", "Оператор отгрузки");
const inHand: Act[] = [...ready, { scan: code }];
const placed: Act[] = [...inHand, { scan: point }];

export const SORT: ShotGroup = {
  id: "sort",
  title: "Сортировка",
  sub: "Посылка → её направление → место",
  ops: ["sort_place", "sort_undo", "sort_close"],
  shots: [
    {
      id: "parcel",
      title: "Скан посылки",
      note: "Ниже список: что ещё не разложено и куда едет.",
      acts: ready,
      see: "ws.sort.idleParcel",
    },
    {
      id: "point",
      title: "Скан места",
      note: "Посылка в руках: крупно направление и его место.",
      acts: inHand,
      see: "ws.sort.drop",
    },
    {
      id: "wrong-point",
      title: "Не то место",
      note: "Место другого направления: посылка остаётся в руках.",
      acts: [...inHand, { scan: sortPointCode("Другой город", 1) }],
      see: "ws.sort.wrongPointBlank",
    },
    {
      id: "point-first",
      title: "Сначала место, потом посылка",
      note: "Перепутан порядок: стол просит начать с посылки.",
      acts: [...ready, { scan: point }],
      see: "ws.sort.pointFirst",
    },
    {
      id: "placed",
      title: "Посылка на месте",
      note: "Свою последнюю посылку можно вынуть, пока место открыто.",
      acts: placed,
      see: "ws.sort.close",
    },
    {
      id: "locked",
      title: "Посылка отсканирована дважды",
      note: "Стол остановлен, продолжить можно только бейджем старшего.",
      acts: [...placed, { scan: placedCode }],
      see: "ws.sort.locked",
    },
    {
      id: "close",
      title: "Закрыть отгрузку",
      note: "Сколько вышло паллет и коробок: на каждую печатается ярлык.",
      acts: [...placed, { tap: "ws.sort.close" }],
      see: "ws.sort.closeBody",
    },
  ],
};
