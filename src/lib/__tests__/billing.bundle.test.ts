import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bundleBilling, OUT } from "../../../scripts/build-billing.mjs";

/** Сервер считает счёт сборкой этого модуля: правки правил без неё он не увидит. */
it("расчёт на сервере собран из текущих правил — иначе `npm run billing`", async () => {
  expect(readFileSync(OUT, "utf8") === (await bundleBilling())).toBe(true);
});
