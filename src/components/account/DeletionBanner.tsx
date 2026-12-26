import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { accountRepository, type AccountInfo } from "@/lib/data/accountRepository";
import { useEditor } from "@/lib/store";
import { useCommand } from "@/lib/useCommand";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { card } from "@/components/ui/card";
import { downloadBackup } from "./backupDownload";
import { dateLocale } from "@/lib/dateLocale";

/**
 * Первым делом на главной — о назначенном удалении.
 *
 * Своём: человек вошёл снова — говорим, когда его сотрут, и даём отменить
 * одной кнопкой. Так устроено у Google и Telegram: вход в срок не отменяет
 * удаление сам, решает человек.
 *
 * Компании: её удаляет владелец, а начальник склада работает дальше. Письмо
 * могло потеряться, поэтому дата и архив — здесь же.
 */
export function DeletionBanner() {
  const t = useT();
  const server = useEditor((s) => s.session.source === "server");
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const restore = useCommand(accountRepository.restore);
  const download = useCommand(downloadBackup);

  useEffect(() => {
    if (!server) return;
    void accountRepository.info().then((res) => {
      if (res.ok) setInfo(res.data);
    });
  }, [server]);

  const day = (iso: string) =>
    new Date(iso).toLocaleDateString(dateLocale(t.lang), { day: "numeric", month: "long" });

  const onRestore = async () => {
    const res = await restore.run();
    if (res.ok) setInfo((i) => (i ? { ...i, deleteAt: null } : i));
  };

  return (
    <>
      {info?.deleteAt && (
        <Notice
          title={t("account.banner.title", { date: day(info.deleteAt) })}
          body={restore.error ? t(restore.error) : t("account.banner.body")}
        >
          <Button size="sm" disabled={restore.pending} onClick={onRestore}>
            {t("account.banner.restore")}
          </Button>
        </Notice>
      )}
      {info?.companyDeleteAt && (
        <Notice
          title={t("account.leaving.title", { date: day(info.companyDeleteAt) })}
          body={download.error ? t(download.error) : t("account.leaving.body")}
        >
          <Button size="sm" disabled={download.pending} onClick={() => void download.run()}>
            {t("account.exportButton")}
          </Button>
        </Notice>
      )}
    </>
  );
}

function Notice(props: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className={card({
        className: "flex flex-wrap items-center gap-3 border-destructive/40",
      })}
    >
      <AlertTriangle className="size-5 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{props.title}</p>
        <p className="text-xs text-muted-foreground">{props.body}</p>
      </div>
      {props.children}
    </div>
  );
}
