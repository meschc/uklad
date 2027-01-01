import type { StateCreator } from "zustand";
// Только тип: `import type` стирается при сборке, поэтому кольца
// «словарь → хранилище → словарь» не возникает.
import type { MsgKey } from "../i18n";
import type { TariffFeatures } from "../tariff";
import type { Notice, NoticeInput, NoticeTone } from "../notice";
import type { SwitchRequest } from "../data/switchRepository";
import type { ItemScan, PackDoneFacts } from "../packing";
import type { PickUndoProblem } from "../pickUndo";
import type { RecvUndoProblem } from "../recvUndo";
import type { SortUndoProblem } from "../sorting";
import type { SellerInvoice } from "../sellerInvoices";
import type {
  CellCountInput,
  CellCountProblem,
  CountDiff,
  CountInput,
  CountProblem,
} from "../inventory";
import type {
  BackupSettings,
  Subscription,
  TariffId,
  BreakPolicy,
  PayAdjustment,
  PackSession,
  Device,
  DocEdits,
  DocRecord,
  StaffEvent,
  ShiftMark,
  IdleReason,
  StationSession,
  WorkstationKind,
  Account,
  AddressingConfig,
  AppView,
  Box,
  CategoryField,
  CellAddress,
  ChatMessage,
  ChatTopic,
  Discrepancy,
  ExpectedShipment,
  Shipment,
  FieldType,
  Floor,
  FulfillmentRequest,
  LabelTemplate,
  Pallet,
  ReceivingEvent,
  ReceivingProgress,
  CustomService,
  CustomServiceKind,
  ServiceKind,
  ServiceUnit,
  ServiceSettings,
  TaskStatus,
  WarehouseTask,
  Dispute,
  ReceivingAnswer,
  OutboundBox,
  OrderSource,
  DisputeKind,
  DisputeResolution,
  RequestStatus,
  Session,
  ShipmentSource,
  ShipmentStatus,
  StaffMember,
  UserRole,
  LayoutTemplate,
  ModuleType,
  PlacedModule,
  Product,
  Partner,
  ProductCategory,
  Profile,
  RowConfig,
  RowProposal,
  ShelfTemplate,
  Tool,
  ViewMode,
  Warehouse,
  WarehouseKind,
  WarehouseSpec,
  XY,
} from "../types";
import type { IntegrationConfig } from "../integrations";
import type { HistorySnapshot } from "./history.slice";
import type { MergeProblem, MoveProblem } from "../toteMerge";

/**
 * Форма стора, собранная из срезов (slices pattern). Каждый срез объявляет свой
 * кусок состояния и действий здесь же рядом с реализацией; `EditorState` — их
 * пересечение. Разбиение чисто структурное: стор остаётся одним объектом, любой
 * срез видит и правит соседние поля через общий `set`/`get`.
 */

/** Тип создателя среза: общее состояние + persist-мутатор. */
export type SliceCreator<T> = StateCreator<EditorState, [["zustand/persist", unknown]], [], T>;

/**
 * Конфликт «на полке товар». Возникает, когда правка плана уничтожает ячейки,
 * в которых лежит товар. Это не геометрическая проверка, а предупреждение:
 * решает пользователь.
 *
 * `commit` — замыкание с самой операцией. Хранить функцию в состоянии проще,
 * чем описывать каждую правку плана отдельным сериализуемым типом.
 */
export interface GoodsConflict {
  /** Ключ i18n заголовка алерта (что за операция) + подстановки. */
  titleKey: MsgKey;
  titleVars?: Record<string, string | number>;
  /** Товары, которые потеряют своё место. */
  productIds: string[];
  /** Короба и паллеты, которые в этих местах стоят. */
  boxIds: string[];
  palletIds: string[];
  commit: () => void;
}

// --- Аккаунт, профиль, склады (ТЗ, разд. 3.1–3.4) ----------------------------

export interface AccountSlice {
  /** Текущий экран приложения. Старт — личный кабинет. */
  appView: AppView;
  /** Аккаунт: личный или компании (ТЗ, разд. 3.2). */
  account: Account;
  /** Настройки профиля: имя, тема, язык (ТЗ, разд. 3.3). */
  profile: Profile;
  warehouse: Warehouse;
  /** Неактивные склады. Активный — `warehouse`; всегда активен ровно один. */
  otherWarehouses: Warehouse[];
  /**
   * Работа неактивных складов по id склада (см. `warehouseData.ts`): плоские
   * списки поставок, заявок и т.п. в сторе — всегда активного склада.
   */
  warehouseData: Record<string, import("./warehouseData").WarehouseData>;

  /** Все склады аккаунта, активный первым (для списка в кабинете). */
  allWarehouses: () => Warehouse[];

  goToDashboard: () => void;
  goToProfile: () => void;
  goToEditor: () => void;
  /** Открыть произвольный экран приложения — из бокового рельса навигации. */
  goToView: (view: AppView) => void;
  /** Выход из аккаунта: экран входа/регистрации. Данные склада не трогаем
   *  (авторизации в прототипе нет — это условный «выход»). */
  goToLogin: () => void;
  /** Открыть склад в редакторе: делает его активным (свапом), сбрасывает вид. */
  openWarehouse: (id: string) => void;
  updateProfile: (patch: Partial<Profile>) => void;
  /** Правка данных аккаунта (напр. название компании). */
  updateAccount: (patch: Partial<Account>) => void;

  /** Создать пустой склад (в список неактивных). Возвращает id. */
  createWarehouse: (
    name: string,
    kind: WarehouseKind,
    address: string,
    coords?: { lat?: number; lng?: number },
  ) => string;
  /** Переименовать / сменить тип / адрес — активного или любого из списка. */
  updateWarehouse: (
    id: string,
    patch: Partial<Pick<Warehouse, "name" | "kind" | "address" | "lat" | "lng" | "showOnMarket">>,
  ) => void;
  /** Удалить склад. Нельзя удалить последний; размещения на нём — очищаются. */
  deleteWarehouse: (id: string) => void;
}

// --- Этажи / тиражирование (ТЗ, разд. 3.5) -----------------------------------

