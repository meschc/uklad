// Счёт продавцу (#410): строки считает сервер. Услуга видна в месяце сразу,
// счёт за текущий месяц и с чужой суммой не выставляется. Полный путь
// (выставить → отменить) идёт, когда у прошлого месяца есть услуги с ценой:
// цену задним числом сервер не принимает, поэтому в первый месяц его нет.
import { saveCabinet, snapshot } from "../client.mjs";
import { world } from "../world.mjs";

const month = (ms) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 7);
const ACCOUNT = {
  org: "ООО Прогон Склад",
  inn: "7700000000",
  bik: "044525225",
  bankName: "Банк прогона",
  bankAccount: "40702810000000000000",
};

export async function run({ fresh, check }) {
  const now = Date.now();
  const n = String(now % 1e8);
  const office = await fresh();
  const cur = (await snapshot(office))?.data ?? {};
  const settings = cur.serviceSettings ?? { enabled: {}, prices: {} };
  const base = world(n);
  base.warehouse.partners[0].inn = "5000000001";
  const period = month(now);
  const bill = async (p) => {
    const r = await office.call(`/api/cabinet/seller-bills?warehouse=wh_run&period=${p}`);
    if (r.status !== 200) throw new Error(`услуги месяца: ${r.status}`);
    return r.json.bills.find((b) => b.partnerId === "p1")?.lines ?? [];
  };
  const marked = async () =>
    (await bill(period))
      .filter((l) => l.name === "Маркировка штрихкодом")
      .reduce((sum, l) => sum + l.qty, 0);
  const issue = (p, total) =>
    office.call("/api/cabinet/seller-invoices", {
      warehouse: "wh_run",
      partner: "p1",
      period: p,
      total,
    });

  const had = settings.prices?.marking != null;
  await saveCabinet(office, {
    ...base,
    account: { type: "company", name: "Прогон", ...cur.account, ...ACCOUNT },
    serviceSettings: had
      ? settings
      : {
          ...settings,
          prices: { ...settings.prices, marking: 10 },
          priceLog: { ...settings.priceLog, marking: [{ from: now - 60_000, price: 10 }] },
        },
  });
  const before = await marked();
  const task = { kind: "marking", qty: 3, partnerId: "p1", status: "done", createdAt: now };
  await saveCabinet(office, { tasks: [{ id: `inv-${n}`, ...task, doneAt: now }] });
  const after = await marked();
  check("услуга сразу в месяце у сервера", after - before === 3, { before, after });
  const day = new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
  const days = (await bill(period)).flatMap((l) => l.days);
  check(
    "расшифровка знает сегодняшний день",
    days.some((d) => d.day === day),
    days,
  );

  const open = await issue(period, 1);
  check("текущий месяц не выставить", open.json?.error === "period_open", open);
  const prev = month(Date.parse(`${period}-01T00:00:00+03:00`) - 1);
  const wrong = await issue(prev, 1);
  check("чужая сумма не выставлена", wrong.status === 409, wrong);

  const lines = await bill(prev);
  if (lines.length === 0 || lines.some((l) => l.price === null)) {
    console.log("  прошлый месяц без услуг с ценой — выставление пропущено");
    return;
  }
  const total = lines.reduce((s, l) => s + Math.round(l.qty * Math.round(l.price * 100)), 0);
  const inv = await issue(prev, total);
  check("счёт за прошлый месяц выставлен", inv.status === 200, inv);
  if (inv.status !== 200) return;
  const off = await office.call("/api/cabinet/seller-invoices/cancel", {
    id: inv.json.invoice.id,
    reason: "прогон",
  });
  check("и отменён с причиной", off.status === 200, off);
}
