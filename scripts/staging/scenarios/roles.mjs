// Роли, тариф и журнал через сервер: что видит владелец без браузера.
// Узлы хаба: l-roles-launch-set, l-sorter-role, l-plan-admin-only, l-action-journal.
export async function run({ fresh, check }) {
  const s = await fresh();
  const team = (await s.call("/api/team")).json;
  const mine = (team?.roles ?? []).filter((r) => r.warehouseRef === "wh_run");
  const by = Object.fromEntries(mine.map((r) => [r.name, r.permissions]));
  const names = ["Начальник склада", "Старший смены", "Старший участка", "Кладовщик / оператор"];
  check(
    "четыре стандартные роли склада",
    names.every((n) => by[n]),
    mine.map((r) => r.name),
  );
  const st = by["Кладовщик / оператор"] ?? [];
  check(
    "кладовщик ведёт сборку, упаковку, отгрузку и перемещения",
    ["picking.do", "packing.do", "shipping.do", "stock.move"].every((p) => st.includes(p)),
    st,
  );
  check(
    "кладовщик не правит людей, план и спорное",
    !["staff.manage", "plan.edit", "goods.decide"].some((p) => st.includes(p)),
    st,
  );
  const plan = (await s.call("/api/company/plan")).json?.plan;
  check("тариф и срок пробного отдаёт сервер", Boolean(plan?.tariff && plan?.state), plan);
  const set = await s.call("/api/company/plan", { tariff: "pro" });
  check("сменить тариф из кабинета нельзя", set.status >= 400, set.status);
  const j = (await s.call("/api/cabinet/journal")).json?.entries ?? [];
  check(
    "журнал хранит действие стола: кто, на каком устройстве, что",
    j.some((e) => e.staffRef && e.device?.ref && e.kind),
    j.slice(0, 1),
  );
}
