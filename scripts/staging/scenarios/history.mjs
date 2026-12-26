// Товар с остатком или историей сервер не удаляет и другому продавцу не
// отдаёт (#411), пустую карточку — удаляет. Узел хаба: br-delete-product-server.
import { saveCabinet, snapshot } from "../client.mjs";
import { world } from "../world.mjs";

export async function run({ fresh, check }) {
  const n = String(Date.now() % 1e8);
  const office = await fresh();
  const base = world(n);
  const empty = { id: `pe-${n}`, sku: `RUN-E${n}`, name: "Пустая карточка", partnerId: "p1" };
  base.products.push(empty);
  base.warehouse.partners.push({ id: "p2", name: "ООО Другой", contact: "+7 900 000-00-01" });
  await saveCabinet(office, base);
  const send = async (change) => {
    const cur = await snapshot(office);
    const data = structuredClone(cur.data);
    change(data);
    return office.call("/api/cabinet/snapshot", { version: cur.version, format: 8, data });
  };
  const drop = (id) => (d) => (d.products = d.products.filter((p) => p.id !== id));
  const refused = (r) => r.status === 409 && r.json?.error === "product_history";

  const gone = await send(drop("pr1"));
  check("товар с остатком не удалён", refused(gone), gone);
  const moved = await send((d) => (d.products.find((p) => p.id === "pr1").partnerId = "p2"));
  check("товар с остатком не отдан другому продавцу", refused(moved), moved);
  const kept = (await snapshot(office)).data.products.find((p) => p.id === "pr1");
  check("карточка и продавец прежние", kept?.partnerId === "p1", kept);
  const ok = await send(drop(empty.id));
  check("пустая карточка удалена", ok.status === 200, ok);
}
