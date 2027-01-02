// Счёт продавцу (#410): строки считает сервер. Услуга видна в месяце сразу,
// счёт за текущий месяц и с чужой суммой не выставляется. Полный путь
// (выставить → отменить → выставить снова → оплатить) идёт, когда цена
// действовала уже в прошлом месяце: задним числом сервер её не принимает.
// Продавец свой (`p_inv`): у `p1` копятся приёмка и сборка без цены, а со
// строкой без цены счёт не выставить. Оплаченный счёт остаётся в компании
// прогона, поэтому полный путь проходит раз в месяц.
import { saveCabinet, snapshot } from "../client.mjs";
import { world } from "../world.mjs";

const month = (ms) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 7);
const PARTNER = "p_inv";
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
  const period = month(now);
  const bill = async (p) => {
    const r = await office.call(`/api/cabinet/seller-bills?warehouse=wh_run&period=${p}`);
    if (r.status !== 200) throw new Error(`услуги месяца: ${r.status}`);
    return r.json.bills.find((b) => b.partnerId === PARTNER)?.lines ?? [];
  };
  const marked = async () =>
    (await bill(period))
      .filter((l) => l.name === "Маркировка штрихкодом")
      .reduce((sum, l) => sum + l.qty, 0);
  const issue = (p, total) =>
    office.call("/api/cabinet/seller-invoices", {
      warehouse: "wh_run",
      partner: PARTNER,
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
  const task = { kind: "marking", qty: 3, partnerId: PARTNER, status: "done", createdAt: now };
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

  const list = async () =>
    (await office.call("/api/cabinet/seller-invoices?warehouse=wh_run")).json.invoices;
  const live = (await list()).find(
    (i) => i.partnerId === PARTNER && i.period === prev && !i.cancelledAt,
  );
  if (live) {
    console.log(`  счёт за ${prev} уже есть (№ ${live.number}) — выставление пропущено`);
    return;
  }
  // Последняя минута прошлого месяца: услуга там, если цена уже действовала.
  const at = Date.parse(`${period}-01T00:00:00+03:00`) - 60_000;
  const log = (await snapshot(office)).data.serviceSettings.priceLog?.marking ?? [];
  if (log.length > 0 && log[0].from > at) {
    console.log("  в прошлом месяце у услуги не было цены — выставление пропущено");
    return;
  }
  const old = { ...task, createdAt: at, doneAt: at };
  await saveCabinet(office, { tasks: [{ id: `inv-prev-${prev}`, ...old }] });
  const lines = await bill(prev);
  const total = lines.reduce((s, l) => s + Math.round(l.qty * Math.round(l.price * 100)), 0);
  const first = await issue(prev, total);
  check("счёт за прошлый месяц выставлен", first.status === 200, first);
  if (first.status !== 200) return;
  const twice = await issue(prev, total);
  check("второй за тот же месяц не выставить", twice.json?.error === "exists", twice);
  const mark = (kind, id, body) =>
    office.call(`/api/cabinet/seller-invoices/${kind}`, { id, ...body });
  const off = await mark("cancel", first.json.invoice.id, { reason: "прогон" });
  check("и отменён с причиной", off.status === 200, off);
  const second = await issue(prev, total);
  check(
    "после отмены — новый номер",
    second.json?.invoice?.number > first.json.invoice.number,
    second,
  );
  if (second.status !== 200) return;
  const paid = await mark("paid", second.json.invoice.id);
  check("отмечен оплаченным", Boolean(paid.json?.invoice?.paidAt), paid);
  const late = await mark("cancel", second.json.invoice.id, { reason: "прогон" });
  check("оплаченный не отменить", late.json?.error === "paid", late);
}