export interface FloorsSlice {
  activeFloorId: string;
  activeFloor: () => Floor;
  setActiveFloor: (id: string) => void;
  duplicateFloor: (id: string) => string;
  deleteFloor: (id: string) => void;
  /** Переставить этаж на позицию выше (-1) или ниже (+1). */
  moveFloor: (id: string, dir: -1 | 1) => void;
  /** Поставить этаж на позицию pos (1-based) — номер этажа = позиция. */
  setFloorPosition: (id: string, pos: number) => void;
  /** Собственный номер этажа в адресе (любой, не привязан к позиции). */
  setFloorNumber: (id: string, n: number | undefined) => void;
  replicateActiveFloor: (totalCount: number) => void;
  /**
   * Связать/развязать этаж с первым («основным блоком»). Связанный этаж —
   * алиас: зеркалит раскладку первого этажа, правки общие. Разрыв связи
   * материализует независимую копию текущего зеркала.
   */
  toggleFloorLink: (id: string) => void;
}

// --- Номенклатура и доп.поля (ТЗ, разд. 2.5, 3.8) ----------------------------

export interface CatalogSlice {
  /** Номенклатура (ТЗ, разд. 2.5). */
  products: Product[];
  /**
   * Поисковый запрос по товарам. Живёт в сторе, а не в таблице: искать можно
   * и из 3D, но результат всегда показывается в таблице (ТЗ, разд. 3.6).
   */
  search: string;
  /** Фильтр таблицы товаров по партнёру: из карточки партнёра — «ещё N в таблице». */
  tablePartner: string;
  /** Список категорий склада — редактируемый (п.15). */
  categories: ProductCategory[];
  /** Доп.поля категорий (ТЗ, разд. 3.8). */
  categoryFields: CategoryField[];
  /** Значения доп.полей: ключ `productId:fieldId` → значение. */
  fieldValues: Record<string, string>;

  setSearch: (q: string) => void;
  setTablePartner: (id: string) => void;
  /** Поиск из 3D: запрос + переход в таблицу (ТЗ, разд. 3.6). */
  searchInTable: (q: string) => void;

  /** Добавить поле. Имя должно быть уникальным в категории (ТЗ, разд. 4). */
  addCategoryField: (
    category: ProductCategory,
    name: string,
    type: FieldType,
    options?: string[],
  ) => {
    ok: boolean;
    errorKey?: MsgKey;
    errorVars?: Record<string, string | number>;
  };
  /** Удалить поле вместе со всеми значениями. */
  removeCategoryField: (id: string) => void;
  setFieldValue: (productId: string, fieldId: string, value: string) => void;

  /** Добавить товар вручную. Возвращает id нового товара. */
  addProduct: (p: Omit<Product, "id">) => string;
  updateProduct: (id: string, patch: Partial<Omit<Product, "id">>) => void;
  /** Удалить товары: снимаем заодно их размещения и значения доп.полей. */
  deleteProducts: (ids: string[]) => void;
  setProductsCategory: (ids: string[], category: ProductCategory) => void;
  setProductsPartner: (ids: string[], partnerId: string | undefined) => void;

  /** Добавить категорию. Дубликаты по имени отклоняются. */
  addCategory: (name: string) => boolean;
  /** Переименовать категорию вместе со всеми товарами и доп.полями. */
  renameCategory: (from: ProductCategory, to: string) => boolean;
  /** Удалить категорию: товары переезжают в первую оставшуюся. */
  removeCategory: (name: ProductCategory) => void;
  importProducts: (
    items: Omit<Product, "id">[],
    updates?: { id: string; patch: Partial<Omit<Product, "id">> }[],
    categories?: string[],
    /** Начальные остатки по артикулу (Кирилл 28.11): тара + событие `opening`. */
    opening?: { sku: string; qty: number; cell?: CellAddress }[],
  ) => void;
}

// --- Размещение товара и конфликты (ТЗ, разд. 3.6, 4) ------------------------

export interface PlacementSlice {
  /** Размещение: productId → адрес ячейки. Товар лежит максимум в одной ячейке. */
  placements: Record<string, CellAddress>;
  /** Висящий вопрос «на полке товар, как поступить?» (ТЗ, разд. 4). */
  pendingConflict: GoodsConflict | null;
  /** Итог переноса — чтобы не потерять товары молча. */
  conflictResult: { moved: string[]; failed: string[]; carriers: string[] } | null;

  placeProduct: (productId: string, addr: CellAddress) => void;
  clearPlacement: (productId: string) => void;
  clearPlacements: (ids: string[]) => void;
  /** Пристроить товары в свободные подходящие ячейки. Возвращает неудачи. */
  relocateProducts: (productIds: string[]) => string[];

  resolveConflict: (how: "unplace" | "relocate") => void;
  cancelConflict: () => void;
}

// --- Модули, выделение, буфер обмена ------------------------------------------

export interface ModulesSlice {
  tool: Tool;
  selection: string[];
  /** Буфер обмена модулей (копировать/вставить между этажами). */
  clipboard: PlacedModule[];
  /**
   * Явно указанная точка вставки: клик по пустому месту холста. Без неё
   * «вставить сюда» работало бы только поверх существующего модуля.
   */
  pasteAnchor: XY | null;

  setTool: (tool: Tool) => void;
  select: (ids: string[]) => void;
  toggleSelect: (id: string, additive: boolean) => void;
  clearSelection: () => void;

  addModule: (type: ModuleType, x: number, y: number, size?: { w: number; h: number }) => string;
  /** Несколько модулей одним шагом истории (штамп шаблона раскладки, #38). */
  addModules: (
    specs: { type: ModuleType; x: number; y: number; w: number; h: number }[],
  ) => string[];
  updateModule: (id: string, patch: Partial<PlacedModule>) => void;
  setModuleRect: (id: string, rect: { x: number; y: number; w: number; h: number }) => void;
  moveSelection: (dx: number, dy: number) => void;
  rotateModule: (id: string) => void;
  rotateSelection: () => void;
  deleteSelection: () => void;

