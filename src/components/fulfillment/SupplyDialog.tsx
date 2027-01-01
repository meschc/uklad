import { useWarehouseProducts } from "@/lib/warehouseProducts";
import { useRef, useState } from "react";
import { FileOutput, Paperclip, Plus, Trash2 } from "lucide-react";
import { fulfillmentRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import { useT, type MsgKey } from "@/lib/i18n";
import { downloadSheet, readSheetMatrix } from "@/lib/sheets";
import {
  SHIPMENT_TEMPLATE_HEADERS,
  parseShipmentRows,
  supplyLines,
  type ShipmentRow,
} from "@/lib/shipmentSources";
import { uid } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { eyebrow } from "@/components/ui/eyebrow";
import { Modal } from "./Modal";
import { Field, FormError } from "@/components/ui/field";
import { digitsFor } from "@/lib/numberLimits";
import { Select } from "@/components/ui/select";

/**
 * «Везу товар» — заявка продавца на ПРИЁМКУ, зеркало заявки на отгрузку.
 *
 * Продавец предупреждает склад о том, что и в каком количестве приедет, склад
 * видит это в списке ожидаемых поставок и принимает по строкам со сверкой
 * план/факт. Без этого шага приёмка начиналась бы вслепую: кладовщик узнавал
 * бы состав партии только из коробки.
 */
interface Line {
  /**
   * Ключ строки в списке. Нужен потому, что строку можно удалить из середины:
   * по номеру позиции React считал бы, что удалили последнюю, а у оставшихся
   * поменялось содержимое, — и переносил бы фокус и каретку на соседнее поле.
   * К данным поставки идентификатор отношения не имеет и в стор не уезжает.
   */
  id: string;
  productId: string;
  qty: string;
  /** Строка из файла: товар уже известен, выбирать его из списка не нужно. */
  fromFile?: boolean;
}

/** Больше строк сервер в одной поставке не примет (`sellerSupplies.js`). */
const MAX_LINES = 200;
/** Сколько ненайденных артикулов называем поимённо. */
const SHOWN_MISSED = 10;

interface FileNote {
  added: number;
  missed: ShipmentRow[];
}

export function SupplyDialog({ onClose }: { onClose: () => void }) {
  const products = useWarehouseProducts();
  const t = useT();

  const newLine = (): Line => ({ id: uid("line"), productId: products[0]?.id ?? "", qty: "1" });

  const [title, setTitle] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);

  const setLine = (i: number, patch: Partial<Line>) => {
    if (lines[i].id === blankId) setBlankTouched(true);
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  };

  const fileInput = useRef<HTMLInputElement>(null);
  // Строка, с которой открылось окно, — заготовка: файл её заменяет. Тронутую
  // руками оставляет.
  const [blankId] = useState(lines[0].id);
  const [blankTouched, setBlankTouched] = useState(false);
  const [note, setNote] = useState<FileNote | null>(null);
  const [fileError, setFileError] = useState<MsgKey | null>(null);

  const onFile = async (file: File) => {
    setNote(null);
    setFileError(null);
    let matrix: string[][] = [];
    try {
      matrix = (await readSheetMatrix(await file.arrayBuffer())) ?? [];
    } catch {
      return setFileError("supply.file.unreadable");
    }
    const parsed = parseShipmentRows("manual", matrix, products);
    if (!parsed.ok) return setFileError(parsed.errorKey);
    const found = supplyLines(parsed.rows);
    setNote({ added: found.length, missed: parsed.rows.filter((r) => r.errorKey) });
    if (!found.length) return;
    // Тот же файл второй раз не удваивает: количество берём из файла.
    const inFile = new Set(found.map((f) => f.productId));
    setLines((ls) => [
      ...ls.filter((l) => !inFile.has(l.productId) && (l.id !== blankId || blankTouched)),
      ...found.map((f) => ({
        id: uid("line"),
        productId: f.productId,
        qty: String(f.qty),
        fromFile: true,
      })),
    ]);
  };

  const downloadTemplate = async () => {
    try {
      await downloadSheet(
        [SHIPMENT_TEMPLATE_HEADERS, ...products.slice(0, 3).map((p) => [p.sku, p.name, 10])],
        "Поставка",
        "uklad-supply-template.xlsx",
      );
    } catch {
      setFileError("import.msg.templateFailed");
    }
  };

  const tooMany = lines.length > MAX_LINES;
  const valid = !tooMany && lines.some((l) => l.productId && Number(l.qty) > 0);

  // Через репозиторий, а не действием стора: это шов, за которым появится
  // сервер (п.3.2.1). Ожидание и отказ рисует само окно.
  const create = useCommand(
    () => {
      const payload = lines
        .filter((l) => l.productId && Number(l.qty) > 0)
        .map((l) => ({
          productId: l.productId,
          expectedQty: Math.round(Number(l.qty)),
        }));
      // Источник «вручную»: поставку завёл человек, а не интеграция.
      return fulfillmentRepository.createShipment("manual", payload, title.trim() || undefined);
    },
    { exclusive: true },
  );

  const submit = async () => {
    if (!valid) return;
    const res = await create.run();
    if (res.ok) onClose();
  };

  return (
    <Modal
      title={t("supply.title")}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel={t("supply.confirm")}
      disabled={!valid}
      pending={create.pending}
      error={create.error}
    >
      <p className="text-xs text-muted-foreground">{t("supply.subtitle")}</p>

      <Field label={t("supply.name")}>
        <Input
          // eslint-disable-next-line jsx-a11y/no-autofocus -- диалог открыт по действию пользователя: фокус обязан уйти в первое поле
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("supply.namePlaceholder")}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.txt"
            aria-label={t("supply.file.pick")}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              // Тот же файл после правки должен выбираться снова.
              e.target.value = "";
              if (f) void onFile(f);
            }}
          />
          <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
            <Paperclip className="size-3.5" />
            {t("supply.file.pick")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void downloadTemplate()}>
            <FileOutput className="size-3.5" />
            {t("recv.form.template")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("supply.file.hint")}</p>
        {fileError && <FormError>{t(fileError)}</FormError>}
        {note && note.added > 0 && (
          <p role="status" className="text-sm font-medium">
            {t("supply.file.added", { n: note.added })}
          </p>
        )}
        {note && note.missed.length > 0 && (
          <FormError>
            {t("supply.file.missed", {
              n: note.missed.length,
              list:
                note.missed
                  .slice(0, SHOWN_MISSED)
                  .map((r) => `${r.code || "—"} (${t(r.errorKey!)})`)
                  .join(", ") + (note.missed.length > SHOWN_MISSED ? "…" : ""),
            })}
          </FormError>
        )}
        {tooMany && <FormError>{t("supply.file.tooMany", { max: MAX_LINES })}</FormError>}
      </div>

      <div className="flex flex-col gap-2">
        {lines.map((l, i) => (
          <div key={l.id} className="flex items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className={eyebrow()}>{t("supply.product")}</span>
              {l.fromFile ? (
                <span className="flex h-8 items-center truncate text-sm">
                  {products.find((p) => p.id === l.productId)?.name}
                </span>
              ) : (
                <Select
                  value={l.productId}
                  onChange={(e) => setLine(i, { productId: e.target.value })}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              )}
            </label>
            <label className="flex w-20 flex-col gap-1">
              <span className={eyebrow()}>{t("supply.qty")}</span>
              <Input
                maxLength={digitsFor("count")}
                value={l.qty}
                inputMode="numeric"
                onChange={(e) => setLine(i, { qty: e.target.value.replace(/\D/g, "") })}
                className="tabular-nums"
              />
            </label>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={lines.length === 1}
              title={t("supply.removeLine")}
              onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => setLines((ls) => [...ls, newLine()])}
        >
          <Plus className="size-3.5" />
          {t("supply.addLine")}
        </Button>
      </div>
    </Modal>
  );
}
