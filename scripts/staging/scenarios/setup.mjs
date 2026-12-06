// Общая подготовка: свежий кабинет прогона, роль начальника у Игоря, стол
// сборки и Игорь за ним по бейджу.
import { atDesk, badge, bindDesk, saveCabinet } from "../client.mjs";
import { world } from "../world.mjs";

export async function deskWithBoss(fresh, device = "dev-pick", extra = () => ({})) {
  const n = String(Date.now() % 1e8);
  const office = await fresh();
  await saveCabinet(office, { ...world(n), ...extra(n) });
  const team = (await office.call("/api/team")).json;
  const chief = team.roles.find(
    (r) => r.name === "Начальник склада" && r.warehouseRef === "wh_run",
  );
  if (!chief) throw new Error("нет роли «Начальник склада» у склада прогона");
  await office.call("/api/team/desk-role", { staffRef: "stf-boss", roleId: chief.id });
  const code = await badge(office, "stf-boss");
  const desk = await bindDesk(await fresh(), device);
  await atDesk(desk, code);
  return { desk, n };
}
