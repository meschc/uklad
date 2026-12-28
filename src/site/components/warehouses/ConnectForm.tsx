import { useEffect, useRef, useState } from "react";
import { AppWindow, ArrowLeft, ArrowRight, CircleDashed, Database, Sheet } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConsentChecks, type ConsentState } from "../ConsentChecks";
import { ContactField } from "../ContactField";
import { contactKind } from "../../lib/contact";
import { LeadSubmit } from "../LeadSubmit";
import { ru, useT, type Copy } from "../../lib/copy";
import { useLeadSend } from "../../lib/useLeadSend";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { WH_FIELD } from "./formStyle";

const T = {
  name: ru("Имя"),
  nameAsk: ru("Как к вам обращаться?"),
  namePh: ru("Имя"),
  nameError: ru("Напишите имя, чтобы мы знали, как к вам обращаться."),
  contact: ru("Как с вами связаться"),
  contactAsk: ru("Как с вами связаться?"),
  contactPh: ru("Телефон или почта"),
  accounting: ru("Как сейчас ведёте учёт"),
  accountingAsk: ru("Как сейчас ведёте учёт?"),
  optional: ru("Можно пропустить: просто отправьте заявку."),
  step: ru("Шаг {n} из {all}"),
  next: ru("Дальше"),
  back: ru("Назад"),
  edit: ru("Изменить: {value}"),
  send: ru("Отправить заявку"),
  thanks: ru("Спасибо, {name}!"),
  consentNote: ru("Отметьте согласие на обработку данных. Без него заявку не подать."),
  subject: ru("Подключение склада — {name}"),
};

type Accounting = "excel" | "1c" | "other" | "none";

const OPTIONS: { value: Accounting; label: Copy; icon: React.ReactNode }[] = [
  { value: "excel", label: ru("Excel и таблицы"), icon: <Sheet /> },
  { value: "1c", label: ru("1С"), icon: <Database /> },
  { value: "other", label: ru("Другая программа"), icon: <AppWindow /> },
  { value: "none", label: ru("Пока никак"), icon: <CircleDashed /> },
];

const STEPS = 3;
const EMPTY_CONSENT: ConsentState = { data: false, ads: false };
const ASK = "block text-[26px] font-normal leading-tight tracking-[-0.03em] outline-none";

/**
 * Заявка на подключение склада: стоит в финальном блоке страницы, в карточке
 * в виде складского ярлыка.
 *
 * По одному вопросу за раз (Кирилл 29 дек): имя, контакт, как ведут учёт.
 * Согласие стоит рядом с контактом — там, где человек даёт свои данные, и
 * дальше без него не пройти. Последний шаг необязательный. Ответы остаются
 * сверху кнопками: их видно перед отправкой, и к любому можно вернуться.
 *
 * `idPrefix` разводит `id` полей: если форма встанет на страницу второй
 * раз, одинаковые `id` сломали бы связь подписи с полем.
 */
