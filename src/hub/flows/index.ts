import { goods } from "./goods";
import { catalog, chat, lead, marks, pay } from "./more";
import { desk, leave, signup, staff, warehouse } from "./people";
import { dbs, fbo, hold, returns } from "./soon";
import { cancel, count, dispute, parts } from "./stock";
import { invoice, market, seller, tariff } from "./trade";
import type { Process } from "./types";

/** Порядок — как на экране: товар, люди, продавцы и площадки, деньги. */
export const PROCESSES: Process[] = [
  goods,
  catalog,
  marks,
  dispute,
  count,
  cancel,
  returns,
  signup,
  warehouse,
  staff,
  desk,
  pay,
  leave,
  seller,
  market,
  fbo,
  dbs,
  hold,
  chat,
  lead,
  tariff,
  invoice,
  parts,
];

/** Адрес вкладки `<схема>/<шаг>` ведёт на схему, которая есть. */
export const isFlow = (at: string) => PROCESSES.some((p) => p.id === at.split("/")[0]);
