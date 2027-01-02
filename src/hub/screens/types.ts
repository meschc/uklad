import type { EditorState } from "@/lib/store/state";
import type { MsgKey } from "@/lib/i18n";
import type { WorkstationKind } from "@/lib/types";

/**
 * Экраны стола в хабе (Кирилл 1.01.2027): не скриншоты, а настоящий
 * `WorkstationScreen` на демо-посеве. Кадр — это посев плюс действия
 * сотрудника: скан (идёт тем же путём, что сканер ТСД, — нажатиями клавиш в
 * документ, `useScannerInput`), нажатие кнопки по её тексту или привязка
 * стола. Поменяли экран в коде — кадр в хабе поменялся сам.
 *
 * Кадр, который больше не доходит до своего состояния (нет кнопки, нечего
 * сканировать, на экране нет ожидаемого текста), ловит `screens.<стол>.test.tsx` и
 * называет кадр и действие. Поменяли шаги экрана — поправьте кадры здесь же.
 */
export type Act =
  /** Скан кода: строкой или из состояния стора (первая тара, товар в таре…). */
  | { scan: string | ((s: EditorState) => string | undefined) }
  /** Нажать кнопку по её тексту из словаря или карточку по её названию из стора. */
  | { tap: MsgKey | ((s: EditorState) => string | undefined) }
  /** Привязать этот браузер к столу — то же, что форма «Привязать устройство». */
  | { bind: WorkstationKind }
  /** Войти бейджем первого сотрудника посева с этой должностью. */
  | { badge: string };

export type Shot = {
  id: string;
  title: string;
  /** Что здесь важно заметить — одной строкой. */
  note: string;
  acts: Act[];
  /** Текст из словаря, который обязан быть на экране после действий. */
  see: MsgKey;
};

export type ShotGroup = {
  id: string;
  title: string;
  sub: string;
  /** Операции стола этого экрана: шаг «Процессов» с ними получает кнопку «Экраны». */
  ops: string[];
  /** Работают только за компьютером: кадры сразу в этом виде. */
  desktop?: boolean;
  shots: Shot[];
};

/** Стол привязан, сотрудник вошёл и начал смену: отсюда начинается работа. */
export const onShift = (kind: WorkstationKind, badge: string): Act[] => [
  { bind: kind },
  { badge },
  { tap: "ws.mark.shift_start" },
];
