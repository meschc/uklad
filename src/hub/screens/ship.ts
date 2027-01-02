import type { EditorState } from "@/lib/store/state";
import { vehicleCode } from "@/lib/barcode";
import { expectedOutbound } from "@/lib/outbound";
import { onShift, type Act, type ShotGroup } from "./types";

/** Короб, который ждёт погрузки. */
const unit = (s: EditorState) => {
  const done = s.requests.filter((r) => r.status === "done").map((r) => r.id);
  return expectedOutbound(s.outboundBoxes ?? [], done)[0]?.code;
};
const stored = (s: EditorState) => s.boxes.find((b) => b.address)?.barcode;

const ready = onShift("shipping", "Оператор отгрузки");
const atTruck: Act[] = [...ready, { scan: vehicleCode("А123ВС77") }];
const loaded: Act[] = [...atTruck, { scan: unit }];

export const SHIP: ShotGroup = {
  id: "ship",
  title: "Погрузка",
  sub: "Машина → каждое место → завершить",
  ops: ["ship_run"],
  shots: [
    {
      id: "vehicle",
      title: "Скан машины",
      note: "QR в кабине или номер руками; новой машине печатают QR.",
      acts: ready,
      see: "ws.ship.idleVehicle",
    },
    {
      id: "unit",
      title: "Скан места",
      note: "Машина принята; ниже короба, которые ждут погрузки.",
      acts: atTruck,
      see: "ws.ship.idleUnit",
    },
    {
      id: "stored",
      title: "Короб с хранения",
      note: "Он стоит на полке по учёту: в машину его не берут.",
      acts: [...atTruck, { scan: stored }],
      see: "ws.ship.stored",
    },
    {
      id: "loaded",
      title: "Всё загружено",
      note: "«Завершить погрузку» ниже: до кнопки надо листать.",
      acts: loaded,
      see: "ws.ship.allLoaded",
    },
    {
      id: "locked",
      title: "Место отсканировано дважды",
      note: "Погрузка остановлена, продолжить можно только бейджем старшего.",
      acts: [...loaded, { scan: unit }],
      see: "ws.ship.locked",
    },
  ],
};
