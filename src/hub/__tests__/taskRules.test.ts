import { describe, expect, it } from "vitest";
import type { HubMap, Task } from "../data";
import { doneSteps, dueWord, openTasks } from "../taskRules";

const now = new Date(2026, 11, 28, 23, 30);
const task = (id: string, more: Partial<Task> = {}): Task => ({
  id,
  title: id,
  steps: [{ id: "a", title: "шаг" }],
  ...more,
});
const map = (tasks: Task[], marks: HubMap["marks"] = []) => ({ tasks, marks }) as HubMap;

describe("задачи Кирилла", () => {
  it("близкий срок поднимает задачу, далёкий — нет", () => {
    const list = openTasks(
      map([
        task("vazhnaya", { order: 1 }),
        task("dalekaya", { order: 3, due: "2027-02-01" }),
        task("gorit", { order: 9, due: "2026-12-29" }),
      ]),
      now,
    );
    expect(list.map((t) => t.id)).toEqual(["gorit", "vazhnaya", "dalekaya"]);
  });

  it("готовые и отложенные в очередь не попадают", () => {
    const marks = [{ id: "sdelana", a: "2026-12-28" }];
    const list = openTasks(
      map([task("sdelana"), task("potom", { later: "после запуска" })], marks),
      now,
    );
    expect(list).toEqual([]);
  });

  it("закрытая целиком уходит из очереди без отметок шагов и возвращается", () => {
    const t = task("lishnyaya", { due: "2026-12-29" });
    const closed = map([t], [{ id: "lishnyaya", _closed: "2026-12-28" }]);
    expect(openTasks(closed, now)).toEqual([]);
    expect(doneSteps(closed, t).size).toBe(0);
    expect(openTasks(map([t], [{ id: "lishnyaya" }]), now)).toEqual([t]);
  });

  it("задача с датой начала ждёт своего дня и сама встаёт в очередь", () => {
    const m = map([task("schet", { from: "2027-01-01" })]);
    expect(openTasks(m, now)).toEqual([]);
    expect(openTasks(m, new Date(2027, 0, 1, 9))).toHaveLength(1);
  });

  it("срок считается по календарным дням, а не по часам", () => {
    expect(dueWord("2026-12-28", now)).toBe("сегодня");
    expect(dueWord("2026-12-29", now)).toBe("завтра");
    expect(dueWord("2026-12-23", now)).toMatch(/^просрочено/);
  });
});
