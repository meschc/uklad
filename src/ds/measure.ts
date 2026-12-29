import { useLayoutEffect, useRef, useState } from "react";

/**
 * Значение, снятое с нарисованного элемента: высота кнопки, радиус, кегль.
 * Подписи шкал не набраны руками, поэтому не расходятся с кодом. Пересчёт — при
 * смене ширины: на телефоне контролы выше.
 */
export function useMeasured<T extends HTMLElement>(read: (el: T) => string) {
  const ref = useRef<T>(null);
  const [value, setValue] = useState("");
  useLayoutEffect(() => {
    const measure = () => ref.current && setValue(read(ref.current));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });
  return [ref, value] as const;
}

export const px = (v: string) => `${Math.round(parseFloat(v))} px`;
