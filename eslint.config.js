// Линтер. До этого `npm run lint` запускал только `tsc --noEmit` — проверку
// типов, а не линт, и четыре комментария `eslint-disable-line` по коду ничего
// не отключали, потому что отключать было нечего.
//
// Здесь намеренно нет правил, которые уже делает компилятор: неиспользуемые
// переменные и параметры ловит `noUnusedLocals`/`noUnusedParameters` в
// tsconfig, проваленные case — `noFallthroughCasesInSwitch`. Дублировать их
// линтером значит получать одну ошибку дважды.
//
// Форматирование линтер тоже не трогает: этим занят Prettier, а
// `eslint-config-prettier` в конце списка гасит все правила, которые могли бы
// с ним спорить.
//
// Версия ESLint — 9, не 10: `eslint-plugin-jsx-a11y` десятую ещё не
// поддерживает (в его peerDependencies потолок `^9`), а проверки доступности
// для сайта с формами и картой нужнее, чем свежий мажор.
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import jsxA11y from "eslint-plugin-jsx-a11y";
import prettier from "eslint-config-prettier";

// Классы палитры Tailwind, которые обходят токены темы: `text-emerald-600`,
// `bg-sky-500/15` и т. п. Цвет по роли — токены `success`, `warning`,
// `primary`, `destructive` из src/index.css; так тёмная тема чинится в одном
// месте, а не `dark:`-парой на каждом экране.
const PALETTE =
  "/\\b(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|accent)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-[0-9]/";

const DS_RULES = [
  {
    // «Разнести Уклад» 25.12, п. 4: дата по настройке браузера — «12/26/2026»
    // рядом с «25.12» и так же на напечатанной накладной.
    selector:
      "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/][arguments.length=0], CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/][arguments.0.property.name='lang'], CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/][arguments.0.name='lang']",
    message:
      "Дата или число без языка интерфейса (или с голым t.lang — «en» даёт американский порядок). Язык — dateLocale(t.lang) из @/lib/dateLocale.",
  },
  {
    selector: `Literal[value=${PALETTE}], TemplateElement[value.raw=${PALETTE}]`,
    message:
      "Цвет палитры Tailwind мимо токенов. Берите токен по роли: primary, success, warning, destructive, muted-foreground (src/index.css).",
  },
  {
    // Ошибки форм (Кирилл 13 ноя: «рядом с полем должно быть отображение
    // ошибки, это общее правило»): один вид на весь Уклад.
    selector:
      "JSXAttribute[name.name='className'] Literal[value=/(^|\\s)text-(xs|sm)(\\s+leading-\\S+)?\\s+text-destructive(\\s|$)/]",
    message:
      "Свой текст ошибки. Ошибка поля — FieldError (или Field error=…), отказ формы — FormError из ui/field.",
  },
  {
    selector: "Literal[value=/\\bbg-muted p-0\\.5\\b/]",
    message: "Свой набор кнопок-табов. Переключатель — только ui/segmented.",
  },
  {
    // Пределы чисел (Кирилл 12 ноя: «уже не в первый раз»): числовое
    // поле без предела принимает 34223413242134 камер. Предел — из
    // lib/numberLimits (`max={LIMITS.small.max}`) или явный `max`.
    selector:
      'JSXOpeningElement[name.name=/^(input|Input)$/]:has(JSXAttribute[name.name="type"][value.value="number"]):not(:has(JSXAttribute[name.name="max"])):not(:has(JSXSpreadAttribute))',
    message: "Числовое поле без предела. Добавьте max={LIMITS.…max} из lib/numberLimits.",
  },
  {
    selector:
      'JSXOpeningElement[name.name=/^(input|Input)$/]:has(JSXAttribute[name.name="inputMode"][value.value=/^(numeric|decimal)$/]):not(:has(JSXAttribute[name.name=/^(max|maxLength)$/])):not(:has(JSXSpreadAttribute))',
    message: "Числовое текстовое поле без maxLength. Возьмите digitsFor(…) из lib/numberLimits.",
  },
  {
    selector:
      'JSXOpeningElement[name.name=/^(input|Input)$/]:matches(:has(JSXAttribute[name.name=/^(type|inputMode)$/][value.value="tel"]), :has(CallExpression[callee.name="formatPhone"])):not(:has(JSXAttribute[name.name="maxLength"]))',
    message: "Телефон без maxLength. Возьмите PHONE_MAX_LENGTH из lib/phone.",
  },
  {
    selector: 'MemberExpression[object.name="localStorage"]',
    message:
      "localStorage напрямую. Настройки устройства — readLocal/writeLocal (lib/safeStorage), данные — через репозиторий.",
  },
  {
    // Кирилл 13 ноя: «почему до сих пор нет элемента дропдауна».
    // Витрина (src/site) на паузе и свои списки пока держит.
    selector: 'JSXOpeningElement[name.name="select"]',
    message:
      "Системный <select>. Выпадающий список — ui/select (<Select>): те же value, <option> и onChange.",
  },
];

