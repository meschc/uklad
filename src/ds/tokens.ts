/**
 * Токены из `src/index.css` для страницы дизайн-системы. Список имён читается
 * из самого файла стилей, поэтому новый токен появится на странице без правок
 * здесь; роль ему дописывают в `ROLES`, иначе падает `ds.test.ts`.
 */

export interface Token {
  name: string;
  /** Как записан в `:root`: тройка HSL, `hsl(…)` или ссылка на другой токен. */
  raw: string;
}

/** Объявления `--имя: значение;` блока, который открывает `opener`. */
export function readTokens(css: string, opener = ":root {"): Token[] {
  const from = css.indexOf(opener);
  if (from < 0) return [];
  const body = css.slice(from + opener.length, css.indexOf("\n  }", from));
  const clean = body.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => ({
    name: m[1],
    raw: m[2].replace(/\s+/g, " ").trim(),
  }));
}

/** Цвет токена для `background`: готовый `hsl(…)` берётся как есть. */
export const tokenColor = ({ name, raw }: Token): string =>
  raw.startsWith("hsl(") ? `var(--${name})` : `hsl(var(--${name}))`;

/** `rgb(37, 99, 235)` из браузера → `#2563EB`, прозрачность — процентом. */
export function toHex(rgb: string): string {
  const n = rgb.match(/[\d.]+/g)?.map(Number);
  if (!n || n.length < 3) return rgb;
  const hex = n
    .slice(0, 3)
    .map((v) => Math.round(v).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return n[3] != null && n[3] < 1 ? `#${hex} · ${Math.round(n[3] * 100)}%` : `#${hex}`;
}

/** Не цвета: показаны в своих разделах — «Шрифт» и «Скругления». */
export const NOT_COLORS = ["font-mono", "radius"];

/** Группы на странице и роль каждого токена. */
export const ROLES: { id: string; tokens: Record<string, string> }[] = [
  {
    id: "color-roles",
    tokens: {
      primary: "Главное действие, активный пункт, выделение",
      "primary-text": "Синий текст: в тёмной теме светлее заливки",
      "primary-foreground": "Текст на синей заливке",
      success: "Готово, принято, сошлось",
      warning: "Требует внимания. Только то, где надо что-то сделать",
      "warning-fill": "Заливка кнопки «Брак» и плашек",
      "warning-ink": "Текст на жёлтой плашке",
      "warning-foreground": "Текст на сплошной жёлтой кнопке",
      destructive: "Удалить, отменить, ошибка",
      "destructive-text": "Красный текст: в тёмной теме светлее заливки",
      "destructive-foreground": "Текст на красной заливке",
    },
  },
  {
    id: "color-surfaces",
    tokens: {
      background: "Фон экрана",
      foreground: "Основной текст",
      card: "Карточка, панель",
      "card-foreground": "Текст в карточке",
      popover: "Меню, уведомление",
      "popover-foreground": "Текст в меню",
      muted: "Приглушённый фон, переключатель",
      "muted-foreground": "Подписи и второстепенный текст",
      secondary: "Тихая кнопка",
      "secondary-foreground": "Текст тихой кнопки",
      accent: "Пункт списка под курсором",
      "accent-foreground": "Текст пункта под курсором",
    },
  },
  {
    id: "color-lines",
    tokens: {
      border: "Рамка карточки, линия таблицы",
      input: "Рамка поля",
      ring: "Кольцо фокуса",
      hairline: "Самая тихая линия",
      frame: "Рамка картинки и превью",
      stroke: "Контур действия",
      "stroke-hover": "Контур под курсором",
      wash: "Подсветка на сером поле",
    },
  },
  {
    id: "color-shell",
    tokens: {
      shell: "Поле вокруг окна экрана",
      menu: "Фон меню",
      "menu-foreground": "Пункт меню",
      "menu-muted": "Подпись в меню",
      "menu-hover": "Пункт меню под курсором",
      "menu-border": "Линия в меню",
    },
  },
  {
    id: "color-tags",
    tokens: {
      "tag-plan": "План склада",
      "tag-fulfillment": "Приёмка и отгрузка",
      "tag-staff": "Сотрудники",
      "tag-integrations": "Интеграции",
      "tag-market": "Витрина",
      "tag-platform": "Платформа",
      "tag-warehouses": "Запросы складов",
      "tag-sellers": "Запросы селлеров",
      "tag-bug": "Ошибки",
      "tag-ink": "Тёмный текст на светлой метке",
    },
  },
  {
    id: "color-plan",
    tokens: {
      "canvas-bg": "Холст плана",
      "grid-minor": "Мелкая сетка",
      "grid-major": "Крупная сетка",
      floor: "Пол и проход",
      "floor-edge": "Край пола",
      "m-section": "Секция стеллажа",
      "m-section-fg": "Подпись секции",
      "m-aisle": "Проход",
      "m-aisle-fg": "Подпись прохода",
      "m-stairs": "Лестница",
      "m-stairs-fg": "Подпись лестницы",
      "m-elevator": "Лифт",
      "m-elevator-fg": "Подпись лифта",
    },
  },
];
