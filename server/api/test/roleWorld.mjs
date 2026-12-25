// Мир проверки прав (п. 2.7 «До запуска»): компания А — два склада, на
// первом владелец, начальник, старший смены, старший участка, кладовщик и
// продавец; на втором — свой начальник. Компания Б — отдельно. В данных — метки:
// `MARKW1` — первый склад, `MARKW2` — второй, `MARKP` — другой продавец первого
// склада, `MARKB` — компания Б. Метка, видная не тому, — дыра.
// Общий для матрицы прав на HTTP и для прогона в браузере (`e2e/server`).
import assert from "node:assert/strict";

/** Какие метки кому видны: остальные — утечка. */
export const SEES = {
  owner: ["MARKW1", "MARKW2", "MARKP"],
  chief: ["MARKW1", "MARKP"],
  shift: ["MARKW1", "MARKP"],
  area: ["MARKW1", "MARKP"],
  keeper: ["MARKW1", "MARKP"],
  // Продавец видит свой склад, но не чужого продавца на нём.
  seller: ["MARKW1"],
  chief2: ["MARKW2"],
  ownB: ["MARKB"],
};
export const MARKS = ["MARKW1", "MARKW2", "MARKP", "MARKB"];

const wh = (id, name, partners, staff) => ({
  id,
  name,
  floors: [{ id: `fl-${id}`, name: "Этаж 1", modules: [] }],
  staff,
  partners,
});

// У товара p1 нет штрихкода и категории: сервер такой принимает, а кабинет
// дописывает пустые поля на входе (`data/guards.ts`, `fixProduct`). Без этого
// экраны с товаром в браузере падали, и прогон `e2e/server` это ловит.
const cabinetA = () => ({
  warehouse: wh(
    "w1",
    "Склад MARKW1",
    [
      { id: "ptr-r", name: "Ромашка" },
      { id: "ptr-p", name: "Партнёр MARKP" },
    ],
    [{ id: "st-w1", name: "Сотрудник MARKW1" }],
  ),
  otherWarehouses: [
    wh(
      "w2",
      "Склад MARKW2",
      [{ id: "ptr-x", name: "Партнёр MARKW2" }],
      [{ id: "st-w2", name: "Сотрудник MARKW2" }],
    ),
  ],
  activeFloorId: "fl-w1",
  account: { name: "ООО Своё", inn: "7700000000" },
  products: [
    {
      id: "p1",
      name: "Мыло",
      sku: "R-1",
      // Без штрихкода и категории нарочно: так товар пишет старый архив или
      // сторонний клиент API, и экраны кабинета на нём не должны падать.
      warehouseId: "w1",
      partnerId: "ptr-r",
    },
    {
      id: "p3",
      name: "Товар MARKP",
      sku: "MARKP-1",
      barcode: "4600000000028",
      warehouseId: "w1",
      partnerId: "ptr-p",
    },
    {
      id: "p2",
      name: "Товар MARKW2",
      sku: "MARKW2-1",
      barcode: "4600000000035",
      warehouseId: "w2",
      partnerId: "ptr-x",
    },
  ],
  placements: {},
  boxes: [{ id: "box-1", barcode: "UK-BOX-000001", lines: [{ productId: "p1", qty: 5 }] }],
});

const cabinetB = () => ({
  warehouse: wh(
    "wb",
    "Склад MARKB",
    [{ id: "ptr-b", name: "Партнёр MARKB" }],
    [{ id: "st-b", name: "Сотрудник MARKB" }],
  ),
  activeFloorId: "fl-wb",
  account: { name: "ООО MARKB", inn: "7800000000" },
  products: [
    { id: "pb", name: "Товар MARKB", sku: "MARKB-1", barcode: "4600000000042", warehouseId: "wb" },
  ],
  placements: {},
});

/** Мир на стенде (`stand.mjs`): две компании, все роли, метки во всех доменах. */
export async function buildWorld(s) {
  const { call, post, owner, invite, join, snap, writeCabinet } = s;

  /** Подключение площадки: метка — в названии. */
  async function connector(who, label, warehouseId) {
    const body = { system: "wildberries", label, token: "t-0123456789", warehouseId };
    const r = await post("/api/connectors/save", { ...who, body });
    assert.equal(r.status, 200, r.text);
    return r.json.id;
  }

  /** Переписка владельца с одним человеком: метка — в названии и сообщении. */
  async function conversation(who, memberId, title) {
    const r = await post("/api/chat/conversations", {
      ...who,
      body: { title, memberIds: [memberId] },
    });
    assert.equal(r.status, 201, r.text);
    const { id } = r.json;
    const m = await post("/api/chat/messages", {
      ...who,
      body: { conversationId: id, body: `Текст ${title}` },
    });
    assert.ok(m.status === 200 || m.status === 201, m.text);
    return id;
  }

  const own = await owner("own-a@example.com", "10.9.1.1");
  await writeCabinet(own, cabinetA());
  const team = (await call("GET", "/api/team", own)).json;
  const role = (name, ref) => team.roles.find((r) => r.name === name && r.warehouseRef === ref).id;
  const at = (name, ref = "w1") => ({ roleId: role(name, ref), warehouseRef: ref });
  const people = {
    owner: own,
    chief: await join(own, "chief-a@example.com", at("Начальник склада")),
    shift: await join(own, "shift-a@example.com", at("Старший смены")),
    area: await join(own, "area-a@example.com", at("Старший участка")),
    keeper: await join(own, "keeper-a@example.com", at("Кладовщик / оператор")),
    seller: await join(own, "seller-a@example.com", { warehouseRef: "w1", partnerRef: "ptr-r" }),
    chief2: await join(own, "chief2-a@example.com", at("Начальник склада", "w2")),
  };
  const ownB = await owner("own-b@example.com", "10.9.2.1");
  await writeCabinet(ownB, cabinetB());
  const members = (await call("GET", "/api/team", own)).json.members;
  const memberId = (email) => members.find((m) => m.email === email).id;
  const conn = {
    w1: await connector(own, "Магазин MARKW1", "w1"),
    w2: await connector(own, "Магазин MARKW2", "w2"),
    b: await connector(ownB, "Магазин MARKB"),
  };
  const membersB = (await call("GET", "/api/team", ownB)).json.members;
  const chats = {
    w2: await conversation(own, memberId("chief2-a@example.com"), "MARKW2"),
    b: await conversation(ownB, membersB[0].id, "MARKB"),
  };
  // Правка второго склада его начальником — строки журнала с меткой.
  const v2 = await snap(people.chief2);
  const edited = {
    ...v2.data,
    products: v2.data.products.map((x) => (x.id === "p2" ? { ...x, name: "Товар MARKW2 v2" } : x)),
  };
  const put = await post("/api/cabinet/snapshot", {
    ...people.chief2,
    body: { version: v2.version, format: 8, data: edited },
  });
  assert.equal(put.status, 200, put.text);
  const roleB = (await call("GET", "/api/team", ownB)).json.roles[0].id;
  // Копия кабинета для «загрузить копию» — настоящая, а не пустая.
  const copy = (await snap(own)).data;
  // Приглашение, по которому ещё не входили: ссылка из письма на общем компьютере.
  const pendingInvite = await invite(own, "new-a@example.com", at("Кладовщик / оператор"));
  return { people, ownB, memberId, conn, chats, roleB, role, copy, pendingInvite };
}
