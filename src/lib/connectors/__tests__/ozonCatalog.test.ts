import { describe, expect, it } from "vitest";
import { fail, ok } from "../../data/result";
import { fetchOzonCatalog, mapOzonCard } from "../ozonCatalog";
import type { ConnectorRequest, ConnectorTransport } from "../transport";

function stub(pages: ((r: ConnectorRequest) => ReturnType<ConnectorTransport["request"]>)[]) {
  const calls: ConnectorRequest[] = [];
  const t: ConnectorTransport = {
    request(r) {
      calls.push(r);
      const next = pages[calls.length - 1];
      return next ? next(r) : Promise.resolve(fail("data.failed"));
    },
  };
  return { t, calls };
}

const card = (offer: string, extra: Record<string, unknown> = {}) => ({
  offer_id: offer,
  name: `Товар ${offer}`,
  barcodes: [`46000000${offer}`],
  ...extra,
});

describe("карточка Ozon", () => {
  it("миллиметры и граммы → сантиметры и килограммы", () => {
    const c = mapOzonCard(
      card("1", {
        width: 140,
        height: 10,
        depth: 210,
        dimension_unit: "mm",
        weight: 50,
        weight_unit: "g",
      }),
    );
    expect(c).toMatchObject({ widthCm: 14, heightCm: 1, depthCm: 21, weightKg: 0.05 });
  });

  it("ноль и неполные габариты — «не измерен», а не ноль", () => {
    const c = mapOzonCard(
      card("2", { width: 0, height: 10, depth: 20, dimension_unit: "cm", weight: 0 }),
    );
    expect(c?.widthCm).toBeUndefined();
    expect(c?.weightKg).toBeUndefined();
  });

  it("штрихкоды без пустых и повторов; фото только https", () => {
    const c = mapOzonCard(
      card("3", {
        barcode: "111",
        barcodes: ["111", "", "222"],
        primary_image: "javascript:alert(1)",
        images: ["https://ir.ozone.ru/a.jpg"],
      }),
    );
    expect(c?.barcodes).toEqual(["111", "222"]);
    expect(c?.imageUrl).toBe("https://ir.ozone.ru/a.jpg");
  });

  it("фото с чужого хоста не берём", () => {
    const c = mapOzonCard(
      card("4", {
        primary_image: "https://evil.example/ozone.ru/a.jpg",
        images: ["https://ozone.ru.evil.example/b.jpg"],
      }),
    );
    expect(c?.imageUrl).toBeUndefined();
  });

  it("без артикула карточки нет", () => {
    expect(mapOzonCard({ name: "x" })).toBeNull();
  });
});

describe("каталог Ozon постранично", () => {
  it("идёт по last_id до короткой страницы, без архива", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => card(String(i)));
    const { t, calls } = stub([
      async () => ok({ result: full, last_id: "p2" }),
      async () => ok({ result: [card("x")], last_id: "p3" }),
    ]);
    const seen: number[] = [];
    const res = await fetchOzonCatalog(t, "acc", (n) => seen.push(n));
    expect(res.ok && res.data.length).toBe(1001);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      system: "ozon",
      account: "acc",
      path: "/v4/product/info/attributes",
    });
    expect((calls[0].body as { filter: unknown }).filter).toEqual({ visibility: "ALL" });
    expect((calls[1].body as { last_id: string }).last_id).toBe("p2");
    expect(seen).toEqual([1000, 1001]);
  });

  it("обрыв посередине — ошибка целиком, а не половина каталога", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => card(String(i)));
    const { t } = stub([
      async () => ok({ result: full, last_id: "p2" }),
      async () => fail("integr.error.rateLimit"),
    ]);
    const res = await fetchOzonCatalog(t, "acc");
    expect(res).toEqual({ ok: false, error: "integr.error.rateLimit" });
  });

  it("курсор не сдвинулся — не крутимся вечно", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => card(String(i)));
    const { t, calls } = stub([
      async () => ok({ result: full, last_id: "same" }),
      async () => ok({ result: full, last_id: "same" }),
      async () => ok({ result: full, last_id: "same" }),
    ]);
    const res = await fetchOzonCatalog(t, "acc");
    expect(res.ok).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("ответ не той формы — ошибка площадки", async () => {
    const { t } = stub([async () => ok({ items: [] })]);
    expect(await fetchOzonCatalog(t, "acc")).toEqual({ ok: false, error: "integr.error.upstream" });
  });
});