  copySelection: () => void;
  cutSelection: () => void;
  /** `at` — клетка, в которую лечь левым верхним углом. Без неё — каскад. */
  pasteClipboard: (at?: XY) => void;
  setPasteAnchor: (cell: XY | null) => void;
  duplicateSelection: () => void;
  /** Клонировать выделение на месте (для Alt/Cmd-перетаскивания) → id копий. */
  cloneSelectionInPlace: () => string[];
  /**
   * Показать ячейку на плане: открыть 2D-план нужного этажа, выделить секцию
   * и раскрыть её полку. Возвращает false, если адрес больше не существует.
   */
  revealOnPlan: (addr: CellAddress) => boolean;
}

// --- Полки, ячейки, библиотеки шаблонов (ТЗ, разд. 2.3) ----------------------

export interface ShelvesSlice {
  /** Раскрытая полка секции (для 2D-вида полки в инспекторе/на плане). */
  activeShelf: { moduleId: string; index: number } | null;
  /** Библиотека шаблонов раскладок полок/ячеек (ТЗ, разд. 2.3). */
  templates: ShelfTemplate[];
  /** Библиотека шаблонов раскладки модулей — группа секций/проходов (#38). */
  layoutTemplates: LayoutTemplate[];
  /** Выбранный для штампа шаблон раскладки: план ждёт клик по месту. Транзиент. */
  stampTemplateId: string | null;

  setShelfCount: (id: string, count: number) => void;
  setShelfCells: (id: string, index: number, cells: number) => void;
  applyShelvesToSelection: (cells: number[]) => void;
  setActiveShelf: (moduleId: string, index: number) => void;
  clearActiveShelf: () => void;
  /** Задать/снять собственный номер полки внутри секции. */
  setShelfNumber: (moduleId: string, index: number, number: number | undefined) => void;
  /**
   * Приоритет отбора и доступность полки (п.10.2). `undefined` в приоритете —
   * вернуть обычное значение; `pickable: false` — исключить из автоподбора,
   * не трогая то, что уже лежит.
   */
  setShelfPicking: (
    moduleId: string,
    index: number,
    patch: { pickPriority?: number | undefined; pickable?: boolean; palletPlace?: boolean },
  ) => void;

  addTemplate: (cells: number[], name?: string) => string;
  removeTemplate: (id: string) => void;
  applyTemplateToSelection: (templateId: string) => void;

  /** Сохранить текущее выделение как шаблон раскладки. "" если выделение пусто. */
  addLayoutTemplate: (name?: string) => string;
  removeLayoutTemplate: (id: string) => void;
  setStampTemplate: (id: string | null) => void;
  /** Поставить шаблон: левый верхний угол габарита группы в клетку `at`. */
  stampLayoutTemplate: (id: string, at: XY) => void;
}

// --- Ряды, адресация, автонумерация (ТЗ, разд. 2.1) --------------------------

export interface RowsSlice {
  /** Настройки адресации склада (уровни, направление полок, разделитель). */
  addressing: AddressingConfig;
  /**
   * Предложение «продолжить ряды по образцу»: возникает после закрепления ряда,
   * если на этаже есть такие же по форме нераспределённые группы секций.
   * Состояние временное — в persist не попадает.
   */
  rowProposal: RowProposal | null;

  updateAddressing: (patch: Partial<AddressingConfig>) => void;
  /** Проставить номера рядов по подтверждённой пользователем группировке. */
  applyRows: (rows: string[][]) => void;
  setModuleRow: (id: string, row: number | undefined) => void;
  /**
   * Закрепить ряд за всем выделением: «вот это — ряд N». Остальные ряды
   * пересчитаются вокруг этого якоря автоматически.
   */
  setRowForSelection: (row: number | undefined) => void;
  setRowConfig: (row: number, patch: Partial<Omit<RowConfig, "number">>) => void;
  /**
   * Клонировать ряд целиком: копия всех его секций встаёт параллельно рядом
   * и получает следующий номер ряда по направлению нумерации.
   */
  cloneRow: (row: number, side?: "before" | "after") => void;
  /** Сбросить ручные номера секций ряда — вернуть авто-адресацию (п.4). */
  resetRowNumbers: (row: number) => void;
  /** Пересчитать ряды этажа по геометрии от закреплённого якоря. */
  renumberFloorRows: () => number;
  toggleRowProposal: (index: number) => void;
  applyRowProposal: () => void;
  dismissRowProposal: () => void;

  /** Задать/снять собственный номер секции в адресе (ТЗ, разд. 2.1). */
  setModuleNumber: (id: string, number: number | undefined) => void;
  /**
   * Пронумеровать секции активного этажа: слева от прохода нечёт, справа чёт.
   * Ручные номера сохраняются.
   */
  autoNumberFloor: () => { changed: number; keptManual: number };
}

// --- Вид: режим экрана, камера, тосты ----------------------------------------

export interface ViewSlice {
  /** Активный экран склада (ТЗ, разд. 3.5–3.7). */
  mode: ViewMode;
  zoom: number;
  pan: { x: number; y: number };
  /** Стопка уведомлений (`lib/notice`): локализуются в UI по ключу. */
  toasts: Notice[];

  setMode: (mode: ViewMode) => void;
  setZoom: (zoom: number) => void;
  setView: (zoom: number, pan: { x: number; y: number }) => void;
  setPan: (pan: { x: number; y: number }) => void;
  /** Уведомление. Тон обязателен: отказ не должен выглядеть успехом. */
  notify: (tone: NoticeTone, key: MsgKey, opts?: NoticeInput) => void;
  dismissToast: (id: number) => void;
}

// --- Разовые подсказки онбординга --------------------------------------------

export interface PrintSlice {
  /** Открыт ли предпросмотр печати плана (п.6). */
  printPreviewOpen: boolean;
  setPrintPreview: (open: boolean) => void;
  /**
   * Номера тары, которые «Наклейки» откроют готовой пачкой: «Напечатать ещё
   * раз» из реестра тары. Экран читает их при открытии и очищает. Не
   * персистится — это переход между экранами, а не данные склада.
   */
  labelsPick: { kind: "box" | "pallet"; codes: string[] } | null;
  printTare: (kind: "box" | "pallet", codes: string[]) => void;
  takeLabelsPick: () => { kind: "box" | "pallet"; codes: string[] } | null;
}

