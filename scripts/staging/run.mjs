// Прогон влитого на staging скриптами (Кирилл 06.12: инструменты — в
// репозитории, не во временной папке).
//
//   STG_EMAIL=… STG_PASSWORD=… [STG_URL=https://staging.u-klad.ru] \
//     node scripts/staging/run.mjs [сценарий…]
//
// Пароль и почта — только из окружения, в репозиторий не попадают.
// Сценарий кладёт свой кабинет поверх кабинета компании: нужна отдельная
// компания прогона (STG_ORG — её название), не «ФФ Прогон» с данными.
// `race` открывает кабинет в Chromium; STG_SHOT — куда снять экран при сбое.
import { login } from "./client.mjs";
import * as smoke from "./scenarios/smoke.mjs";
import * as pick from "./scenarios/pick.mjs";
import * as roles from "./scenarios/roles.mjs";
import * as undo from "./scenarios/undo.mjs";
import * as pack from "./scenarios/pack.mjs";
import * as cancel from "./scenarios/cancel.mjs";
import * as ship from "./scenarios/ship.mjs";
import * as unpacked from "./scenarios/unpacked.mjs";
import * as unverified from "./scenarios/unverified.mjs";
import * as balance from "./scenarios/balance.mjs";
import * as invoice from "./scenarios/invoice.mjs";
import * as history from "./scenarios/history.mjs";
import * as rejected from "./scenarios/rejected.mjs";
import * as crossdock from "./scenarios/crossdock.mjs";
import * as race from "./scenarios/race.mjs";

const SCENARIOS = {
  smoke,
  pick,
  roles,
  undo,
  pack,
  cancel,
  ship,
  unpacked,
  unverified,
  balance,
  invoice,
  history,
  rejected,
  crossdock,
  race,
};
const base = process.env.STG_URL ?? "https://staging.u-klad.ru";
const { STG_EMAIL: email, STG_PASSWORD: password, STG_ORG: orgName } = process.env;
if (!email || !password || !orgName) {
  console.error("нужны STG_EMAIL, STG_PASSWORD и STG_ORG (компания прогона)");
  process.exit(2);
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENARIOS);
let failed = 0;
for (const name of names) {
  const sc = SCENARIOS[name];
  if (!sc) {
    console.error(`нет сценария «${name}»: ${Object.keys(SCENARIOS).join(", ")}`);
    process.exit(2);
  }
  const fresh = () => login(base, email, password, orgName);
  const check = (what, ok, detail) => {
    if (!ok) failed += 1;
    console.log(
      `${ok ? "✓" : "✗"} ${name}: ${what}${ok || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`,
    );
  };
  try {
    await sc.run({ fresh, check });
  } catch (e) {
    failed += 1;
    console.log(`✗ ${name}: упал — ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
