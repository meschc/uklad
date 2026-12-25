import { describe, expect, it } from "vitest";
import { messages } from "../../i18n";
import { createRequire } from "node:module";
import { flagReasonKey, UNVERIFIED_KINDS } from "../opQueue";

/**
 * Отказ сервера на столе должен говорить, почему не вышло и что делать
 * (правило Кирилла 21.11), а не только «позовите старшего».
 */
describe("flagReasonKey", () => {
  it("вход не подтверждён: говорим, что работа в «Спорном», и только про ту, что там", () => {
    for (const reason of ["nobody", "not_present", "backdated", "time"]) {
      expect(flagReasonKey(["pick_unit"], [reason])).toBe("ws.opUnverified");
      expect(flagReasonKey(["shift_mark"], [reason])).toBeUndefined();
    }
    // Список тот же, что у сервера: иначе экран обещал бы то, чего нет.
    const server = createRequire(import.meta.url)(
      "../../../../server/api/src/cabinet/deskRejected.js",
    ) as { UNVERIFIED_KINDS: Set<string> };
    expect([...UNVERIFIED_KINDS].sort()).toEqual([...server.UNVERIFIED_KINDS].sort());
  });

  it("двое на одной штуке: сборка, упаковка, приёмка, рейс, работа — своя причина", () => {
    expect(flagReasonKey(["pick_unit"], ["stock"])).toBe("ws.opPickStock");
    expect(flagReasonKey(["pack_done"], ["stock"])).toBe("ws.opPackStock");
    expect(flagReasonKey(["recv_unit"], ["tote"])).toBe("ws.opRecvTote");
    expect(flagReasonKey(["recv_place"], ["busy"])).toBe("ws.opRecvBusy");
    expect(flagReasonKey(["ship_run"], ["mixed"])).toBe("ws.opShipMixed");
    // Отмену заказа после упаковки сервер называет и на сортировке, и на погрузке.
    expect(flagReasonKey(["sort_place"], ["cancelled"])).toBe("ws.opShipCancelled");
    expect(flagReasonKey(["ship_run"], ["cancelled"])).toBe("ws.opShipCancelled");
    expect(flagReasonKey(["task_take"], ["taken"])).toBe("ws.opTaskTaken");
  });

  it("причина без своей фразы и перенос тары — общая фраза по виду работы", () => {
    expect(flagReasonKey(["pick_unit"], ["bad"])).toBeUndefined();
    expect(flagReasonKey(["pack_move"], ["stock"])).toBeUndefined();
    expect(flagReasonKey(["shift_mark"], ["stock"])).toBeUndefined();
  });

  it("в пачке берётся первая операция, у которой причина известна", () => {
    expect(flagReasonKey(["pick_unit", "pack_done"], ["bad", "mixed"])).toBe("ws.opPackMixed");
  });

  it("у каждой фразы есть «что делать»: не пусто и не голое «сервер не принял»", () => {
    for (const key of [
      "ws.opPickStock",
      "ws.opPickTote",
      "ws.opPickMixed",
      "ws.opPackStock",
      "ws.opPackMixed",
      "ws.opRecvTote",
      "ws.opRecvStock",
      "ws.opRecvMixed",
      "ws.opRecvBusy",
      "ws.opShipStock",
      "ws.opShipMixed",
      "ws.opShipCancelled",
      "ws.opTaskTaken",
      "ws.opTaskClosed",
    ] as const) {
      const ru = messages.ru[key];
      expect(ru.length).toBeGreaterThan(30);
      expect(ru).not.toMatch(/^Сервер не принял/);
    }
  });
});