/**
 * Какая именно подсказка. Совпадает с хвостом ключа словаря: `lod` — это
 * `onb.lod`. Перечислением, а не `string`, ради двух вещей сразу: опечатка в
 * `showHint("lodd")` становится ошибкой сборки, а в самой подсказке из
 * идентификатора собирается настоящий ключ `MsgKey`, а не «`onb.` плюс что
 * угодно» — то есть забытый перевод тоже поймает компилятор.
 */
type HintId = "welcome" | "lod" | "dup" | "marquee" | "ctx" | "stamp" | "multi";

export interface OnboardingSlice {
  /**
   * Какие подсказки уже показывали (сохраняется), и какая висит сейчас
   * (транзиентная). Механика редактора хорошая, но неочевидная — подсказываем
   * в момент первого столкновения, а не туром в начале.
   */
  seenHints: HintId[];
  activeHint: HintId | null;
  /** Показать подсказку, если её ещё не видели и сейчас ничего не висит. */
  showHint: (key: HintId) => void;
  /** Закрыть подсказку и запомнить, что её уже видели. */
  dismissHint: () => void;
  resetHints: () => void;
}

// --- История изменений (отмена/повтор) ---------------------------------------

export interface HistorySlice {
  /** История изменений для отмены/повтора. Не сохраняется между сессиями. */
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  undo: () => void;
  redo: () => void;
}

// --- Фулфилмент: ожидаемые поставки, приёмка, коробки, паллеты ---------------

/** Что оператор передаёт в `receiveProduct` — один подтверждённый факт приёмки. */
export interface ReceiveInput {
  productId: string;
  qty: number;
  boxId: string;
  shipmentId?: string;
  lineId?: string;
  staffId?: string;
  /** Проставляется, только если оператор осознанно записал расхождение. */
  discrepancy?: Discrepancy;
  /** Брак: на учёт, спорным «брак» старшему и в карантин (`heldQty`). */
  defect?: boolean;
  /**
   * Товар с отметкой «Нужен Честный знак»: полные коды отсканированных штук.
   * Уходят только на сервер (`deskMarks.js`), в сторе не хранятся.
   */
  marks?: string[];
  /** Сколько штук без кода ЧЗ: спорным «Нет кода ЧЗ» старшему, в карантин. */
  unmarked?: number;
  /** Заявка, ради которой штука легла в тару на упаковку (приёмка с подсказкой). */
  requestId?: string;
}

export interface FulfillmentSlice {
  expectedShipments: ExpectedShipment[];
  receivingEvents: ReceivingEvent[];
  boxes: Box[];
  pallets: Pallet[];
  /** Счётчики ярлыков: номер печатается на коробке/паллете и не переиспользуется. */
  boxSeq: number;
  palletSeq: number;
  /** Ход незакрытой приёмки: мастер переживает уход на другой экран (п.4.7). */
  receiving: ReceivingProgress;

  /** Создать ожидаемую поставку. Возвращает id. */
  createExpectedShipment: (
    source: ShipmentSource,
    lines: { productId: string; expectedQty: number }[],
    title?: string,
    opts?: { crossDock?: boolean },
  ) => string;
  /** Кроссдокинг: товар этой поставки на полку не встаёт (п.10.1). */
  setCrossDock: (id: string, on: boolean) => void;
  setShipmentStatus: (id: string, status: ShipmentStatus) => void;
  /** Завершить поставку — по факту набора всех строк или досрочно. */
  closeShipment: (id: string) => void;

  /**
   * Принять позицию: дописать строку в коробку, поднять `receivedQty` строки
   * поставки и записать `ReceivingEvent` (с расхождением, если оператор его
   * подтвердил). Возвращает id события.
   */
  receiveProduct: (input: ReceiveInput) => string;
  /**
   * Отменить свой скан приёмки целиком (`recvUndo.ts`): штуки из тары,
   * принятое по строке −N, в журнал — событие отмены. Ответ — id отмены или
   * почему нельзя.
   */
  undoReceive: (
    scanId: string,
    by: string,
  ) => { id: string; at: number } | { problem: RecvUndoProblem };

  /**
   * Новая коробка со свежим ярлыком. Возвращает её. `given` — тара, которую
   * завёл сервер (`recv_tote`): её id и номер, счётчик догоняет номер.
   */
  createBox: (given?: { id: string; barcode: string }) => Box;
  /** Отметить ярлыки напечатанными: тара или паллеты по кодам. */
  markLabelsPrinted: (kind: "box" | "pallet", codes: string[]) => void;
  /** Поставить коробку в ячейку. */
  /** Отменённую посылку вскрыли в пустую тару (`parcelCard.ts`). */
  openParcel: (outboundId: string, toteId: string) => void;
  placeBox: (boxId: string, addr: CellAddress) => void;
  createPallet: () => Pallet;
  attachBoxToPallet: (boxId: string, palletId: string) => void;
  /**
   * Грузовая приёмка: завести принятые места поставки невскрытыми — паллеты
   * и короба без паллеты, каждому свой ярлык. Возвращает их id.
   */
  acceptCargo: (input: {
    shipmentId: string;
    pallets: number;
    boxes: number;
    declaredPallets?: number;
    declaredBoxes?: number;
    staffId?: string;
    /**
     * Места уже завёл сервер (стол на сервере, `recv_cargo`): берём его id и
     * номера ярлыков, свой счётчик не трогаем, только догоняем.
     */
    made?: {
      pallets: { id: string; barcode: string }[];
      boxes: { id: string; barcode: string }[];
    };
    at?: number;
  }) => { palletIds: string[]; boxIds: string[] };
  /** Вскрыть место (паллету или короб) — начало товарной приёмки по нему. */
  openUnit: (id: string) => void;
  /** Снять единицы товара с коробки (сборка). Возвращает, сколько сняли. */
  removeFromBox: (boxId: string, productId: string, qty: number) => number;

