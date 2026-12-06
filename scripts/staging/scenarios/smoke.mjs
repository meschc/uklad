// Вход, снимок, стол по бейджу, отметка смены — путь каждого рабочего дня.
import { ops, snapshot } from "../client.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const { desk } = await deskWithBoss(fresh);
  const now = Date.now();
  const r = await ops(desk, [
    {
      key: `run-shift-${now}`,
      kind: "shift_mark",
      body: {
        eventId: `ev-shift-${now}`,
        staffId: "stf-boss",
        type: "shift_start",
        at: now - 500,
        station: "picking",
      },
    },
  ]);
  check("отметка смены принята", r?.results?.[0]?.status === "applied", r);
  const snap = await snapshot(await fresh());
  const mine = (snap?.data?.staffEvents ?? []).some((e) => e.id === `ev-shift-${now}`);
  check("отметка видна руководителю", mine);
}
