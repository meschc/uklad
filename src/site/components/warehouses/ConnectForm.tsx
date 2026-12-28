import { useEffect, useRef, useState } from "react";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  Check,
  FileSpreadsheet,
  NotebookPen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ConsentChecks, type ConsentState } from "../ConsentChecks";
import { ContactField } from "../ContactField";
import { NAME_MAX_LENGTH, contactKind, nameError } from "../../lib/contact";
import { LeadSubmit } from "../LeadSubmit";
import { ru, useT, type Copy } from "../../lib/copy";
import { useLeadSend } from "../../lib/useLeadSend";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { WH_ASK, WH_FIELD } from "./formStyle";

const T = {
  name: ru("Имя"),
  nameAsk: ru("Как к вам обращаться?"),
  namePh: ru("Имя"),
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

/**
 * Иконки те же, что в кабинете: таблица — с кнопки «Выгрузить в Excel», у 1С —
 * её настоящий знак из «Интеграций», а не условная «база данных».
 */
const OPTIONS: { value: Accounting; label: Copy; icon: React.ReactNode }[] = [
  { value: "excel", label: ru("Excel и таблицы"), icon: <FileSpreadsheet /> },
  {
    value: "1c",
    label: ru("1С"),
    icon: <img src={`${import.meta.env.BASE_URL}brands/1c.svg`} alt="" className="size-8" />,
  },
  { value: "other", label: ru("Другая программа"), icon: <AppWindow /> },
  { value: "none", label: ru("Пока никак"), icon: <NotebookPen /> },
];

const STEPS = 3;
const EMPTY_CONSENT: ConsentState = { data: false, ads: false };

/**
 * Заявка на подключение склада: стоит в финальном блоке страницы.
 *
 * По одному вопросу за раз (Кирилл 29 дек): имя, контакт, как ведут учёт.
 * Согласие стоит рядом с контактом — там, где человек даёт свои данные, и
 * дальше без него не пройти. Последний шаг необязательный. Ответы остаются
 * сверху кнопками: их видно перед отправкой, и к любому можно вернуться.
 *
 * `idPrefix` разводит `id` полей: если форма встанет на страницу второй
 * раз, одинаковые `id` сломали бы связь подписи с полем.
 */
export function ConnectForm({
  idPrefix,
  onStart,
  className,
}: {
  idPrefix: string;
  /** Первый шаг пройден (или к нему вернулись): карточка прячет выбор «заявка / демо». */
  onStart?: (started: boolean) => void;
  className?: string;
}) {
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
    onStart?.(to > 0);
  };

  const nameBad = nameError(name);
  const ready = [nameBad === null, consent.data && contactKind(contact) !== null, true];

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

  if (done) {
    return (
      <div
        ref={panel}
        className="wh-step-in flex flex-1 flex-col items-center justify-center gap-4 text-center"
      >
        <span
          aria-hidden
          className="mb-2 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground"
        >
          <Check className="size-6" />
        </span>
        <p className={WH_ASK}>{t(T.thanks, { name: name.trim() })}</p>
        <LeadSubmit lead={lead} idle="" noteOnly className="max-w-[340px]" />
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit} className={cn("flex flex-1 flex-col gap-5", className)}>
      {step > 0 && (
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
        className={cn("flex flex-1 flex-col gap-5", step > 0 && "wh-step-in")}
      >
        {step === 0 && (
          <div>
            <label htmlFor={`${idPrefix}-name`} className={WH_ASK}>
              {t(T.nameAsk)}
            </label>
            <input
              id={`${idPrefix}-name`}
              name="name"
              required
              autoComplete="given-name"
              enterKeyHint="next"
              maxLength={NAME_MAX_LENGTH}
              placeholder={t(T.namePh)}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={(tried && nameBad !== null) || undefined}
              aria-describedby={tried && nameBad ? `${idPrefix}-name-error` : undefined}
              className={cn(WH_FIELD, tried && nameBad && "!border-destructive !ring-destructive")}
            />
            {tried && nameBad && (
              <FieldError id={`${idPrefix}-name-error`} className="mt-1.5">
                {t(nameBad)}
              </FieldError>
            )}
          </div>
        )}

        {step === 1 && (
          <>
            <ContactField
              id={`${idPrefix}-contact`}
              label={t(T.contactAsk)}
              labelClassName={WH_ASK}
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
            <p id={`${idPrefix}-accounting`} data-ask tabIndex={-1} className={WH_ASK}>
              {t(T.accountingAsk)}
            </p>
            {/* Повторный клик снимает выбор: шаг необязательный. */}
            <div
              role="group"
              aria-labelledby={`${idPrefix}-accounting`}
              className="mt-4 grid grid-cols-2 gap-2 sm:mt-6"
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
                      "flex flex-col gap-3 rounded-2xl p-3.5 text-left text-[15px] font-medium leading-tight transition-colors sm:p-4 sm:text-[17px]",
                      on
                        ? "bg-primary text-primary-foreground"
                        : "bg-[var(--wh-soft,#fafafa)] hover:bg-muted dark:bg-muted dark:hover:bg-border",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-10 place-items-center overflow-hidden rounded-xl [&_svg]:size-5",
                        o.value === "1c"
                          ? "bg-[#FFCC00]"
                          : on
                            ? "bg-white text-[#2563EB]"
                            : "bg-primary text-primary-foreground",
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
          </div>
        )}
      </div>

      <div className="flex items-end gap-2">
        {step > 0 && (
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

      {/* Где мы — полоской под кнопкой. Счёт словами слышит только скринридер. */}
      <div className="flex gap-1.5">
        {Array.from({ length: STEPS }, (_, i) => (
          <i
            key={i}
            aria-hidden
            className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-border")}
          />
        ))}
        <span aria-live="polite" className="sr-only">
          {t(T.step, { n: step + 1, all: STEPS })}
        </span>
      </div>
    </form>
  );
}
