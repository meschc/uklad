// Отказы сборки не теряются (#415): семь одинаковых сканов сверх остатка —
// одна строка «Спорного» на семь штук, а не первые пять. Узел: br-rejected-gaps.
import { ops, snapshot } from "../client.mjs";
import { cellOf } from "../world.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh, "dev-pick", (n) => ({
    requests: [{ id: `r-${n}`, productId: "pr1", qty: 20, status: "new", note: "Тула" }],
  }));
  const t = Date.now();
  // На полке три штуки: первые три скана проходят, семь — нет.
  const scan = (i) => ({
    key: `run-rj-${t}-${i}`,
    kind: "pick_unit",
    body: {
      eventId: `ev-rj-${t}-${i}`,
      staffId: "stf-boss",
      at: t - 400 + i,
      requestId: `r-${n}`,
      productId: "pr1",
      cell: cellOf(n),
      toteId: `t-${n}`,
    },
  });
  const sent = Array.from({ length: 10 }, (_, i) => scan(i));
  const got = (await ops(desk, sent))?.results ?? [];
  const flagged = got.filter((r) => r.status === "flagged").length;
  check("три скана приняты, семь отклонены", flagged === 7 && got.length === 10, got);
  const rows = async () =>
    ((await snapshot(await fresh()))?.data?.disputes ?? []).filter(
      (d) => d.kind === "op_rejected" && d.boxId === `t-${n}`,
    );
  const first = await rows();
  check("в «Спорном» одна строка на семь штук", first.length === 1 && first[0].qty === 7, first);
  await ops(desk, sent);
  const again = await rows();
  check("повтор той же очереди число не растит", again[0]?.qty === 7, again);
}
