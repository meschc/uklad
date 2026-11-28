import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AtSign, Pencil, Phone, QrCode, Trash2 } from "lucide-react";
import type { StaffMember } from "@/lib/types";
import { useEditor } from "@/lib/store";
import { badgeRepository, staffRepository } from "@/lib/data";
import { useCommand } from "@/lib/useCommand";
import type { TFunc } from "@/lib/i18n";
import { Avatar } from "@/components/ui/avatar";
import { BadgePanel } from "./BadgePanel";
import { Tr, Td } from "@/components/ui/table";

/**
 * Строка сотрудника: просмотр и удаление. Правка — панелью справа
 * (`StaffPanel`, Кирилл 14.11), строка только зовёт её через `onEdit`.
 *
 * Удаление формы не имеет и терять ему нечего — отказ уходит тостом.
 */
export function StaffRow({
  member: m,
  roleName,
  onEdit,
  t,
}: {
  member: StaffMember;
  /**
   * Роль сотрудника: что он может по бейджу. `undefined` — колонки нет (демо
   * или нет права на персонал), `null` — роль не назначена.
   */
  roleName?: string | null;
  onEdit: () => void;
  t: TFunc;
}) {
  const notify = useEditor((s) => s.notify);
  const restore = useEditor((s) => s.restoreStaffMember);
  // Ушедший сотрудник не должен входить за стол старым бейджем: на сервере
  // бейдж гаснет до удаления, и если погасить не вышло, человек остаётся.
  const remove = useCommand(
    async () => {
      const off = await badgeRepository.revoke(m.id);
      return off.ok ? staffRepository.remove(m.id) : off;
    },
    { exclusive: true },
  );
  const [badgeOpen, setBadgeOpen] = useState(false);

  return (
    <Tr onOpen={onEdit}>
      <Td>
        <button onClick={onEdit} className="flex min-w-0 items-center gap-3 text-left">
          {/* shrink-0: фото не сжимается, когда соседний текст длинный
              (Кирилл 13.11: «размер фотографии уменьшается кратно»). */}
          <Avatar src={m.photoUrl} seed={m.id} />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{m.name}</span>
            {(m.phone || m.email) && (
              <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                {m.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="size-3" />
                    {m.phone}
                  </span>
                )}
                {m.email && (
                  <span className="inline-flex items-center gap-1">
                    <AtSign className="size-3" />
                    {m.email}
                  </span>
                )}
              </span>
            )}
          </span>
        </button>
      </Td>
      <Td muted data-label={t("staff.col.role")}>
        {m.role || "—"}
      </Td>
      {/* Ставка видна прямо в списке: пустая клетка зовёт её задать, а
          задаётся она той же правкой строки, что имя и телефон. */}
      <Td num data-label={t("staff.rate")}>
        {m.hourlyRate ? (
          t("staff.rateValue", { r: m.hourlyRate })
        ) : (
          <button onClick={onEdit} className="tap-target text-xs text-primary hover:underline">
            {t("staff.rateSet")}
          </button>
        )}
      </Td>
      {roleName !== undefined && (
        <Td data-label={t("team.role")}>
          {roleName ?? (
            // Роли нет — ссылка «Назначить», как «Задать» у ставки (Кирилл
            // 28.11): тот же путь, правка строки, без жёлтой плашки.
            <button onClick={onEdit} className="tap-target text-xs text-primary hover:underline">
              {t("team.deskAssign")}
            </button>
          )}
        </Td>
      )}
      <Td stack="head">
        <div className="flex items-center gap-1">
          {/* Кнопка с одной иконкой — круглая, общий Button (Кирилл 28.11). */}
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setBadgeOpen(true)}
            title={t("staff.badge")}
            aria-label={t("staff.badge")}
          >
            <QrCode />
          </Button>
          {badgeOpen && <BadgePanel member={m} onClose={() => setBadgeOpen(false)} t={t} />}
          {/* Правка — отдельной кнопкой: нажатие на имя неочевидно (Кирилл 13.11). */}
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={onEdit}
            title={t("staff.edit")}
            aria-label={t("staff.edit")}
          >
            <Pencil />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            tone="destructive"
            onClick={async () => {
              // Класс `undoable`: убираем сразу, вернуть можно из тоста.
              // Бейдж при удалении гаснет — после отмены его выпускают заново.
              const index = (useEditor.getState().warehouse.staff ?? []).findIndex(
                (x) => x.id === m.id,
              );
              const res = await remove.run();
              if (!res.ok) notify("error", res.error);
              else
                notify("success", "staff.removed", {
                  vars: { name: m.name },
                  undo: () => restore(m, Math.max(0, index)),
                });
            }}
            disabled={remove.pending}
            title={t("staff.remove")}
            aria-label={t("staff.remove")}
            className="md:opacity-0 md:focus-visible:opacity-100 md:group-hover/row:opacity-100"
          >
            <Trash2 />
          </Button>
        </div>
      </Td>
    </Tr>
  );
}
