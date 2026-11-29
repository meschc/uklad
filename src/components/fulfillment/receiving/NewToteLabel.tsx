import { useEffect } from "react";
import { useLabelPrinter } from "@/lib/labelPrinter";
import { printNow } from "@/lib/silentPrint";
import { PrintableLabel } from "@/components/workstation/PrintableLabel";

/**
 * Ярлык новой тары со стола приёмки: тару завели, потому что ярлык не
 * напечатали заранее (`recv_tote`). На экране скрыт, уходит на ленту сразу,
 * когда отрисовался, — как этикетки стола сортировки.
 */
export function NewToteLabel({ code }: { code: string }) {
  const printer = useLabelPrinter();
  useEffect(() => {
    printNow();
  }, [code]);
  return <PrintableLabel code={code} printer={printer} />;
}
