import { useEffect, useRef, useState, type RefObject } from "react";
import { ScanLine } from "lucide-react";
import { useScannerInput } from "@/lib/useScannerInput";
import { fixKeyboardLayout } from "@/lib/emailTyping";
import { useT } from "@/lib/i18n";
import { noteTyped, typedByHand } from "@/lib/typedCodes";
import { SHIFT_CODE_PREFIX } from "@/lib/workstation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { eyebrow } from "@/components/ui/eyebrow";
import { CameraScanButton } from "./CameraScan";

/**
 * Поле скана. Физический HID-сканер «печатает» код прямо в сфокусированное
 * поле и жмёт Enter — поэтому основной путь тут обычный input. Глобальный
 * хук `useScannerInput` нужен для второго случая: фокус увели кликом по
 * кнопке, а кладовщик всё равно выстрелил сканером.
 *
 * Чтобы пути не сработали оба на одном скане, глобальный слушатель включён
 * только когда поле НЕ в фокусе — тогда путь ровно один и гасить повторы не
 * нужно. Фильтр по «такому же коду» здесь был бы вреден: на сборке один и тот
 * же артикул сканируют подряд, и каждая вторая единица просто терялась бы.
 */

/** Событие окна: отсканирован код отметки смены. */
export const SHIFT_SCAN_EVENT = "uklad:shift-scan";

/** Время последнего скана — по нему шапка стола видит, что сканер работает. */
/** Событие окна: в любое поле скана пришёл код. */
export const SCAN_EVENT = "uklad:scan";

export let lastScanAt: number | null = null;

export type ScanStatus = "idle" | "ok" | "warn" | "error";

