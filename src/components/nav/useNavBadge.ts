import { countUnread, useEditor, visibleChatPartners } from "@/lib/store";
import { useOpenTaskCount } from "@/components/fulfillment/useTaskRows";
import { useNow } from "@/components/workstation/useNow";
import type { AppView } from "@/lib/types";

/**
 * Счётчик у пункта меню: на «Заданиях» — то же число, что на чипе «Все
 * активные» (`useOpenTaskCount`), на «Чате» — непрочитанное. Один на рельс и на нижнюю панель
 * телефона, чтобы цифры в двух меню не разъехались.
 */
export function useNavBadge(): (view: AppView) => number {
  const openTasks = useOpenTaskCount(useNow(60_000));
  // Чат считаем по тем же перепискам, что человек в чате и увидит: продавцу
  // видна одна, складу — все (см. visibleChatPartners).
  const unreadChats = useEditor((s) =>
    countUnread(s.chats, s.session.user.role, visibleChatPartners(s)),
  );
  return (view) => {
    if (view === "tasks") return openTasks;
    if (view === "chat") return unreadChats;
    return 0;
  };
}
