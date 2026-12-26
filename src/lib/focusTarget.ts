/**
 * Подсветка элемента после перехода по ссылке (Кирилл 29.11): экран говорит
 * «откройте подключение Ozon», человек жмёт — и на новом экране сразу видно,
 * куда смотреть. Элемент помечается `data-focus-id`, ссылка после перехода
 * зовёт `focusAfterNav(id)`: элемент прокручивается в середину экрана и на
 * пару секунд получает кольцо `focus-flash` (index.css). Экран может грузиться
 * лениво, поэтому элемент ищем до 3 секунд; не нашёлся — молча ничего.
 */
const WAIT_MS = 3000;
const FLASH_MS = 1800;

export function focusAfterNav(id: string): void {
  if (typeof window === "undefined") return;
  const started = Date.now();
  const tick = () => {
    const el = document.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(id)}"]`);
    if (!el) {
      if (Date.now() - started < WAIT_MS) requestAnimationFrame(tick);
      return;
    }
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
    el.classList.remove("focus-flash");
    // Перезапуск анимации, если ссылку нажали второй раз подряд.
    void el.offsetWidth;
    el.classList.add("focus-flash");
    window.setTimeout(() => el.classList.remove("focus-flash"), FLASH_MS);
  };
  requestAnimationFrame(tick);
}
