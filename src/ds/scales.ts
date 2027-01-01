/**
 * Ступени шкал из `tailwind.config.js`. Класс пишется целиком: Tailwind ищет
 * имена текстом. Полноту списка держит `ds.test.ts`, а сами значения страница
 * снимает с нарисованных элементов.
 */
export const FONT_SIZES: [className: string, use: string][] = [
  ["text-6xl", "Первый экран сайта"],
  ["text-5xl", "Заголовок раздела сайта"],
  ["text-4xl", "Крупная цифра"],
  ["text-3xl", "Заголовок страницы сайта"],
  ["text-2xl", "Заголовок экрана"],
  ["text-xl", "Число в сводке"],
  ["text-lg", "Заголовок блока"],
  ["text-base", "Текст сайта, поля на телефоне"],
  ["text-sm", "Основной текст кабинета"],
  ["text-xs", "Подписи, шапка таблицы"],
  ["text-2xs", "Метка в плотной строке"],
];

export const RADII: [className: string, use: string][] = [
  ["rounded", "Флажок"],
  ["rounded-sm", "Мелкая вставка"],
  ["rounded-md", "Поле"],
  ["rounded-lg", "Переключатель, уведомление"],
  ["rounded-xl", "Карточка"],
  ["rounded-2xl", "Окно экрана"],
  ["rounded-full", "Кнопка, статус"],
];

export const DURATIONS: [className: string, use: string][] = [
  ["duration-fast", "Нажатие и наведение"],
  ["duration-base", "Раскрытие, смена вкладки"],
  ["duration-slow", "Панель справа, смена числа"],
];
