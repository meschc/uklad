/**
 * Команды стола кодом на экране (Кирилл 02.01.2027): на упаковке клавиатуры
 * нет, а за мышью тянуться далеко, зато сканер уже в руке и читает код прямо с
 * монитора. Коды общие для всех складов и на сервер не уходят: стол разбирает
 * их сам до товара и этикетки.
 */
const PREFIX = "UK-CMD-";

const COMMANDS = ["undo", "print", "defect", "yes", "no", "done"] as const;
export type DeskCommand = (typeof COMMANDS)[number];

export const deskCommandCode = (command: DeskCommand) => `${PREFIX}${command.toUpperCase()}`;

/**
 * `null` — обычный код; `"unknown"` — наш код, но такой команды нет: в товары
 * и этикетки его не пускаем.
 */
export function parseDeskCommand(raw: string): DeskCommand | "unknown" | null {
  const code = raw.trim().toUpperCase();
  if (!code.startsWith(PREFIX)) return null;
  const name = code.slice(PREFIX.length).toLowerCase();
  return COMMANDS.find((c) => c === name) ?? "unknown";
}
