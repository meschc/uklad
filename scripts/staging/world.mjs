// Мир прогона: кабинет, который сценарий кладёт поверх кабинета тестовой
// компании. Только для отдельной компании прогона — чужой кабинет затрётся.
/** Ячейка прогона — своя на каждую метку: прежние прогоны не мешают счёту. */
export const cellOf = (n) => ({
  floorId: "f1",
  moduleId: "m1",
  shelfIndex: 0,
  cellIndex: Number(n) % 100000,
});

/** `n` — метка прогона: тара и заявки каждый раз новые, товар и люди — те же. */
export const world = (n) => ({
  warehouse: {
    id: "wh_run",
    name: "Склад прогона",
    // Без этажа экраны кабинета в браузере падают (`race`).
    floors: [
      {
        id: "f1",
        name: "Этаж 1",
        modules: [
          { id: "m1", type: "section", x: 0, y: 0, w: 2, h: 1, shelves: [{ id: "sh1", cells: 2 }] },
        ],
      },
    ],
    staff: [
      { id: "stf-boss", name: "Игорь", role: "Начальник склада", hourlyRate: 900 },
      { id: "stf-ivan", name: "Иван", role: "Кладовщик", hourlyRate: 300 },
    ],
    partners: [
      { id: "p1", name: "ООО Прогон", contact: "+7 900 000-00-00" },
      // Продавец для счёта: товара у него нет, услуги — только с ценой (`invoice`).
      { id: "p_inv", name: "ООО Счёт прогона", contact: "", inn: "5000000001" },
    ],
  },
  activeFloorId: "f1",
  products: [
    { id: "pr1", sku: "RUN-1", name: "Кружка прогона", partnerId: "p1", barcode: "4600000000017" },
  ],
  boxes: [
    {
      id: `b-${n}`,
      barcode: `UK-BOX-8${n}`,
      address: cellOf(n),
      lines: [{ productId: "pr1", qty: 3 }],
    },
    { id: `t-${n}`, barcode: `UK-BOX-9${n}`, lines: [] },
  ],
  requests: [{ id: `r-${n}`, productId: "pr1", qty: 2, status: "new", note: "Тула" }],
  devices: [
    { id: "dev-pick", name: "ТСД сборки", station: "picking", createdAt: 1 },
    { id: "dev-ship", name: "Погрузка", station: "shipping", createdAt: 1 },
    { id: "dev-pack", name: "Стол упаковки", station: "pack", createdAt: 1 },
  ],
});
