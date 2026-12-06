// Отмена своего скана на сборке (#164) и «Нет на месте» (#304): штука
// возвращается на полку, а после «нет на месте» из той ячейки не берут.
// Узлы хаба: l-undo-scan (сборка), l-not-in-place.
import { ops, snapshot } from "../client.mjs";
import { cellOf } from "../world.mjs";
import { deskWithBoss } from "./setup.mjs";

const sum = (b) => (b?.lines ?? []).reduce((n, l) => n + l.qty, 0);

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh);
  const t = Date.now();
  const body = (id, over = {}) => ({
    eventId: id,
    staffId: "stf-boss",
    at: Date.now() - 400,
    requestId: `r-${n}`,
    productId: "pr1",
    cell: cellOf(n),
    ...over,
  });
  const pick = await ops(desk, [
    { key: `run-u-pick-${t}`, kind: "pick_unit", body: body(`ev-u-${t}`, { toteId: `t-${n}` }) },
  ]);
  check("штука снята в тару", pick?.results?.[0]?.status === "applied", pick);
  const undo = await ops(desk, [
    {
      key: `run-u-undo-${t}`,
      kind: "pick_undo",
      body: {
        eventId: `ev-uu-${t}`,
        staffId: "stf-boss",
        at: Date.now() - 300,
        pickId: `ev-u-${t}`,
      },
    },
  ]);
  check("отмена своего скана принята", undo?.results?.[0]?.status === "applied", undo);
  let snap = (await snapshot(await fresh()))?.data ?? {};
  const find = (id) => (snap.boxes ?? []).find((b) => b.id === id);
  check(
    "штука вернулась на полку, тара пуста",
    sum(find(`b-${n}`)) === 3 && sum(find(`t-${n}`)) === 0,
    [find(`b-${n}`), find(`t-${n}`)],
  );
  const miss = await ops(desk, [
    { key: `run-u-miss-${t}`, kind: "pick_missing", body: body(`ev-um-${t}`) },
    {
      key: `run-u-again-${t}`,
      kind: "pick_unit",
      body: body(`ev-ua-${t}`, { toteId: `t-${n}`, at: Date.now() - 100 }),
    },
  ]);
  const got = (miss?.results ?? []).map((x) => [x.status, x.reason ?? null]);
  check(
    "«Нет на месте» принято, из замороженной ячейки больше не берут",
    JSON.stringify(got) ===
      JSON.stringify([
        ["applied", null],
        ["flagged", "stock"],
      ]),
    got,
  );
}