  /** Правка хода мастера: экран меняет одно-два поля за переход. */
  setReceiving: (patch: Partial<ReceivingProgress>) => void;
  /**
   * Плюс к счётчику принятого за заход. Отдельным действием, а не патчем:
   * приёмка асинхронная, и патч со сложением брал бы прошлое значение из
   * замыкания — два подтверждения подряд записались бы как одно.
   */
  addReceived: (qty: number) => void;
  /** Сверить сохранённый ход с текущими данными склада — см. `lib/receiving`. */
  resumeReceiving: () => void;
}

// --- Заявки продавца и роль пользователя -------------------------------------

export interface RequestsSlice {
  requests: FulfillmentRequest[];
  /** Отгруженные рейсы: журнал вывоза для склада и продавца. */
  shipments: Shipment[];

  /** Одна заявка. Возвращает id. */
  createRequest: (
    input: Omit<FulfillmentRequest, "id" | "status" | "createdAt" | "updatedAt">,
  ) => string;
  /** Пакет заявок из импорта: общая дата машины на весь пакет. */
  createRequests: (
    items: {
      productId: string;
      qty: number;
      note?: string;
      vehicle?: string;
      source?: OrderSource;
      externalId?: string;
    }[],
    truckDate?: number,
  ) => string[];
  /**
   * Дропшиппинг (п.10.1): забронировать заявку под ещё не приехавшую поставку.
   * Возвращает id поставки или null, если бронировать не под что.
   */
  reserveRequest: (id: string) => string | null;
  /** Снять бронь (заявку отменили или закрыли иначе). */
  releaseReservation: (id: string) => void;
  /**
   * Кроссдокинг: принятый товар раздаётся ждущим заявкам, минуя полку.
   * Возвращает, сколько единиц ушло в заявки (остальное — на склад как обычно).
   * `boxId` — тара приёмки, куда товар лёг: ушедшее в заявки из неё снимается.
   */
  applyCrossDock: (
    productId: string,
    qty: number,
    shipmentId?: string,
    boxId?: string,
    /** Раздать только этой заявке — приёмка с подсказкой. */
    requestId?: string,
  ) => number;
  /**
   * Отменённое без места (`cancelledLoose`): старший кладёт товар в тару.
   * `false` — класть нечего или тара не подходит.
   */
  putBackCancelled: (requestId: string, toBoxId: string) => boolean;
  updateRequestStatus: (id: string, status: RequestStatus) => void;
  /** Взять заявку в работу (экран «Сборка»): статус + отметка времени. */
  startPicking: (id: string) => void;
  /**
   * Отметить собранную единицу и списать её с места. Возвращает, сколько
   * собрано всего по заявке.
   */
  /**
   * Снять единицу с места в заявку. `toteId` — тара сборки: снятое ложится в
   * неё, и упаковщик потом берёт заказ из этой тары. `by` — сотрудник за
   * столом: снятая штука ложится в его журнал (`pick_scan`).
   */
  recordPick: (
    id: string,
    productId: string,
    addr: CellAddress,
    toteId?: string,
    by?: string,
  ) => number;
  /**
   * Отменить свой скан сборки (`pickUndo.ts`): штука из тары — обратно в
   * короб, откуда её сняли, собранное −1, в журнал — `pick_undo`. Ответ —
   * id записи отмены или почему нельзя.
   */
  undoPick: (
    pickId: string,
    by: string,
    /** Брак: штука в короб на учёт, спорным «брак» старшему и в карантин. */
    defect?: boolean,
  ) => { id: string } | { problem: PickUndoProblem };
  /**
   * «Нет на месте» в сборке (`deskPick.js` `applyPickMissing`): на короб в этой
   * ячейке — недостача по инвентаризации на всё свободное этого товара, короб
   * заморожен до решения старшего. Ответ — id спорного или почему нельзя:
   * `place` — товар на размещении без короба, `stock` — по учёту здесь нет.
   */
  reportPickMissing: (
    requestId: string,
    productId: string,
    addr: CellAddress,
    by: string,
  ) => { id: string; eventId: string; at: number } | { problem: "stock" };
  /** Закрыть заявку: полностью или частично (собрали меньше запрошенного). */
  completeRequest: (id: string, partial?: boolean) => void;
  /**
   * Отгрузить рейс: собранные заявки одного назначения уезжают одной машиной.
   * Возвращает id рейса (или null, если отгружать нечего).
   */
  shipRequests: (
    requestIds: string[],
    info?: { vehicle?: string; staffId?: string; units?: string[] },
  ) => string | null;
  /**
   * Сортировка: положить открытую посылку на место сортировки (`UK-SORT-`).
   * Правила — `lib/sorting.ts`; здесь только запись. `false` — посылки нет
   * или она уже на месте.
   */
  sortPlace: (parcelCode: string, sortCode: string, by?: string) => boolean;
  /**
   * Вынуть свою посылку с места сортировки, пока отгрузка не закрыта
   * (`planSortUndo`). Нельзя — причина.
   */
  sortUndo: (parcelCode: string, by: string, senior?: boolean) => SortUndoProblem | null;
  /**
   * Закрыть отгрузку места сортировки: завести грузовые места (`UK-OUT-`),
   * сначала паллеты, потом коробки. `null` — места уже закрыты или пусты.
   */
  sortClose: (sortCode: string, pallets: number, boxes: number) => OutboundBox[] | null;
  /**
   * Короба отгрузки с составом: их пишет упаковка (`packFinish`), закрывает
   * погрузка (`shipRequests`).
   */
  outboundBoxes: OutboundBox[];
}

// --- Сессия и наборы -----------------------------------------------------------

