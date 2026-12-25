import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { hasCabinetServer } from "../data/api";
import { groupArchive, mergeArchive, type ArchiveList, type Lists } from "../data/archiveLists";
import { historyRepository } from "../data/historyRepository";
import type { EditorState } from "./state";
import type { ReceivingEvent } from "../types";
import { liveReceipts } from "../recvUndo";
import { useEditor } from "./index";

/**
 * Окно истории (ADR 0010, потолок данных, шаг 3). Сервер отдаёт кабинету
 * живую работу и последние 7 дней, законченное старше — в архиве. Отчёты за
 * долгий период (аналитика, услуги, документы, персонал) подмешивают архив
 * к тому, что в сторе: `useWithArchive("requests")` вместо
 * `useEditor((s) => s.requests)`.
 *
 * Архив только читается и живёт в памяти: в сохранение кабинета он не
 * попадает (иначе потолок браузера вернулся бы), на сервер не пишется,
 * при перезагрузке забирается заново — один раз, когда его впервые
 * попросил отчёт. Демо без сервера держит всю историю в сторе, архива у
 * него нет.
 */

/** `closed` — этому входу архив не положен (не руководитель): отчёт за неделю. */
export type ArchiveStatus = "idle" | "loading" | "ready" | "failed" | "closed";

interface ArchiveState {
  status: ArchiveStatus;
  /** Компания, чей архив загружен: вход другой компанией берёт свой. */
  org: string | null;
  /** Склад → списки; пустая строка — списки всей компании (журнал смен). */
  lists: Record<string, Lists>;
}

const EMPTY: ArchiveState = { status: "idle", org: null, lists: {} };
const useArchive = create<ArchiveState>(() => EMPTY);

let inflight: Promise<void> | null = null;

/** Забрать архив, если его ещё нет. Без сервера и без входа паролем — нечего брать. */
export function ensureArchive(): Promise<void> {
  const org = useEditor.getState().session.orgId ?? null;
  const serverSession = useEditor.getState().session.source === "server";
  const cur = useArchive.getState();
  if (!hasCabinetServer || !serverSession || !org) return Promise.resolve();
  // Уже есть или едет — второй раз не берём; не доехал — пробуем снова.
  if (cur.org === org && cur.status !== "idle" && cur.status !== "failed") {
    return inflight ?? Promise.resolve();
  }
  useArchive.setState({ status: "loading", org, lists: {} });
  inflight = historyRepository.load().then((res) => {
    inflight = null;
    if (useArchive.getState().org !== org) return;
    if (!res.ok) return useArchive.setState({ status: "failed" });
    if (res.data === "forbidden") return useArchive.setState({ status: "closed", lists: {} });
    useArchive.setState({ status: "ready", lists: groupArchive(res.data) });
  });
  return inflight;
}

type ListOf<K extends ArchiveList> = EditorState[K] extends (infer T)[] ? T[] : never;

/**
 * Список активного склада вместе с архивом. Первый вызов забирает архив с
 * сервера; пока он едет, отчёт считает по окну (`useArchiveStatus` скажет,
 * что история догружается).
 */
export function useWithArchive<K extends ArchiveList>(key: K): ListOf<K> {
  const live = useEditor((s) => s[key]) as unknown as ListOf<K>;
  const wh = useEditor((s) => (key === "staffEvents" ? "" : s.warehouse.id));
  const archived = useArchive((s) => s.lists[wh]?.[key]);
  useEffect(() => {
    void ensureArchive();
  }, []);
  // Отменённый скан приёмки и сама отмена — не приёмка: ни в счёт, ни в
  // выработку, ни в акт (`liveReceipts`).
  return useMemo(() => {
    const all = mergeArchive(key, live, archived);
    return (
      key === "receivingEvents" ? liveReceipts(all as unknown as ReceivingEvent[]) : all
    ) as ListOf<K>;
  }, [key, live, archived]);
}

/** Как идёт загрузка архива: отчёт честно говорит, что считает не всё. */
export function useArchiveStatus(): ArchiveStatus {
  return useArchive((s) => s.status);
}

/**
 * Список склада вместе с архивом — не из экрана, а из команды: репозиторию
 * каталога нужно знать всю историю товара, а не последние 7 дней. Архив не
 * доехал — `null`: «истории нет» тут соврало бы, и товар с прошлыми счетами
 * удалился бы молча.
 */
export async function listWithArchive<K extends ArchiveList>(key: K): Promise<ListOf<K> | null> {
  await ensureArchive();
  const st = useArchive.getState();
  if (st.status === "failed" || st.status === "loading") return null;
  const live = useEditor.getState()[key] as unknown as ListOf<K>;
  const wh = key === "staffEvents" ? "" : useEditor.getState().warehouse.id;
  return mergeArchive(key, live, st.lists[wh]?.[key]) as ListOf<K>;
}
