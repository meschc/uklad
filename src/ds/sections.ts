/** Оглавление: порядок разделов на странице и в меню слева. */
export interface Section {
  id: string;
  title: string;
  items: { id: string; title: string }[];
}

export const SECTIONS: Section[] = [
  {
    id: "color",
    title: "Цвет",
    items: [
      { id: "color-roles", title: "Роли" },
      { id: "color-surfaces", title: "Поверхности и текст" },
      { id: "color-lines", title: "Линии и фокус" },
      { id: "color-shell", title: "Поле и меню" },
      { id: "color-tags", title: "Метки разделов" },
      { id: "color-plan", title: "План склада" },
    ],
  },
  {
    id: "base",
    title: "Основа",
    items: [
      { id: "type", title: "Шрифт" },
      { id: "sizes", title: "Высоты" },
      { id: "radius", title: "Скругления" },
      { id: "motion", title: "Движение" },
      { id: "icons", title: "Иконки" },
    ],
  },
  {
    id: "controls",
    title: "Кнопки и поля",
    items: [
      { id: "button", title: "Кнопка" },
      { id: "segmented", title: "Переключатель" },
      { id: "field", title: "Поле и ошибка" },
      { id: "select", title: "Список" },
      { id: "dates", title: "Дата и время" },
    ],
  },
  {
    id: "data",
    title: "Данные",
    items: [
      { id: "table", title: "Таблица" },
      { id: "card", title: "Карточка" },
      { id: "badge", title: "Статус" },
      { id: "number", title: "Число и аватар" },
    ],
  },
  {
    id: "messages",
    title: "Окна и сообщения",
    items: [
      { id: "dialog", title: "Панель справа" },
      { id: "toast", title: "Уведомление" },
      { id: "tooltip", title: "Подсказка" },
    ],
  },
  {
    id: "brand",
    title: "Знак",
    items: [
      { id: "logo", title: "Логотип" },
      { id: "icon", title: "Иконка" },
    ],
  },
  {
    id: "rules",
    title: "Правила",
    items: [
      { id: "rules-look", title: "Вид" },
      { id: "rules-risk", title: "Опасные действия" },
      { id: "rules-phone", title: "Телефон" },
    ],
  },
];
