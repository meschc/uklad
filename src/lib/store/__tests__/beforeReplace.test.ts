import { describe, expect, it } from "vitest";
import { beforeReplace } from "../serverSync";

// Что делать с копией в браузере перед заменой снимком сервера
// (l-sync-note-fresh-login: в чистом браузере после первого входа выходило
// «ваши незаписанные правки отложены», хотя правок не было).
describe("копия в браузере перед снимком сервера", () => {
  it("чистый браузер (пометки нет) — посев демо не откладывается", () => {
    expect(beforeReplace(null, false)).toBe("keep");
  });

  it("после выхода (пустая пометка) — тоже нечего откладывать", () => {
    expect(beforeReplace({ orgId: "", version: 0, dirty: false }, false)).toBe("keep");
  });

  it("свои незаписанные правки откладываются", () => {
    expect(beforeReplace({ orgId: "o1", email: "a@b", version: 3, dirty: true }, true)).toBe(
      "defer",
    );
  });

  it("своя чистая копия — не откладывается", () => {
    expect(beforeReplace({ orgId: "o1", email: "a@b", version: 3, dirty: false }, true)).toBe(
      "keep",
    );
  });

  it("копия другого человека убирается вместе с отложенной раньше", () => {
    expect(beforeReplace({ orgId: "o2", email: "x@y", version: 1, dirty: true }, false)).toBe(
      "drop",
    );
  });
});
