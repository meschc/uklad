// Сборка со стола (#365, #379): две штуки в тару, третья сверх заявки — с
// полки не снимается; отказ операции о сделанном руками — в «Спорное».
import { ops, snapshot } from "../client.mjs";
import { cellOf } from "../world.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh);
  const t = Date.now();
  const unit = (i) => ({
    key: `run-pick-${t}-${i}`,
    kind: "pick_unit",
    body: {
      eventId: `ev-pick-${t}-${i}`,
      staffId: "stf-boss",
      at: Date.now() - 500,
      requestId: `r-${n}`,
      productId: "pr1",
      toteId: `t-${n}`,
      cell: cellOf(n),
    },
  });
  const r = await ops(desk, [unit(1), unit(2), unit(3)]);
  const got = (r?.results ?? []).map((x) => [x.status, x.reason ?? null]);
  check(
    "две штуки сняты, третья сверх заявки — отказ «нет на полке»",
    JSON.stringify(got) ===
      JSON.stringify([
        ["applied", null],
        ["applied", null],
        ["flagged", "stock"],
      ]),
    got,
  );
  const snap = (await snapshot(await fresh()))?.data ?? {};
  const tote = (snap.boxes ?? []).find((b) => b.id === `t-${n}`);
  const inTote = (tote?.lines ?? []).reduce((n, l) => n + (l.productId === "pr1" ? l.qty : 0), 0);
  check("в таре две штуки", inTote === 2, tote);
  const shelf = (snap.boxes ?? []).find((b) => b.id === `b-${n}`);
  const left = (shelf?.lines ?? []).reduce((n, l) => n + l.qty, 0);
  check("на полке осталась одна", left === 1, shelf);
  const dispute = (snap.disputes ?? []).find(
    (d) => d.kind === "op_rejected" && d.boxId === `t-${n}`,
  );
  check("отказ виден старшему в «Спорном»", Boolean(dispute), snap.disputes);
}
