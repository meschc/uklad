import { hasCabinetServer } from "../data/api";
import { authRepository } from "../data/authRepository";
import { deskOps } from "../data/opQueue";
import { useEditor } from "./index";
import { wipeCompanyCopy } from "./leave";
import { holdsCompanyCopy } from "./serverSync";
import { boundDevice } from "./workstation.slice";

/**
 * Кабинет открыли, а сессии на сервере уже нет: копию компании на этом
 * компьютере стираем, как при «Выйти» (решение Кирилла 29.11, п. 2.7). На
 * общем складском компьютере иначе следующий человек читал бы чужой кабинет
 * через инструменты браузера, даже не входя.
 *
 * Только при открытии страницы: сессия, кончившаяся в открытой вкладке, копию
 * не трогает — за экраном тот же человек, и незаписанное уйдёт, когда он
 * войдёт снова (`sessionLost`). Нет связи или сервер ответил ошибкой — не
 * трогаем: работа без сети идёт по копии. Стол не трогаем вовсе: его очередь
 * сканов — единственная копия работы склада (`opQueue.ts`).
 *
 * Страница перезагружается тем же адресом, а не уходит на вход: ссылка из
 * письма (`#invite=`, `?view=`) должна открыться и после стирания.
 *
 * `true` — копия стёрта и страница перезагружается: рисовать кабинет не нужно.
 */
export async function dropOrphanCopy(): Promise<boolean> {
  if (!hasCabinetServer || !holdsCompanyCopy()) return false;
  if (boundDevice(useEditor.getState()) || deskOps.pending().count > 0) return false;
  const me = await authRepository.me();
  if (!me.ok || me.data !== null) return false;
  wipeCompanyCopy();
  window.location.reload();
  return true;
}
