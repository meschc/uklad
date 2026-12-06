// Упаковка со стола: тара → короб отгрузки, лишнего не взять, этикетка
// чужого заказа не проходит. Узлы хаба: l-pack-label-check (сервер),
// l-open-tote (часть про сервер).
import { ops, snapshot } from "../client.mjs";
import { deskWithBoss } from "./setup.mjs";

const tote = (n) => `tp-${n}`;
const extra = (n) => ({
  boxes: [{ id: tote(n), barcode: `UK-BOX-7${n}`, lines: [{ productId: "pr1", qty: 3 }] }],
  requests: [
    { id: `rp-${n}`, productId: "pr1", qty: 2, status: "done", toteId: tote(n), note: "Тула" },
  ],
});

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh, "dev-pack", extra);
  const t = Date.now();
  const done = (id, qty) => ({
    key: `run-pack-${t}-${id}`,
    kind: "pack_done",
    body: {
      eventId: `ev-pack-${t}-${id}`,
      staffId: "stf-boss",
      at: Date.now() - 400,
      toteId: tote(n),
      outboundCode: `UK-OUT-${n}`,
      outboundId: `out-${n}-${id}`,
      lines: [{ productId: "pr1", qty }],
      requestIds: [`rp-${n}`],
      shortages: [],
    },
  });
  const more = await ops(desk, [done("x", 5)]);
  check(
    "больше, чем в таре, не упаковать",
    more?.results?.[0]?.status === "flagged" && more.results[0].reason === "stock",
    more,
  );
  const ok = await ops(desk, [done("a", 2)]);
  check("упаковка принята", ok?.results?.[0]?.status === "applied", ok);
  const snap = (await snapshot(await fresh()))?.data ?? {};
  const left = (snap.boxes ?? []).find((b) => b.id === tote(n));
  const out = (snap.outboundBoxes ?? []).find((o) => o.requestIds?.includes(`rp-${n}`));
  check("в таре осталась одна штука", (left?.lines ?? [])[0]?.qty === 1, left);
  check("две штуки лежат в коробе отгрузки", (out?.lines ?? [])[0]?.qty === 2, out);
}
