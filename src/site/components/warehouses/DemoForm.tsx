import { useState } from "react";
import { cn } from "@/lib/utils";
import { ConsentChecks, type ConsentState } from "../ConsentChecks";
import { ContactField } from "../ContactField";
import { contactKind } from "../../lib/contact";
import { LeadSubmit } from "../LeadSubmit";
import { ru, useT } from "../../lib/copy";
import { useLeadSend } from "../../lib/useLeadSend";
import { WH_FIELD } from "./formStyle";
import { FieldError } from "@/components/ui/field";

const T = {
  mail: ru("Почта"),
  ask: ru("Куда прислать ссылку?"),
  mailPh: ru("name@company.ru"),
  note: ru(
    "Пришлём на почту личную ссылку на демо-кабинет. Она работает 14 дней, склад в демо — учебный, ломайте что угодно.",
  ),
  expired: ru("Ссылка на демо устарела. Оставьте почту — пришлём новую."),
  notMail: ru("Нужна почта: ссылка на демо приходит письмом."),
  send: ru("Получить ссылку"),
  sent: ru(
    "Письмо со ссылкой уже в пути. Если его нет через пару минут — загляните в «Спам» и проверьте адрес.",
  ),
  consentNote: ru("Отметьте согласие на обработку данных. Без него заявку не подать."),
  subject: ru("Демо — {mail}"),
};

const EMPTY_CONSENT: ConsentState = { data: false, ads: false };

/**
 * Заявка на демо: почта и согласие, больше ничего.
 *
 * Кабинет в сборке с сервером без входа закрыт, и открывает демо только
 * личная ссылка из письма (`server/api`, `GET /d/<токен>`). Поэтому поле одно
 * и это почта: телефон здесь бесполезен, ссылку на него не отправить.
 *
 * `expired` — человек вернулся по устаревшей ссылке (`/?demo=expired#demo`):
 * говорим об этом над формой, а не молча показываем пустую.
 */
export function DemoForm({
  idPrefix,
  expired = false,
  className,
}: {
  idPrefix: string;
  expired?: boolean;
  className?: string;
}) {
  const t = useT();
  const [consent, setConsent] = useState<ConsentState>(EMPTY_CONSENT);
  const [mail, setMail] = useState("");
  const [tried, setTried] = useState(false);
  const lead = useLeadSend();
  const kind = contactKind(mail);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    if (!consent.data || kind !== "email") return;
    const value = mail.trim();
    lead.send({
      kind: "demo",
      lang: t.lang,
      subject: t(T.subject, { mail: value }),
      fields: [{ label: t(T.mail), value }],
      consent,
    });
  };

  return (
    <form
      onSubmit={submit}
      className={cn("flex min-h-[376px] sm:min-h-[340px] flex-col gap-4", className)}
    >
      <ContactField
        id={`${idPrefix}-mail`}
        label={t(T.ask)}
        labelClassName="block text-[26px] font-normal leading-tight tracking-[-0.03em]"
        placeholder={t(T.mailPh)}
        value={mail}
        onChange={setMail}
        tried={tried}
        inputClassName={WH_FIELD}
      />
      {tried && kind === "phone" && <FieldError className="-mt-2">{t(T.notMail)}</FieldError>}

      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {t(expired ? T.expired : T.note)}
      </p>
      <ConsentChecks value={consent} onChange={setConsent} />

      <LeadSubmit
        lead={lead}
        idle={t(T.send)}
        sentNote={t(T.sent)}
        type="submit"
        className="mt-auto"
      />
      {tried && !consent.data && <FieldError className="-mt-1">{t(T.consentNote)}</FieldError>}
    </form>
  );
}
