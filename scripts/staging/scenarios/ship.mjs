// Упаковка → погрузка: короб уезжает в машину, заявка закрывается.
// Часть сквозного пути (узел l-fbs-run-staging); приёмка и размещение —
// отдельным сценарием.
import { atDesk, badge, bindDesk, ops, saveCabinet, snapshot } from "../client.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const extra = (n) => ({
    boxes: [{ id: `ts-${n}`, barcode: `UK-BOX-5${n}`, lines: [{ productId: "pr1", qty: 2 }] }],
    requests: [
      { id: `rs-${n}`, productId: "pr1", qty: 2, status: "done", toteId: `ts-${n}`, note: "Тула" },
    ],
  });
  const { desk: pack, n } = await deskWithBoss(fresh, "dev-pack", extra);
  const t = Date.now();
  const at = () => Date.now() - 300;
  const packed = await ops(pack, [
    {
      key: `run-s-pack-${t}`,
      kind: "pack_done",
      body: {
        eventId: `ev-s-pack-${t}`,
        staffId: "stf-boss",
        at: at(),
        toteId: `ts-${n}`,
        outboundCode: `UK-OUT-S${n}`,
        outboundId: `outs-${n}`,
        lines: [{ productId: "pr1", qty: 2 }],
        requestIds: [`rs-${n}`],
        shortages: [],
      },
    },
  ]);
  check("упаковано", packed?.results?.[0]?.status === "applied", packed);
  const office = await fresh();
  await saveCabinet(office, {}); // свежая версия кабинета
  const ship = await bindDesk(await fresh(), "dev-ship");
  await atDesk(ship, await badge(office, "stf-boss"));
  const run = await ops(ship, [
    {
      key: `run-s-ship-${t}`,
      kind: "ship_run",
      body: {
        eventId: `ev-s-ship-${t}`,
        staffId: "stf-boss",
        at: at(),
        requestIds: [`rs-${n}`],
        vehicle: "А123ВС77",
        units: [`UK-OUT-S${n}`],
      },
    },
  ]);
  check("погрузка принята", run?.results?.[0]?.status === "applied", run);
  const snap = (await snapshot(await fresh()))?.data ?? {};
  const out = (snap.outboundBoxes ?? []).find((b) => b.requestIds?.includes(`rs-${n}`));
  const req = (snap.requests ?? []).find((r) => r.id === `rs-${n}`);
  check("короб уехал в машину", Boolean(out?.shipmentId), out);
  check("заявка больше не «собрана»", req?.status !== "done", req);
}
