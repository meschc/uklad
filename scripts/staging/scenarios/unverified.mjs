// Работа без подтверждённого входа не пропадает (#404): за столом никого нет,
// а стол прислал снятую штуку. Учёт не тронут, в «Спорном» — строка от стола.
import { bindDesk, ops, saveCabinet, snapshot } from "../client.mjs";
import { cellOf, world } from "../world.mjs";

export async function run({ fresh, check }) {
  const n = String(Date.now() % 1e8);
  // Новое устройство: на прежних могла остаться отметка прошлого прогона.
  const device = `dev-nobody-${n}`;
  const w = world(n);
  w.devices.push({ id: device, name: "ТСД без входа", station: "picking", createdAt: 1 });
  await saveCabinet(await fresh(), w);
  const desk = await bindDesk(await fresh(), device);
  const unit = (i) => ({
    key: `run-n-pick-${n}-${i}`,
    kind: "pick_unit",
    body: {
      eventId: `ev-n-pick-${n}-${i}`,
      staffId: "stf-ivan",
      at: Date.now() - 60 * 60 * 1000,
      requestId: `r-${n}`,
      productId: "pr1",
      toteId: `t-${n}`,
      cell: cellOf(n),
    },
  });
  const r = await ops(desk, [unit(1), unit(2)]);
  const got = (r?.results ?? []).map((x) => x.reason);
  check("операции без входа не проведены", got.length === 2 && got.every((x) => x === "nobody"), r);
  const snap = (await snapshot(await fresh()))?.data ?? {};
  const mine = (snap.disputes ?? []).filter((d) => d.boxId === `t-${n}`);
  check(
    "в «Спорном» одна строка от стола на две штуки",
    mine.length === 1 && mine[0].raisedBy === "desk" && mine[0].qty === 2,
    mine,
  );
  check("названное столом имя записано отдельно", mine[0]?.claimedBy === "stf-ivan", mine);
  const shelf = snap.boxes.find((b) => b.id === `b-${n}`);
  check("остаток на полке не тронут", shelf?.lines?.[0]?.qty === 3, shelf);
  const events = JSON.stringify(snap.staffEvents ?? []);
  check("в смену и выработку работа не попала", !events.includes(`ev-n-pick-${n}`));
}