export function ConnectForm({ idPrefix, className }: { idPrefix: string; className?: string }) {
  const t = useT();
  const lead = useLeadSend();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [consent, setConsent] = useState<ConsentState>(EMPTY_CONSENT);
  const [accounting, setAccounting] = useState<Accounting | null>(null);
  // Ошибки — только после попытки пройти дальше (Кирилл 19 окт): заранее
  // они читались как упрёк.
  const [tried, setTried] = useState(false);

  const done = lead.state === "sent" || lead.state === "mailed";
  const panel = useRef<HTMLDivElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    // Фокус переходит к новому вопросу, но не при первом показе страницы.
    if (shown.current === step) return;
    shown.current = step;
    panel.current?.querySelector<HTMLElement>("input, [data-ask]")?.focus({ preventScroll: true });
  }, [step]);

  const go = (to: number) => {
    setTried(false);
    setStep(to);
  };

  const nameMissing = name.trim() === "";
  const ready = [!nameMissing, consent.data && contactKind(contact) !== null, true];

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready[step]) {
      setTried(true);
      return;
    }
    if (step < STEPS - 1) {
      go(step + 1);
      return;
    }
    const picked = OPTIONS.find((o) => o.value === accounting);
    lead.send({
      kind: "connect",
      lang: t.lang,
      subject: t(T.subject, { name: name.trim() }),
      fields: [
        { label: t(T.name), value: name.trim() },
        { label: t(T.contact), value: contact.trim() },
        { label: t(T.accounting), value: picked ? t(picked.label) : "" },
      ],
      consent,
    });
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      className={cn("flex min-h-[376px] sm:min-h-[340px] flex-col gap-5", className)}
    >
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex flex-1 gap-1.5">
          {Array.from({ length: STEPS }, (_, i) => (
            <i key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-border">
              <i
                className={cn(
                  "block h-full origin-left rounded-full bg-primary transition-transform duration-300 motion-reduce:transition-none",
                  i > step && "scale-x-0",
                )}
              />
            </i>
          ))}
        </span>
        <span aria-live="polite" className="text-xs text-muted-foreground">
          {t(T.step, { n: step + 1, all: STEPS })}
        </span>
      </div>

      {step > 0 && !done && (
        <div className="-mb-1 flex flex-wrap gap-1.5">
          {[name.trim(), contact.trim()].slice(0, step).map((value, i) => (
            <button
              key={i}
              type="button"
              aria-label={t(T.edit, { value })}
              onClick={() => go(i)}
              className="h-8 max-w-full truncate rounded-full bg-muted px-3 text-[13px] transition-colors hover:bg-border"
            >
              {value}
            </button>
          ))}
        </div>
      )}

      <div
        key={step}
        ref={panel}
        className={cn("flex flex-col gap-5", !done && "flex-1", step > 0 && "wh-step-in")}
      >
        {step === 0 && (
          <div>
            <label htmlFor={`${idPrefix}-name`} className={ASK}>
              {t(T.nameAsk)}
            </label>
            <input
              id={`${idPrefix}-name`}
              name="name"
              required
              autoComplete="given-name"
              enterKeyHint="next"
              placeholder={t(T.namePh)}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={(tried && nameMissing) || undefined}
              aria-describedby={tried && nameMissing ? `${idPrefix}-name-error` : undefined}
              className={WH_FIELD}
            />
            {tried && nameMissing && (
              <FieldError id={`${idPrefix}-name-error`} className="mt-1.5">
                {t(T.nameError)}
              </FieldError>
            )}
          </div>
        )}

        {step === 1 && (
          <>
            <ContactField
              id={`${idPrefix}-contact`}
              label={t(T.contactAsk)}
              labelClassName={ASK}
              placeholder={t(T.contactPh)}
              value={contact}
              onChange={setContact}
              tried={tried}
              inputClassName={WH_FIELD}
            />
            <div>
              <ConsentChecks value={consent} onChange={setConsent} />
              {tried && !consent.data && (
                <FieldError className="mt-2">{t(T.consentNote)}</FieldError>
              )}
            </div>
          </>
        )}

        {step === 2 && (
          <div>
            <p id={`${idPrefix}-accounting`} data-ask tabIndex={-1} className={ASK}>
              {done ? t(T.thanks, { name: name.trim() }) : t(T.accountingAsk)}
            </p>
            {!done && (
              <>
                {/* Повторный клик снимает выбор: шаг необязательный. */}
                <div
                  role="group"
                  aria-labelledby={`${idPrefix}-accounting`}
                  className="mt-4 grid grid-cols-2 gap-2"
                >
                  {OPTIONS.map((o) => {
                    const on = accounting === o.value;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setAccounting(on ? null : o.value)}
                        className={cn(
                          "flex min-h-14 items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-sm font-medium leading-tight transition-colors sm:px-3.5 [&_svg]:size-[18px]",
                          on
                            ? "bg-primary text-primary-foreground"
                            : "bg-[var(--wh-soft,#fafafa)] hover:bg-muted dark:bg-muted dark:hover:bg-border",
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "grid size-6 shrink-0 place-items-center",
                            !on && "text-primary",
                          )}
                        >
                          {o.icon}
                        </span>
                        {t(o.label)}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-[13px] text-muted-foreground">{t(T.optional)}</p>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex items-end gap-2">
        {step > 0 && !done && (
          <Button
            type="button"
            size="lg"
            variant="secondary"
            className="w-10 px-0 max-md:min-w-11"
            aria-label={t(T.back)}
            onClick={() => go(step - 1)}
          >
            <ArrowLeft className="size-4" />
          </Button>
        )}
        {step < STEPS - 1 ? (
          <Button type="submit" size="lg" className="flex-1">
            {t(T.next)}
            <ArrowRight className="size-4" />
          </Button>
        ) : (
          <LeadSubmit lead={lead} idle={t(T.send)} type="submit" className="flex-1" />
        )}
      </div>
    </form>
  );
}
