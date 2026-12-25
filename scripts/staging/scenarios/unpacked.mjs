// Собранное, но не упакованное не уезжает (#403): тару сборки в машину не
// грузят.
import { ops, snapshot } from "../client.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh, "dev-ship", (n) => ({
    boxes: [{ id: `tu-${n}`, barcode: `UK-BOX-6${n}`, lines: [{ productId: "pr1", qty: 2 }] }],
    requests: [
      {
        id: `ru-${n}`,
        productId: "pr1",
        qty: 2,
        pickedQty: 2,
        status: "done",
        toteId: `tu-${n}`,
        note: "Тула",
      },
    ],
  }));
  const t = Date.now();
  const ship = (i, at) => ({
    key: `run-u-ship-${t}-${i}`,
    kind: "ship_run",
    body: {
      eventId: `ev-u-ship-${t}-${i}`,
      staffId: "stf-boss",
      at,
      requestIds: [`ru-${n}`],
      vehicle: "А123ВС77",
      units: [`UK-BOX-6${n}`],
    },
  });
  const r = await ops(desk, [ship(1, Date.now() - 300)]);
  check("рейс с неупакованным отклонён", r?.results?.[0]?.reason === "unpacked", r);
  const snap = (await snapshot(await fresh()))?.data ?? {};
  const req = snap.requests.find((x) => x.id === `ru-${n}`);
  const tote = snap.boxes.find((b) => b.id === `tu-${n}`);
  check("заявка осталась собранной", req?.status === "done", req);
  check("товар остался в таре", tote?.lines?.[0]?.qty === 2, tote);
  const gone = (snap.shipments ?? []).some((s) => s.id === `ev-u-ship-${t}-1`);
  check("рейса в учёте нет", !gone);
}
