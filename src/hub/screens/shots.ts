import { PACK } from "./pack";
import { PICK } from "./pick";
import { RECEIVE } from "./receiving";
import { SHIP } from "./ship";
import { SORT } from "./sort";
import type { ShotGroup } from "./types";

/** Все экраны столов в порядке пути товара. Новый стол — свой файл и строка здесь. */
export const GROUPS: ShotGroup[] = [RECEIVE, PICK, PACK, SORT, SHIP];

export function findShot(group: string, shot: string) {
  const g = GROUPS.find((x) => x.id === group);
  const s = g?.shots.find((x) => x.id === shot);
  return g && s ? { group: g, shot: s } : null;
}

/** Группы экранов, которые показывают этот шаг процесса (по операциям стола). */
export const groupsForOps = (ops: string[] | undefined) =>
  GROUPS.filter((g) => ops?.some((o) => g.ops.includes(o)));
