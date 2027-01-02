import { useState } from "react";
import { BadgeCheck } from "lucide-react";
import { boundDevice, useEditor } from "@/lib/store";
import { workstationRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import { MANAGER_ROLE, badgeCode } from "@/lib/workstation";
import type { WorkstationKind } from "@/lib/types";
import { OPEN_STATIONS } from "@/lib/stationSwitch";
import { useT, type MsgKey } from "@/lib/i18n";
import { card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { eyebrow } from "@/components/ui/eyebrow";
import { QrSvg } from "@/components/table/QrSvg";
import { ScanField, type ScanStatus } from "@/components/fulfillment/ScanField";
import { enterFullscreen } from "@/lib/fullscreen";
import { useDemoHints } from "./useDemoHints";
import { ScanBanner } from "./ScanBanner";
import { formatTime } from "./useNow";

/**
 * Вход по бейджу. Сканер «печатает» код в поле — тот же путь, что на приёмке.
 * Ниже — бейджи персонала для демо: без сканера под рукой клик по бейджу
 * делает ровно то же, что скан, а заодно показывает, что печатать на бейдже.
 *
 * Демо-бейджи — вход за любого сотрудника одним кликом. В рабочем кабинете с
 * сервером их быть не должно: показывать только в демо-режиме.
 */

export function BadgeLogin() {
  const demoHints = useDemoHints();
  const t = useT();
  const allStaff = useEditor((s) => s.warehouse.staff) ?? [];
  // Руководство в процессах не работает — его бейджей среди демо нет. Войти
  // по скану оно может (подменить упаковщика), просто не из подсказки.
  const staff = allStaff.filter((m) => !MANAGER_ROLE.test(m.role));
  const login = useCommand(workstationRepository.login);
  const [status, setStatus] = useState<ScanStatus>("idle");
  // Закреплённый стол сам знает свой процесс. На свободном компьютере человек
  // называет его до скана — и после входа видит только его.
  const device = useEditor(boundDevice);
  const [station, setStation] = useState<WorkstationKind>("pack");
  // Этот же бейдж отсканировали за другим столом — здесь вход закрыт.
  const taken = useEditor((s) => s.stationTaken);

  const submit = async (code: string) => {
    // Привязанный стол — рабочее место: при входе он сам разворачивается во
    // весь экран. Звать до ответа сервера: браузер разрешает это только сразу
    // после нажатия, а скан бейджа — нажатия клавиш. В демо экран посетителя
    // не трогаем.
    if (device && !demoHints) enterFullscreen();
    const res = await login.run(code, device?.station ?? station);
    setStatus(res.ok ? "ok" : "error");
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10">
      {taken && (
        <div className="flex flex-col gap-2">
          <ScanBanner tone="warn">
            {taken.by
              ? t("ws.taken.title", { name: taken.by, time: formatTime(taken.at, t.lang) })
              : t("ws.taken.titleNoName", { time: formatTime(taken.at, t.lang) })}
          </ScanBanner>
          <p className="text-sm text-muted-foreground">{t("ws.taken.body")}</p>
        </div>
      )}

      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <BadgeCheck className="size-6" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight">{t("ws.login.title")}</h1>
        <p className="max-w-md text-sm text-muted-foreground">{t("ws.login.body")}</p>
      </div>

      {!device && (
        <div className="flex flex-col items-center gap-2">
          <Segmented<WorkstationKind>
            value={station}
            onChange={setStation}
            size="md"
            ariaLabel={t("ws.login.station")}
            options={OPEN_STATIONS.map((st) => ({
              value: st,
              label: t(`ws.station.${st}` as MsgKey),
            }))}
          />
          <p className="max-w-md text-center text-xs text-muted-foreground">
            {t("ws.login.stationHint")}
          </p>
        </div>
      )}

      <ScanField
        label={t("ws.login.scan")}
        status={status}
        noTrace
        placeholder="UK-STF-…"
        hint={login.error ? t(login.error) : undefined}
        actionLabel={t("ws.act.login")}
        onSubmit={(code) => void submit(code)}
      />

      {demoHints && (
        <section className="flex flex-col gap-2">
          <h2 className={eyebrow({ tone: "muted" })}>{t("ws.login.demo")}</h2>
          <p className="text-xs text-muted-foreground">{t("ws.login.demoHint")}</p>
          {staff.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("ws.login.noStaff")}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {staff.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className={card({
                      pad: "sm",
                      className:
                        "flex h-full w-full cursor-pointer flex-col items-center gap-2 text-center transition-colors hover:border-primary",
                    })}
                    onClick={() => void submit(badgeCode(m.id))}
                  >
                    <QrSvg code={badgeCode(m.id)} size={72} showCode={false} />
                    <span className="text-sm font-medium leading-tight">{m.name}</span>
                    <span className="text-xs text-muted-foreground">{m.role}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
