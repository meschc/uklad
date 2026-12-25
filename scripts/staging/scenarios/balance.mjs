// Сервер сверяет товар в записи кабинета (#407): лишний, стёртый и «уехавший»
// без рейса не принимаются, честная правка рядом — принимается.
import { saveCabinet, snapshot } from "../client.mjs";
import { world } from "../world.mjs";

export async function run({ fresh, check }) {
  const n = String(Date.now() % 1e8);
  const office = await fresh();
  await saveCabinet(office, world(n));
  const send = async (change) => {
    const cur = await snapshot(office);
    const data = structuredClone(cur.data);
    change(data);
    return office.call("/api/cabinet/snapshot", { version: cur.version, format: 8, data });
  };
  const refused = (r) => r.status === 409 && r.json?.error === "stock_mismatch";
  const find = (d, id) => d.boxes.find((b) => b.id === id);
  const before = await snapshot(office);

  const extra = await send((d) => (find(d, `b-${n}`).lines[0].qty = 5));
  check("лишний товар не принят", refused(extra), extra);
  const lost = await send((d) => (find(d, `b-${n}`).lines = []));
  check("пропажа товара не принята", refused(lost), lost);
  const fake = await send((d) => {
    find(d, `b-${n}`).lines = [];
    const lines = [{ productId: "pr1", qty: 3 }];
    d.outboundBoxes = [
      ...(d.outboundBoxes ?? []),
      { id: `of-${n}`, code: `UK-OUT-F${n}`, lines, requestIds: [], shipmentId: `sf-${n}` },
    ];
  });
  check("выдуманный рейс не принят", refused(fake), fake);
  const after = await snapshot(office);
  check("после отказов кабинет прежний", after.version === before.version, after.version);

  const moved = await send((d) => {
    find(d, `t-${n}`).lines = find(d, `b-${n}`).lines;
    find(d, `b-${n}`).lines = [];
  });
  check("честная перекладка между тарой принята", moved.status === 200, moved);
  const end = (await snapshot(office)).data;
  check("три штуки лежат в новой таре", find(end, `t-${n}`)?.lines?.[0]?.qty === 3);
}
