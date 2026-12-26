// Кроссдок доводит заказ до упаковки (#416): тара приёмки становится тарой
// заказа, лишнее в неё не кладут. Узел хаба: br-crossdock.
import { atDesk, badge, bindDesk, ops, snapshot } from "../client.mjs";
import { deskWithBoss } from "./setup.mjs";

export async function run({ fresh, check }) {
  const { desk, n } = await deskWithBoss(fresh, "dev-recv", (n) => ({
    products: [
      { id: `px-${n}`, sku: `RUN-X${n}`, name: "Товар кроссдока", partnerId: "p1", barcode: n },
    ],
    requests: [{ id: `rx-${n}`, productId: `px-${n}`, qty: 2, status: "new", note: "Тула" }],
    expectedShipments: [
      {
        id: `sx-${n}`,
        partnerId: "p1",
        status: "pending",
        crossDock: true,
        createdAt: Date.now(),
        lines: [{ id: `lx-${n}`, productId: `px-${n}`, expectedQty: 5, receivedQty: 0 }],
      },
    ],
    devices: [
      { id: "dev-recv", name: "Приёмка", station: "receiving", createdAt: 1 },
      { id: "dev-pack", name: "Стол упаковки", station: "pack", createdAt: 1 },
    ],
  }));
  const t = Date.now();
  const recv = (i, qty) => ({
    key: `run-x-${t}-${i}`,
    kind: "recv_unit",
    body: {
      eventId: `ev-x-${t}-${i}`,
      staffId: "stf-boss",
      at: Date.now() - 300,
      productId: `px-${n}`,
      qty,
      boxId: `t-${n}`,
      shipmentId: `sx-${n}`,
      lineId: `lx-${n}`,
    },
  });
  const state = async () => (await snapshot(await fresh()))?.data ?? {};
  const inTote = (d) => d.boxes.find((b) => b.id === `t-${n}`)?.lines?.[0]?.qty ?? 0;

  const ok = await ops(desk, [recv(1, 2)]);
  check("приёмка под заказ принята", ok?.results?.[0]?.status === "applied", ok);
  let d = await state();
  const req = d.requests.find((r) => r.id === `rx-${n}`);
  check("заказ собран в тару приёмки", req?.status === "done" && req.toteId === `t-${n}`, req);
  check(
    "две штуки лежат в таре",
    inTote(d) === 2,
    d.boxes.find((b) => b.id === `t-${n}`),
  );

  const over = await ops(desk, [recv(2, 1)]);
  check("лишнее в тару заказа не принято", over?.results?.[0]?.reason === "tote", over);

  const office = await fresh();
  const code = await badge(office, "stf-boss");
  const pack = await bindDesk(await fresh(), "dev-pack");
  await atDesk(pack, code);
  const packed = await ops(pack, [
    {
      key: `run-x-pack-${t}`,
      kind: "pack_done",
      body: {
        eventId: `ev-x-pack-${t}`,
        staffId: "stf-boss",
        at: Date.now() - 200,
        toteId: `t-${n}`,
        outboundCode: `UK-OUT-X${n}`,
        outboundId: `ox-${n}`,
        lines: [{ productId: `px-${n}`, qty: 2 }],
        requestIds: [`rx-${n}`],
        shortages: [],
      },
    },
  ]);
  check("заказ упакован", packed?.results?.[0]?.status === "applied", packed);
  d = await state();
  const out = d.outboundBoxes?.find((o) => o.id === `ox-${n}`);
  check("товар ушёл из тары в короб отгрузки", inTote(d) === 0 && out?.lines?.[0]?.qty === 2, out);
}