export interface SessionSlice {
  /**
   * Кто сейчас работает. Роль читается ТОЛЬКО отсюда (`selectRole`) — отдельного
   * поля `currentRole` больше нет, чтобы источник правды был один.
   */
  session: Session;
  setRole: (role: UserRole) => void;
  /** Вошли паролем на сервере: роль и компания приходят оттуда. */
  startServerSession: (
    email: string,
    role: UserRole,
    orgId: string,
    permissions?: string[],
    /** Продавец склада: за каким партнёром он закреплён. */
    partnerId?: string,
  ) => void;
  /**
   * Сервер сказал «сессии нет» (истекла, отозвана). Данные не стираются: они
   * пока живут только здесь. Остаётся пометка, чьи они (`session.orgId`), и
   * кабинет закрыт экраном входа, пока их владелец не войдёт снова.
   * `unbound` — вход кончился отвязкой стола на нём самом: экран входа скажет
   * об этом и вернёт в тот же склад. `email` в нём — кто уже вошёл заново
   * (отвязка паролем открыла вход): живую куку экран узнаёт сам.
   */
  sessionLost: (unbound?: { email?: string }) => void;
}

// --- Переписка склада с продавцами -------------------------------------------

export interface ChatSlice {
  /**
   * Переписки: id партнёра-продавца → лента сообщений (п.3). Словарь, а не
   * список тредов с собственными id: переписка со складом у партнёра ровно
   * одна, и второй ключ у неё был бы поводом однажды завести вторую.
   */
  chats: Record<string, ChatMessage[]>;
  /** Открытая переписка. Держим в сторе, чтобы она пережила уход на другой экран. */
  activeChatId: string | null;
  /**
   * Разовая демо-переписка. Вызывается экраном чата, а не сидом стора:
   * партнёры у сохранённого склада свои, и заготовленные при сборке ленты
   * ссылались бы на чужие id — пустой чат с непрочитанными сообщениями.
   */
  seedChatsOnce: () => void;
  openChat: (partnerId: string) => void;
  /** Отправить сообщение от лица текущей роли. Пустые строки игнорируются. */
  sendChatMessage: (partnerId: string, text: string, replyTo?: string, topic?: ChatTopic) => void;
  /** Поправить своё сообщение. Чужое и удалённое не правятся. */
  editChatMessage: (partnerId: string, messageId: string, text: string) => void;
  /** Удалить своё сообщение: текст стирается, пометка остаётся в ленте. */
  deleteChatMessage: (partnerId: string, messageId: string) => void;
  /**
   * Ответ собеседника в демо. Бэкенда нет и второго человека за экраном тоже:
   * без этого чат в прототипе не покажет ни одного входящего сообщения, а
   * значит, и уведомления о нём. Вызывается по таймеру после отправки —
   * см. `useChatDemoReply`, там же оговорено, что это только для демо.
   */
  receiveDemoReply: (partnerId: string) => void;
  /** Отметить входящие прочитанными — это и снимает счётчик в рельсе. */
  markChatRead: (partnerId: string) => void;
}

// --- Персонал склада ----------------------------------------------------------

export interface LabelsSlice {
  /** Сохранённые шаблоны наклеек (п.6). */
  labelTemplates: LabelTemplate[];
  /**
   * Сохранить шаблон: с `id` — перезаписать существующий, без него — создать
   * новый. Возвращает id, чтобы экран сразу выбрал сохранённый шаблон.
   */
  saveLabelTemplate: (tpl: Omit<LabelTemplate, "id" | "createdAt"> & { id?: string }) => string;
  removeLabelTemplate: (id: string) => void;
}

export interface IntegrationsSlice {
  /** Подключения к внешним системам: id интеграции → настройки (п.22). */
  integrations: Record<string, IntegrationConfig>;
  updateIntegration: (id: string, patch: IntegrationConfig) => void;
}

export interface StaffSlice {
  /**
   * Корректировки оплаты: удержания, премии, разовые надбавки. Вписывает
   * старший руками (`payExtras.ts`). Список всей компании, как журнал смен.
   */
  payAdjustments: PayAdjustment[];
  /** Добавить корректировку. Возвращает id. Сумма — целые рубли больше нуля. */
  addPayAdjustment: (input: Omit<PayAdjustment, "id" | "createdAt" | "by">) => string;
  removePayAdjustment: (id: string) => void;
  /** Добавить сотрудника активного склада. Возвращает id. */
  addStaffMember: (member: Omit<StaffMember, "id">) => string;
  /** Загрузка списка из файла — одной операцией, а не по одному человеку. */
  importStaff: (members: Omit<StaffMember, "id">[]) => void;
  updateStaffMember: (id: string, patch: Partial<Omit<StaffMember, "id">>) => void;
  removeStaffMember: (id: string) => void;
  /** «Отменить» после удаления: запись на прежнее место (бейдж выпускают заново). */
  restoreStaffMember: (member: StaffMember, index: number) => void;
  /** Контакты склада: телефон, email, ответственное лицо. */
  updateWarehouseContacts: (
    id: string,
    patch: Pick<Warehouse, "phone" | "email" | "contactPerson">,
  ) => void;
  /** Паспорт склада: режим работы, условия хранения, пожарная безопасность. */
  updateWarehouseSpec: (id: string, patch: Partial<WarehouseSpec>) => void;

  /** Ответственное лицо склада — карточка по шаблону сотрудника (п.24). */
  updateManager: (patch: Partial<StaffMember>) => void;
  /** Партнёры-продавцы склада (п.15). */
  addPartner: (partner: Omit<Partner, "id">) => string;
  updatePartner: (id: string, patch: Partial<Omit<Partner, "id">>) => void;
  removePartner: (id: string) => void;
  /** Вернуть удалённого партнёра на прежнее место (отмена из тоста). */
  restorePartner: (partner: Partner, index: number) => void;
}

/** Тариф, менеджер и резервные копии (обещания тарифов на сайте). */
export interface SubscriptionSlice {
  subscription: Subscription;
  /** Сменить тариф. Сегодня — переключатель в профиле, завтра — биллинг. */
  setTariff: (tariff: TariffId) => void;
  /** Тариф и функции, как их назначил Уклад (сервер, `GET /company/features`). */
  setPlanFeatures: (
    tariff: TariffId,
    features: TariffFeatures,
    warehouseLimit?: number | null,
  ) => void;
  updateBackupSettings: (patch: Partial<BackupSettings>) => void;
  /** Архив скачан: сбрасывает напоминание. */
  markBackupDone: (at: number) => void;
}

// --- Рабочее место и смена сотрудника -----------------------------------------

