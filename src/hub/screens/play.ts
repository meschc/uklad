import { useEditor } from "@/lib/store";
import { workstationRepository } from "@/lib/data";
import { translate, type MsgKey } from "@/lib/i18n";
import { badgeCode } from "@/lib/workstation";
import type { Act } from "./types";

/**
 * Проиграть действия кадра на живом экране. Скан — нажатия клавиш в документ,
 * как у сканера ТСД в режиме клавиатуры: его ловит `useScannerInput`, а не
 * поле ввода, поэтому кадры переживут и экран без поля. Ошибка называет
 * номер и суть действия: по ней видно, какой кадр сломала правка экрана.
 */
export async function play(acts: Act[], wait: (ms: number) => Promise<void> = sleep) {
  const t = (key: MsgKey) => translate("ru", key);
  for (const [i, act] of acts.entries()) {
    const fail = (why: string): never => {
      throw new Error(`действие ${i + 1} (${describe(act)}): ${why}`);
    };
    if ("bind" in act) {
      const name = t(`ws.station.${act.bind}` as MsgKey);
      const res = await workstationRepository.addDevice(name, act.bind);
      if (!res.ok) fail(t(res.error as MsgKey));
    } else if ("badge" in act) {
      const m = (useEditor.getState().warehouse.staff ?? []).find((x) => x.role === act.badge);
      scan(m ? badgeCode(m.id) : fail(`в посеве нет сотрудника «${act.badge}»`));
    } else if ("scan" in act) {
      const code = typeof act.scan === "string" ? act.scan : act.scan(useEditor.getState());
      scan(code ?? fail("нечего сканировать: в посеве нет такого кода"));
    } else {
      const own = typeof act.tap === "function" ? act.tap(useEditor.getState()) : undefined;
      const label = typeof act.tap === "function" ? (own ?? "—") : t(act.tap);
      // Карточка (поставка) начинается со своего названия, кнопка совпадает целиком.
      const find = () =>
        [...document.querySelectorAll("button")].find((b) => {
          const text = b.textContent?.trim();
          return own ? text?.startsWith(own) : text === label;
        });
      // Кнопка появляется после ответа на прошлое действие: ждём до двух секунд.
      for (let n = 0; n < 20 && !find(); n++) await wait(100);
      (find() ?? fail(`на экране нет кнопки «${label}»`)).click();
    }
    // Экран отвечает на скан асинхронно (репозиторий — Promise, куски экрана
    // грузятся лениво): ждём, пока он перестанет меняться.
    await settle(wait);
  }
}

/**
 * Дошёл ли кадр до своего шага: на экране появился текст `see`. Ищем самый
 * длинный кусок между подстановками `{…}` — имя товара и коды тары в посеве
 * свои. Ждём до трёх секунд: вспышка «принято» сначала закрывает подсказку.
 */
export async function missing(see: MsgKey, wait: (ms: number) => Promise<void> = sleep) {
  const text = translate("ru", see)
    .split(/\{[^}]*\}/)
    .map((x) => x.trim())
    .sort((a, b) => b.length - a.length)[0];
  for (let n = 0; n < 30; n++) {
    if (document.body.textContent?.includes(text)) return null;
    await wait(100);
  }
  return `на экране нет «${text}»`;
}

/**
 * Дождаться, пока экран затихнет: 250 мс без изменений в DOM (часы смены
 * тикают раз в секунду и тишине не мешают), но не дольше четырёх секунд.
 * Фиксированная пауза не годится: в хабе восемь кадров грузятся разом, и
 * медленный кадр терял скан, пришедший раньше, чем экран был готов.
 */
export async function settle(wait: (ms: number) => Promise<void> = sleep) {
  let last = performance.now();
  const seen = new MutationObserver(() => (last = performance.now()));
  seen.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const start = performance.now();
  try {
    do await wait(50);
    while (performance.now() - last < 250 && performance.now() - start < 4000);
  } finally {
    seen.disconnect();
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const describe = (act: Act) =>
  "scan" in act
    ? `скан ${typeof act.scan === "string" ? act.scan : "из посева"}`
    : "tap" in act
      ? `кнопка ${typeof act.tap === "string" ? act.tap : "из посева"}`
      : "bind" in act
        ? `привязка к столу ${act.bind}`
        : `бейдж «${act.badge}»`;

/**
 * Код сканера: символы подряд без пауз и Enter в конце. Сканер ТСД — это
 * клавиатура: есть на экране поле скана — код печатается в него, нет — его
 * ловит `useScannerInput` на документе. Поле берём любое, а не только то, что
 * в фокусе: в хабе кадров много, фокус у одного, а скан нужен каждому.
 */
function scan(code: string) {
  const field =
    document.activeElement instanceof HTMLInputElement
      ? document.activeElement
      : document.querySelector<HTMLInputElement>("input:not([type=hidden]):not([disabled])");
  if (field) {
    // React следит за значением через свой сеттер: ставим через прототип.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, code);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return;
  }
  for (const key of [...code, "Enter"])
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}
