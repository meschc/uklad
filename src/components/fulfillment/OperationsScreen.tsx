import { FileText, ListChecks, Receipt } from "lucide-react";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { selectCan, useEditor } from "@/lib/store";
import { Segmented } from "@/components/ui/segmented";
import { ScreenShell } from "./ScreenShell";
import { ReportPanel, ServicesPanel } from "./ServicesPanels";
import { InvoicesPanel } from "./InvoicesPanel";

/**
 * «Услуги и цены» — что склад продаёт, почём и сколько набежало продавцу.
 *
 * Задания на работы склада отсюда ушли в экран «Задания» (Кирилл 12 ноя):
 * здесь настройка и расчёт, а не работа смены. «Счета» — счёт и акт продавцу
 * за закрытый месяц (cab-billing).
 */

type Tab = "services" | "report" | "invoices";

export function OperationsScreen() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("services");
  // Счета продавцам — у того, кто ведёт склад (`staff.manage`): сервер другим откажет.
  const billing = useEditor(selectCan("staff.manage"));
  return (
    <ScreenShell wide title={t("ops.title")} subtitle={t("ops.subtitle")}>
      <div>
        <Segmented
          size="md"
          value={tab}
          onChange={setTab}
          ariaLabel={t("ops.title")}
          options={[
            { value: "services", label: t("ops.tab.services"), icon: <ListChecks /> },
            { value: "report", label: t("ops.tab.report"), icon: <Receipt /> },
            ...(billing
              ? [{ value: "invoices" as Tab, label: t("ops.tab.invoices"), icon: <FileText /> }]
              : []),
          ]}
        />
      </div>
      {tab === "services" && <ServicesPanel />}
      {tab === "report" && <ReportPanel onOpenServices={() => setTab("services")} />}
      {tab === "invoices" && billing && <InvoicesPanel />}
    </ScreenShell>
  );
}
