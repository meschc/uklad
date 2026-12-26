import { describe, expect, it } from "vitest";
import { sanitizeDomains } from "../sanitize";

// Склад без этажей ронял «Товары», «Журнал» и «Подтверждения» (узел
// l-catalog-no-floors): сервер принимает такую запись от скрипта.
describe("склад без этажей при загрузке", () => {
  it("получает пустой «Этаж 1» с постоянным id и становится активным", () => {
    const out = sanitizeDomains({ warehouse: { id: "wh-1", name: "А" }, activeFloorId: "" });
    const wh = out.warehouse as { floors: { id: string; modules: unknown[] }[] };
    expect(wh.floors).toEqual([{ id: "wh-1-floor-1", name: "Этаж 1", modules: [] }]);
    expect(out.activeFloorId).toBe("wh-1-floor-1");
    // Вторая загрузка даёт тот же id: ссылки на этаж не плывут.
    const again = sanitizeDomains({ warehouse: { id: "wh-1", floors: [] } });
    expect((again.warehouse as { floors: { id: string }[] }).floors[0].id).toBe("wh-1-floor-1");
  });

  it("чинит и спящие склады, этажу без модулей даёт пустой список", () => {
    const out = sanitizeDomains({
      otherWarehouses: [{ id: "wh-2" }, { id: "wh-3", floors: [{ id: "f", name: "Э" }] }],
    });
    const list = out.otherWarehouses as { floors: { id: string; modules: unknown[] }[] }[];
    expect(list[0].floors[0].id).toBe("wh-2-floor-1");
    expect(list[1].floors[0]).toEqual({ id: "f", name: "Э", modules: [] });
  });

  it("исправный склад не трогает", () => {
    const wh = { id: "wh-4", floors: [{ id: "f1", name: "Э", modules: [] }] };
    const out = sanitizeDomains({ warehouse: wh, activeFloorId: "f1" });
    expect(out.warehouse).toBe(wh);
    expect(out.activeFloorId).toBe("f1");
  });
});