export default tseslint.config(
  {
    // Собранное, отчёты и зависимости линтеру показывать незачем.
    ignores: [
      "dist/**",
      "dist-ssr/**",
      "dist-app/**",
      "dist-e2e-server/**",
      "coverage/**",
      "node_modules/**",
      "test-results/**",
      "playwright-report/**",
      "refs/**",
      "docs/**",
      // Расчёт услуг для сервера — собирается из src/lib/billing.ts.
      "server/api/src/generated/**",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
      "jsx-a11y": jsxA11y,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,

      // Экспорт не-компонента рядом с компонентом ломает горячую замену:
      // правится Vite целым модулем, и состояние экрана слетает. Предупреждение,
      // не ошибка — в паре мест это осознанно.
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],

      // Неиспользуемое ловит компилятор — здесь выключаем, чтобы не получать
      // одну и ту же ошибку от двух инструментов.
      "@typescript-eslint/no-unused-vars": "off",
      "no-unused-vars": "off",

      // `any` в проекте нет ни разу, и правило стоит ошибкой, чтобы так и
      // осталось: это первое, что появляется при спешке.
      "@typescript-eslint/no-explicit-any": "error",

      // Пустой catch — самый частый способ проглотить ошибку молча. Пустой
      // блок в других местах (заглушка в switch) допускаем.
      "no-empty": ["error", { allowEmptyCatch: false }],

      // Осталось от отладки — в собранный код попадать не должно.
      // `console.warn` и `console.error` разрешены: ими пользуются проверки
      // формы данных в src/lib/data.
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },

  {
    // Скрипты сборки и конфиги живут в Node и печатают в консоль по делу.
    files: ["scripts/**/*.mjs", "*.config.{js,ts}", "e2e/**/*.ts"],
    languageOptions: { globals: globals.node },
    rules: { "no-console": "off" },
  },

  {
    // Дизайн-система (ADR 0007) — правилами, а не памятью: нарушение
    // ловится сразу в редакторе и на коммите, а не через неделю на ревью.
    files: ["src/components/**/*.{ts,tsx}", "src/site/**/*.{ts,tsx}"],
    ignores: [
      "src/components/ui/**",
      "**/__tests__/**",
      // Бумага: лист A4 и ярлык печатаются чёрным по белому в любой теме,
      // им нужны постоянные серые, а не токены, которые темнеют вместе с темой.
      "src/components/fulfillment/DocumentSheet.tsx",
      "src/components/fulfillment/InventorySheet.tsx",
      "src/components/fulfillment/InvoiceSheet.tsx",
      "src/components/fulfillment/LabelCard.tsx",
      "src/components/table/Code128Svg.tsx",
    ],
    rules: {
      "no-restricted-syntax": ["error", ...DS_RULES],
    },
  },

  {
    // Одна таблица на весь кабинет (Кирилл 27.11: «все таблицы один элемент
    // имеют, разные конфигурации»): экран собирает таблицу из ui/table, а не
    // пишет свой <table>. Витрина (src/site) на паузе и свои таблицы пока
    // держит. Бумажные формы печатаются чёрным по белому — свой вид.
    files: ["src/components/**/*.tsx"],
    ignores: [
      "src/components/ui/**",
      "**/__tests__/**",
      "src/components/fulfillment/DocumentSheet.tsx",
      "src/components/fulfillment/InventorySheet.tsx",
      "src/components/fulfillment/InvoiceSheet.tsx",
      "src/components/fulfillment/ReportExport.tsx",
      "src/components/fulfillment/LabelCard.tsx",
      "src/components/table/Code128Svg.tsx",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...DS_RULES,
        {
          selector: "JSXOpeningElement[name.name=/^(table|thead|th|tr|td)$/]",
          message:
            "Своя таблица. Таблица кабинета — ui/table: <Table>, <TableHeader>, <Th>, <Tr>, <Td> (размер, ширина, перенос — пропсами).",
        },
        {
          // Кирилл 28.11: «почему у нас для таблицы разные классы». Экран
          // говорит, что в ячейке (num, mono, muted, strong, width, stack),
          // вид решает таблица.
          selector:
            "JSXOpeningElement[name.name=/^(Td|Th|Tr|SortTh)$/] > JSXAttribute[name.name='className']",
          message:
            "Свой класс у ячейки. Вид ячейки — настройками Td/Th/Tr: num, mono, muted, strong, width, stack, desktop, top, dim.",
        },
      ],
    },
  },

  prettier,
);