export interface WorkstationSlice {
  /** Устройства склада: компьютеры и ТСД у рабочих мест. */
  devices: Device[];
  /**
   * К какому устройству привязан этот браузер. На сервере это кука с ключом
   * устройства, а не поле данных склада: здесь оно живёт рядом лишь в демо.
   */
  thisDeviceId: string | null;
  /** Завести устройство и привязать к нему этот браузер. */
  addDevice: (name: string, station: WorkstationKind) => Device;
  /** Отключить устройство: на нём больше никто не войдёт. */
  revokeDevice: (id: string) => void;
  /** Убрать из списка уже отключённое устройство; живое не трогает. */
  forgetDevice: (id: string) => void;
  /** Отвязать этот браузер — только по бейджу руководителя, иначе null. */
  unbindThisDevice: (managerBadge: string) => boolean;
  /** То же по сотруднику, которого назвал сервер по бейджу. */
  unbindAs: (staffId: string) => boolean;
  /**
   * Журнал сотрудников: отметки смены, сканы и упаковки (узел cab-staff-log).
   * Время упаковки каждой штуки по сотруднику — это контроль выработки, то есть
   * персональные данные работника. На сервере: срок хранения (например, 12
   * месяцев), доступ только у самого сотрудника и руководителя, а склад
   * предупреждает сотрудников, что журнал ведётся.
   */
  staffEvents: StaffEvent[];
  /** Кто вошёл по бейджу на этом экране. Один на устройство — экран общий. */
  stationSession: StationSession | null;
  /**
   * Вход по скану бейджа. Возвращает id сотрудника или null, если бейдж не
   * принадлежит никому из персонала активного склада.
   */
  badgeLogin: (code: string, station: WorkstationKind) => string | null;
  /** Открыть вход за сотрудника, которого назвал сервер по бейджу; чужой — null. */
  openStation: (
    staffId: string,
    station: WorkstationKind,
    permissions?: string[] | null,
  ) => string | null;
  stationLogout: () => void;
  /**
   * Вход перехвачен (миграция 049): этот же бейдж отсканировали за другим
   * столом, сервер снял сотрудника отсюда. Стол выходит и говорит, где он
   * теперь. Только на этом экране: в снимок не идёт, гаснет при новом входе.
   */
  stationTaken: { at: number; by: string | null } | null;
  /**
   * Остановка сортировки или погрузки после повторного скана: снимает только
   * бейдж старшего. Хранится на устройстве — раньше её снимала перезагрузка
   * страницы (обход столов 15.11), а выход и новый вход тоже не снимают.
   */
  stationLock: { station: "sort" | "ship"; code: string } | null;
  setStationLock: (lock: { station: "sort" | "ship"; code: string } | null) => void;
  stationTakenOver: (notice: { at: number; by: string | null }) => void;
  /**
   * Заявки на смену процесса (`switchRepository`): в демо — все заявки
   * склада, их видит кабинет в той же вкладке. В снимок не идут.
   */
  switchRequests: SwitchRequest[];
  /** Своя заявка этого стола, ждущая решения старшего. */
  pendingSwitch: { id: string; station: WorkstationKind } | null;
  /**
   * Отметка смены вошедшего сотрудника. Недопустимый переход (перерыв без
   * смены) игнорируется и возвращает false — кнопки меню и так его не дают.
   */
  markShift: (type: ShiftMark, reason?: IdleReason) => boolean;
  /**
   * Отменить последнюю отметку смены вошедшего сотрудника, если ей меньше
   * `MARK_UNDO_MS`. Случайное касание не оставляет следа в журнале.
   */
  undoShiftMark: () => boolean;
  /** Расписание перерывов склада, его задаёт руководитель. */
  breakPolicy: BreakPolicy;
  setBreakPolicy: (patch: Partial<BreakPolicy>) => void;
  /** Открытая упаковка тары. Одна на устройство, как и вход по бейджу. */
  packSession: PackSession | null;
  /**
   * Начать тару: скан тары с товаром и короба отгрузки. Возвращает ключ ошибки
   * или null при успехе.
   */
  packStart: (sourceCode: string, targetCode?: string) => MsgKey | null;
  /** Скан товара: этикетка единицы появляется сама, брак и лишнее — в отказы. */
  packScanItem: (code: string) => ItemScan;
  /**
   * Заказ в двух тарах: пересыпать тару `fromCode` в тару на столе
   * (`toteMerge.ts`). Ответ — id события журнала или причина отказа.
   */
  packMergeTote: (fromCode: string) => { id: string; fromId: string } | { problem: MergeProblem };
  /**
   * Действие старшего: переложить тару `fromCode` в `toCode` целиком, с её
   * заявками (`toteMerge.ts`). Ответ — id события и тар или причина отказа.
   */
  seniorMoveTote: (
    fromCode: string,
    toCode: string,
  ) => { id: string; fromId: string; toId: string } | { problem: MoveProblem };
  /** Скан наклеенной этикетки. false — это не та этикетка, которую ждём. */
  packScanLabel: (code: string) => boolean;
  /**
   * Отменить последнюю штуку сессии упаковки, пока тара не закрыта: штука
   * снова в таре, её этикетка (и этикетка заказа, если заказ был собран)
   * не в счёт — в журнал ложится `pack_undo`. `false` — отменять нечего.
   */
  packUndoLast: () => boolean;
  /** Отсканированная, но ещё не упакованная штука оказалась браком. */
  packRejectPending: () => void;
  /** Не та этикетка на упаковке — в счётчик ошибок сессии; товар не двигается. */
  packLabelMistake: (code: string) => void;
  /**
   * Этикетку штуки напечатали ещё раз. Без подтверждения (Кирилл 14.11), но
   * в журнал сотрудника: старший видит, кто и что перепечатывал.
   */
  packLogReprint: (code: string) => void;
  /**
   * Закрыть тару: ушедшее — в короб отгрузки, закрытые заказы — упакованы.
   * Возвращает факты закрытия — для операции стола на сервере.
   */
  packFinish: () => PackDoneFacts[] | null;
  /** Демо: тара из собранных заказов — пока сборка не пишет, что положила в тару. */
  prepareDemoTote: () => string | null;
}

