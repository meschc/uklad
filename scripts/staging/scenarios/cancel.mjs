// Отмена после упаковки (#280): отменённую посылку погрузка не берёт.
// Узел хаба: l-cancel-after-pack (серверная часть погрузки).
import { atDesk, badge, bindDesk, ops, saveCabinet, snapshot } from "../client.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const extra = (n) => ({
    boxes: [{ id: `tc-${n}`, barcode: `UK-BOX-6${n}`, lines: [{ productId: "pr1", qty: 2 }] }],
    requests: [
      { id: `rc-${n}`, productId: "pr1", qty: 2, status: "done", toteId: `tc-${n}`, note: "Тула" },
    ],
  });
  const { desk: pack, n } = await deskWithBoss(fresh, "dev-pack", extra);
  const t = Date.now();
  const packed = await ops(pack, [
    {
      key: `run-c-pack-${t}`,
      kind: "pack_done",
      body: {
        eventId: `ev-c-pack-${t}`,
        staffId: "stf-boss",
        at: Date.now() - 400,
        toteId: `tc-${n}`,
        outboundCode: `UK-OUT-C${n}`,
        outboundId: `outc-${n}`,
        lines: [{ productId: "pr1", qty: 2 }],
        requestIds: [`rc-${n}`],
        shortages: [],
      },
    },
  ]);
  check("посылка упакована", packed?.results?.[0]?.status === "applied", packed);
  const office = await fresh();
  await saveCabinet(office, {
    requests: [{ id: `rc-${n}`, productId: "pr1", qty: 2, status: "cancelled", note: "Тула" }],
  });
  const ship = await bindDesk(await fresh(), "dev-ship");
  await atDesk(ship, await badge(office, "stf-boss"));
  const run = await ops(ship, [
    {
      key: `run-c-ship-${t}`,
      kind: "ship_run",
      body: {
        eventId: `ev-c-ship-${t}`,
        staffId: "stf-boss",
        at: Date.now() - 200,
        requestIds: [`rc-${n}`],
        vehicle: "А123ВС77",
        units: [`UK-OUT-C${n}`],
      },
    },
  ]);
  const r = run?.results?.[0];
  check("погрузка отменённой посылки отказана", r?.status === "flagged", run);
  const snap = (await snapshot(await fresh()))?.data ?? {};
  const out = (snap.outboundBoxes ?? []).find((b) => b.requestIds?.includes(`rc-${n}`));
  check("короб остался на складе, в машину не уехал", Boolean(out) && !out.shipmentId, out);
}
