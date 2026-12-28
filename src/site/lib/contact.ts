import { formatPhone } from "@/lib/phone";
import { checkPersonName, checkPhone, isEmail } from "@/lib/validate";
import { c, ru, type Copy } from "./copy";

/**
 * Поле «Телефон или почта» в формах витрины (Кирилл 26 окт: «почему нет
 * проверки данных» — форма принимала «799423щшоуаыфа»).
 *
 * Правило одно на все формы: либо российский телефон — десять цифр после +7
 * или 8, — либо почта вида имя@домен.зона. Остальное — ошибка с подсказкой
 * под полем. Иностранные номера на первом контакте не ждём: склад и селлер у
 * нас в России, а неверный номер стоит заявки целиком — перезвонить некуда.
 */

export const CONTACT_ERROR = c(
  "Нужен телефон, например +7 900 123-45-67, или почта, например name@mail.ru",
  "Enter a phone number such as +7 900 123-45-67 or an email such as name@mail.ru",
);

export const EMAIL_ERROR = ru("Нужна почта, например name@mail.ru: ссылка придёт письмом.");

/** Длиннее почты не бывает (RFC 5321): больше в поле не ввести. */
export const CONTACT_MAX_LENGTH = 254;
/** Тот же предел, что у имени сотрудника в кабинете (`checkPersonName`). */
export const NAME_MAX_LENGTH = 80;

const NAME_EMPTY = ru("Напишите имя, чтобы мы знали, как к вам обращаться.");
const NAME_DIGITS = ru("В имени не бывает цифр.");
const NAME_BAD = ru("Имя пишут буквами, можно дефис и пробел.");

/** Что не так с именем, или `null`. Правила — общие с кабинетом. */
export function nameError(raw: string): Copy | null {
  if (raw.trim() === "") return NAME_EMPTY;
  const bad = checkPersonName(raw);
  if (!bad) return null;
  return bad === "valid.nameDigits" ? NAME_DIGITS : NAME_BAD;
}

/** Набирают телефон: только цифры, плюс, скобки, дефисы и пробелы. */
const PHONE_CHARS = /^[\d+()\-\s]+$/;

export type ContactKind = "phone" | "email";

/** Что ввели — телефон, почту или ни то ни другое. */
export function contactKind(raw: string): ContactKind | null {
  const v = raw.trim();
  if (isEmail(v)) return "email";
  if (PHONE_CHARS.test(v)) {
    const d = v.replace(/\D/g, "");
    // Код проверяет общее правило кабинета: +7 000… и +7 100… не бывает.
    if (d.length === 11 && (d[0] === "7" || d[0] === "8")) {
      return checkPhone(`+7${d.slice(1)}`) === null ? "phone" : null;
    }
    if (d.length === 10 && d[0] === "9") return "phone";
  }
  return null;
}

/**
 * Маска по ходу ввода: похожее на телефон приводится к «+7 900 123-45-67»,
 * почта и всё остальное не трогается. Номер с девятки — без кода страны,
 * его дописываем; ведущую 8 меняем на +7.
 */
export function maskContact(raw: string): string {
  if (!PHONE_CHARS.test(raw) || !/\d/.test(raw)) return raw;
  const d = raw.replace(/\D/g, "");
  // Двенадцатая цифра российского номера лишняя: просто не вводится.
  if (d.length > 11) return d[0] === "7" || d[0] === "8" ? formatPhone(`7${d.slice(1, 11)}`) : raw;
  if (d[0] === "9" && d.length <= 10) return formatPhone(`7${d}`);
  // Ведущая 8 — тот же код страны; `formatPhone` сам меняет её только на
  // полном номере, а маска нужна с первых цифр.
  if (d[0] === "8") return formatPhone(`7${d.slice(1)}`);
  return formatPhone(raw);
}

/** Почтовые службы для подсказки после «@»: сначала российские. */
const DOMAINS = ["yandex.ru", "mail.ru", "gmail.com", "icloud.com", "bk.ru", "inbox.ru"];
const MAX_HINTS = 4;

/**
 * Подсказки домена: после «@» предлагаем почтовые службы, которые начинаются
 * с уже набранного (Кирилл 31 окт). Когда домен набран целиком — молчим.
 */
export function domainHints(value: string): string[] {
  const at = value.indexOf("@");
  if (at < 1 || value.indexOf("@", at + 1) !== -1) return [];
  const typed = value.slice(at + 1).toLowerCase();
  if (DOMAINS.includes(typed)) return [];
  return DOMAINS.filter((d) => d.startsWith(typed)).slice(0, MAX_HINTS);
}