/** Складские документы: правки черновиков и подтверждение старшим. */
export interface DocsSlice {
  docRecords: DocRecord[];
  /** Правка черновика. false — документ уже подтверждён или операции нет. */
  saveDocDraft: (kind: DocRecord["kind"], sourceId: string, edits: DocEdits) => boolean;
  confirmDoc: (
    kind: DocRecord["kind"],
    sourceId: string,
    staffId: string,
  ) => "ok" | "notSenior" | "locked" | "missing";
  /**
   * Кто из персонала вправе решать по товару и подписывать документы — по
   * ролям на сервере (`goods.decide`, миграция 024). `null` — не загружено
   * или демо без сервера: тогда решает должность (`isSenior`). Не сохраняется.
   */
  deskDeciders: string[] | null;
  setDeskDeciders: (ids: string[] | null) => void;
  /** Какой документ открыть на экране «Документы» — переход из задания или приёмки. */
  docFocus: { kind: DocRecord["kind"] | "pick"; sourceId: string } | null;
  openDoc: (kind: DocRecord["kind"] | "pick", sourceId: string) => void;
  clearDocFocus: () => void;
}

export interface DisputesSlice {
  /** Спорное по складу: недостачи и ошибки скана, ждущие решения старшего. */
  disputes: Dispute[];
  /**
   * Ответы продавцов на акты приёмки. Не сохраняются: на сервере это таблица
   * (`receivingAnswersRepository`), в демо — до перезагрузки, как заявки на
   * смену процесса.
   */
  receivingAnswers: ReceivingAnswer[];
  /**
   * Завести спорное. Такое же открытое (тот же вид, тара и товар) не
   * дублируется — растёт количество: десять раз пикнули лишнее, а находка одна.
   */
  raiseDispute: (input: {
    kind: DisputeKind;
    boxId?: string;
    toteCode?: string;
    productId?: string;
    qty?: number;
    raisedBy: string;
  }) => string;
  /** Решить. Уже решённое не трогаем: первое решение остаётся. */
  /**
   * `request` — только попросить списать: решит начальник (`writeOffRequest`);
   * `to` — тара, в которую перекладывают («moved»).
   */
  resolveDispute: (
    id: string,
    resolution: DisputeResolution,
    by: string,
    note?: string,
    opts?: { request?: boolean; to?: string },
  ) => boolean;
  /**
   * Инвентаризация: записать пересчёт тары. Ставит отметку «считали» и заводит
   * спорное по каждому расхождению; остатки не трогает. Возвращает расхождения
   * или причину отказа (`CountProblem`).
   */
  countBox: (input: CountInput) => { diffs: CountDiff[] } | { problem: CountProblem };
  /**
   * Пересчёт ячейки без тары: «пусто» (`found: 0`) или излишек на свободную
   * тару, поставленную в ячейку (`planCellCount`).
   */
  countCell: (input: CellCountInput) => { found: number } | { problem: CellCountProblem };
}

export interface OperationsSlice {
  /** Задания на операции склада: маркировка, упаковка, возвраты… */
  tasks: WarehouseTask[];
  /** Какие операции склад оказывает и почём. */
  serviceSettings: ServiceSettings;
  /**
   * Счета продавцам (миграция 080). Не сохраняются: на сервере это таблица
   * (`sellerInvoicesRepository`), в демо — до перезагрузки, как ответы на акты.
   */
  sellerInvoices: SellerInvoice[];
  /** Завести задание. Возвращает id. */
  createTask: (
    task: Pick<WarehouseTask, "kind" | "qty" | "partnerId" | "staffId" | "note">,
  ) => string;
  /**
   * Перевести задание в статус. Время начала и закрытия ставит срез: дата
   * закрытия — это дата услуги в счёте, и подставлять её руками нельзя.
   */
  setTaskStatus: (id: string, status: TaskStatus) => void;
  /** Записать работу целиком — отметку стола «взял» / «сделал» (`workTasks.ts`). */
  putTask: (task: WarehouseTask) => void;
  updateTask: (
    id: string,
    patch: Partial<Pick<WarehouseTask, "qty" | "staffId" | "partnerId" | "note">>,
  ) => void;
  setServiceEnabled: (kind: ServiceKind, on: boolean) => void;
  /** Приёмка в два этапа — режим склада. */
  setTwoStageReceiving: (on: boolean) => void;
  /** Цена за единицу; `null` стирает цену. */
  setServicePrice: (kind: ServiceKind, price: number | null) => void;
  /**
   * Сохранить услугу: название (пустое — подпись по умолчанию), описание,
   * цена и за что платят. Прошлые отчёты не меняются: цена и единица —
   * с этой минуты. У услуг, что считает система, единица своя и не меняется.
   */
  updateService: (
    kind: ServiceKind,
    patch: { name?: string; note?: string; unit?: ServiceUnit; price?: number | null },
  ) => void;
  /** Своя услуга склада. Возвращает её вид (`custom:…`). */
  addCustomService: (input: {
    name: string;
    unit: ServiceUnit;
    price?: number | null;
    note?: string;
  }) => CustomServiceKind;
  /**
   * Убрать свою услугу из каталога. Задания по ней остаются в истории — счёт
   * за прошлый месяц не должен меняться от того, что услугу больше не продают.
   */
  removeCustomService: (kind: CustomServiceKind) => void;
  /** Вернуть удалённую свою услугу (отмена из тоста). */
  restoreCustomService: (service: CustomService) => void;
}

export type EditorState = AccountSlice &
  SubscriptionSlice &
  WorkstationSlice &
  OperationsSlice &
  DisputesSlice &
  DocsSlice &
  SessionSlice &
  ChatSlice &
  IntegrationsSlice &
  LabelsSlice &
  FulfillmentSlice &
  RequestsSlice &
  StaffSlice &
  FloorsSlice &
  CatalogSlice &
  PlacementSlice &
  ModulesSlice &
  ShelvesSlice &
  RowsSlice &
  ViewSlice &
  PrintSlice &
  OnboardingSlice &
  HistorySlice;