export function ScanField({
  label,
  hint,
  placeholder,
  status = "idle",
  minLength,
  disabled,
  keepLayout = false,
  noTrace = false,
  autoFocus = true,
  actionLabel,
  onSubmit,
}: {
  label: string;
  hint?: string;
  placeholder?: string;
  status?: ScanStatus;
  minLength?: number;
  disabled?: boolean;
  /**
   * Не переводить раскладку при наборе: номер машины пишут кириллицей, и
   * «А123ВВ777» не должен стать «F123DD777» (обход столов 15.11).
   */
  keepLayout?: boolean;
  /**
   * Не помнить набранное руками для журнала: бейдж — секрет входа, а «Что
   * это?» ничего не меняет.
   */
  noTrace?: boolean;
  autoFocus?: boolean;
  /** Подпись кнопки: по умолчанию «Принять», у упаковки — своё действие. */
  actionLabel?: string;
  onSubmit: (code: string) => void;
}) {
  const t = useT();
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  // Новый ввод гасит прошлую ошибку: красная рамка держится до первой буквы.
  const [typing, setTyping] = useState(false);
  const shown: ScanStatus = typing ? "idle" : status;
  const inputRef = useRef<HTMLInputElement>(null);
  // Как код попал в поле: время нажатий и вставка из буфера.
  const strokes = useRef<number[]>([]);
  const pasted = useRef(false);

  const submit = (raw: string) => {
    const code = raw.trim();
    if (!code || disabled) return;
    lastScanAt = Date.now();
    window.dispatchEvent(new Event(SCAN_EVENT));
    setValue("");
    setTyping(false);
    // Код отметки смены не относится к шагу экрана: его ловит рабочее место.
    if (code.toUpperCase().startsWith(SHIFT_CODE_PREFIX)) {
      window.dispatchEvent(new CustomEvent(SHIFT_SCAN_EVENT, { detail: code }));
      return;
    }
    onSubmit(code);
  };

  /** Код из самого поля: набранный руками запоминаем для журнала. */
  const submitField = () => {
    const byHand = pasted.current || typedByHand(strokes.current);
    strokes.current = [];
    pasted.current = false;
    if (byHand && !noTrace && !disabled) noteTyped(value);
    submit(value);
  };

  useScannerInput({
    onScan: submit,
    // Пока фокус в поле, сканер и так печатает прямо в него — второй слушатель
    // только удваивал бы событие.
    enabled: !disabled && !focused,
    minLength,
  });

  // Возвращаем фокус в поле после каждого шага мастера: кладовщик работает
  // сканером, а не мышью — лишний клик по полю сбивает темп.
  useEffect(() => {
    if (autoFocus && !disabled) inputRef.current?.focus();
  }, [autoFocus, disabled, label]);

  useKeepFocus(inputRef, autoFocus && !disabled);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="scan-input" className={eyebrow()}>
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <ScanLine
            className={cn(
              "pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 transition-colors",
              shown === "ok"
                ? "text-success"
                : shown === "error"
                  ? "text-destructive"
                  : shown === "warn"
                    ? "text-warning"
                    : "text-muted-foreground",
            )}
          />
          {/* Роль textbox не лишняя: у type="search" своя роль, searchbox. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <input
            id="scan-input"
            ref={inputRef}
            data-scanner-target="1"
            enterKeyHint="done"
            value={value}
            disabled={disabled}
            // Менеджеры паролей (Пароли iCloud, 1Password) принимали поле скана
            // за логин и вешали подсказку поверх (разбор 27.11): поле поиска
            // они пропускают, `autocomplete="off"` одному Safari не указ.
            type="search"
            // По смыслу это ввод кода, а не поиск: читалкам и тестам — поле.
            role="textbox"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            data-1p-ignore=""
            data-lpignore="true"
            data-form-type="other"
            spellCheck={false}
            onChange={(e) => {
              // Браузер не переключает раскладку системы, поэтому русские
              // буквы сразу меняются на латинские с тех же клавиш.
              setValue(keepLayout ? e.target.value : fixKeyboardLayout(e.target.value));
              setTyping(true);
              if (!e.target.value) {
                strokes.current = [];
                pasted.current = false;
              }
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitField();
              } else if (!e.ctrlKey && !e.metaKey && !["Shift", "Tab"].includes(e.key)) {
                strokes.current.push(e.timeStamp);
              }
            }}
            onPaste={() => {
              pasted.current = true;
            }}
            placeholder={placeholder ?? t("scan.placeholder")}
            className={cn(
              "h-11 w-full rounded-lg border bg-background pl-9 pr-3 font-mono text-sm shadow-sm transition-colors",
              // Крестик и лупа поля поиска браузера здесь лишние.
              "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none",
              "placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "disabled:cursor-not-allowed disabled:opacity-50",
              // Цвет рамки при фокусе — тот же, что у статуса: синяя поверх
              // красной читалась как две ошибки.
              shown === "ok"
                ? "border-success ring-2 ring-success/30 focus-visible:ring-success/30"
                : shown === "error"
                  ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/30"
                  : "border-input",
            )}
          />
        </div>
        <CameraScanButton disabled={disabled} onCode={submit} />
        {/* На телефоне кнопку не показываем: сканер и клавиатура жмут Enter,
            а ширина нужна полю. */}
        <Button
          variant="outline"
          className="hidden h-11 shrink-0 md:inline-flex"
          disabled={disabled || !value.trim()}
          onClick={submitField}
        >
          {actionLabel ?? t("scan.apply")}
        </Button>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Сюда человек сам вводит текст — фокус оттуда не забираем. */
function isTextEntry(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement)
    return !["button", "submit", "reset", "checkbox", "radio", "range", "file"].includes(el.type);
  return (el as HTMLElement).isContentEditable;
}

/**
 * Поле скана активно всегда (Кирилл 16.11): клик мышью мимо поля — по пустому
 * месту, кнопке, строке — возвращает фокус в поле. Не забираем его у другого
 * поля ввода (пароль руководителя, количество) и у открытого окна с
 * ловушкой фокуса. Только при мыши: на сенсорном ТСД возврат фокуса каждый
 * раз открывал бы экранную клавиатуру, а сканер и без фокуса ловит
 * `useScannerInput`.
 */
function useKeepFocus(ref: RefObject<HTMLInputElement>, on: boolean) {
  useEffect(() => {
    const input = ref.current;
    if (!on || !input || !window.matchMedia?.("(pointer: fine)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onBlur = () => {
      clearTimeout(timer);
      // Ждём, пока браузер решит, куда ушёл фокус.
      timer = setTimeout(() => {
        const active = document.activeElement;
        if (!input.isConnected || active === input || isTextEntry(active)) return;
        if (active?.closest('[aria-modal="true"]')) return;
        if (document.querySelector('[aria-modal="true"]')) return;
        input.focus({ preventScroll: true });
      }, 0);
    };
    input.addEventListener("blur", onBlur);
    return () => {
      clearTimeout(timer);
      input.removeEventListener("blur", onBlur);
    };
  }, [ref, on]);
}
