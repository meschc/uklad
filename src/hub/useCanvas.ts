import { useCallback, useEffect, useRef, useState, type PointerEvent as Press } from "react";

const ZMIN = 0.2;
const ZMAX = 2.2;
export type View = { x: number; y: number; k: number };

/**
 * Свободный холст: тянуть — сдвиг, колесо — сдвиг, Ctrl/⌘ + колесо или щипок
 * тачпада — масштаб к курсору. Клик по узлу не считается перетаскиванием.
 */
export function useCanvas() {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [grabbing, setGrabbing] = useState(false);

  const zoomAt = useCallback((f: number, px: number, py: number) => {
    setView((v) => {
      const k = Math.min(ZMAX, Math.max(ZMIN, v.k * f));
      return { k, x: px - (px - v.x) * (k / v.k), y: py - (py - v.y) * (k / v.k) };
    });
  }, []);
  const zoomBy = (f: number) =>
    zoomAt(f, (box.current?.clientWidth ?? 0) / 2, (box.current?.clientHeight ?? 0) / 2);
  const shift = useCallback(
    (dx: number, dy: number) => setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })),
    [],
  );
  /** Вписать карту, «Уклад» — по центру; не влезла по высоте — видна середина. */
  const fit = useCallback((l: { left: number; right: number; top: number; bottom: number }) => {
    const el = box.current;
    if (!el) return;
    const { clientWidth: w, clientHeight: h } = el;
    const tall = l.bottom - l.top;
    const k = Math.min(1, Math.max(0.5, Math.min(w / 2 / Math.max(-l.left, l.right), h / tall)));
    setView({ k, x: w / 2, y: tall * k > h ? h / 2 : (h - (l.top + l.bottom) * k) / 2 });
  }, []);
  /** Вписать прямоугольник. `min` — мельче не делаем: длинная схема видна с начала. */
  const fitBox = useCallback((b: { x: number; y: number; w: number; h: number }, min = ZMIN) => {
    const el = box.current;
    if (!el) return;
    const { clientWidth: w, clientHeight: h } = el;
    const k = Math.min(1, Math.max(min, Math.min(w / b.w, h / b.h)));
    const x = b.w * k > w ? 0 : (w - b.w * k) / 2;
    const y = b.h * k > h ? 0 : (h - b.h * k) / 2;
    setView({ k, x: x - b.x * k, y: y - b.y * k });
  }, []);
  /** Точка за краем окна — подвести к ней; видимую не трогаем. */
  const reveal = useCallback((x: number, y: number) => {
    const el = box.current;
    if (!el) return;
    const { clientWidth: w, clientHeight: h } = el;
    setView((v) => {
      const px = v.x + x * v.k;
      const py = v.y + y * v.k;
      if (px > 40 && px < w - 40 && py > 40 && py < h - 40) return v;
      // Справа поверх карты открывается панель узла, поэтому ставим левее центра.
      return { ...v, x: w / 3 - x * v.k, y: h / 2 - y * v.k };
    });
  }, []);

  /** Сдвинуть холст ровно настолько, чтобы прямоугольник стал виден. */
  const bring = useCallback((b: { x: number; y: number; w: number; h: number }) => {
    const el = box.current;
    if (!el) return;
    setView((v) => {
      const into = (from: number, size: number, room: number, now: number) => {
        const [a, z] = [now + from * v.k, now + (from + size) * v.k];
        // Не влезает целиком — важнее начало.
        if (z > room - 24) now -= Math.min(z - room + 24, a - 24);
        return a < 24 ? now + 24 - a : now;
      };
      return {
        ...v,
        x: into(b.x, b.w, el.clientWidth, v.x),
        y: into(b.y, b.h, el.clientHeight - 48, v.y),
      };
    });
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let last: { x: number; y: number } | null = null;
    let moved = 0;
    const down = (e: PointerEvent) => {
      // Карточку, которую тянут саму (`data-grab`), и кнопки поверх холст не ведёт.
      if (e.button !== 0 || (e.target as Element).closest("[data-grab]")) return;
      last = { x: e.clientX, y: e.clientY };
      moved = 0;
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved < 5) return;
      setGrabbing(true);
      shift(dx, dy);
    };
    const up = () => {
      last = null;
      setGrabbing(false);
    };
    const click = (e: MouseEvent) => {
      if (moved < 5) return;
      e.stopPropagation();
      e.preventDefault();
      moved = 0;
    };
    const wheel = (e: WheelEvent) => {
      // Список внутри карточки листается сам.
      if (!e.ctrlKey && !e.metaKey && (e.target as Element).closest("[data-scroll]")) return;
      e.preventDefault();
      if (!e.ctrlKey && !e.metaKey) return shift(-e.deltaX, -e.deltaY);
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("pointerdown", down);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    el.addEventListener("click", click, true);
    // React вешает wheel пассивно, а страницу надо удержать от прокрутки.
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      el.removeEventListener("click", click, true);
      el.removeEventListener("wheel", wheel);
    };
  }, [shift, zoomAt]);

  return { box, view, grabbing, zoomBy, shift, fit, fitBox, reveal, bring };
}

/** Точки на фоне: знак, что холст двигается. Едут и растут вместе с ним. */
export const dots = ({ x, y, k }: View) => ({
  backgroundImage: "radial-gradient(hsl(var(--foreground) / 0.13) 1px, transparent 1.4px)",
  backgroundSize: `${24 * k}px ${24 * k}px`,
  backgroundPosition: `${x}px ${y}px`,
});

/**
 * Карточку на холсте тянут мышью. Сдвиг меньше 4 px — это клик: тогда
 * `isClick()` отвечает «да».
 */
export function useDrag(o: {
  at: [number, number];
  zoom: number;
  onMove: (to: [number, number]) => void;
  onDrop?: () => void;
}) {
  const grab = useRef<{ x: number; y: number; at: [number, number]; far: boolean } | null>(null);
  const wasMoved = useRef(false);
  const snap = (n: number) => Math.round(n / 8) * 8;
  return {
    isClick: () => !wasMoved.current,
    handlers: {
      onPointerDown: (e: Press<Element>) => {
        if (e.button !== 0) return;
        grab.current = { x: e.clientX, y: e.clientY, at: o.at, far: false };
        wasMoved.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: Press<Element>) => {
        const g = grab.current;
        if (!g) return;
        const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
        if (!g.far && Math.hypot(dx, dy) < 4) return;
        g.far = true;
        o.onMove([snap(g.at[0] + dx / o.zoom), snap(g.at[1] + dy / o.zoom)]);
      },
      onPointerUp: () => {
        wasMoved.current = !!grab.current?.far;
        grab.current = null;
        if (wasMoved.current) o.onDrop?.();
      },
      onPointerCancel: () => {
        grab.current = null;
      },
    },
  };
}
