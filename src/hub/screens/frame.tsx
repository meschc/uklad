import React from "react";
import ReactDOM from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkstationScreen } from "@/components/workstation/WorkstationScreen";
import { muteBeeps } from "@/lib/beep";
import { findShot } from "./shots";
import { missing, play, settle } from "./play";
import "../../index.css";

/**
 * Один кадр «Экранов стола» (`/screen.html?embed&g=pack&s=item`): настоящий
 * стол на демо-посеве. `embed` держит посев в памяти (`lib/store`): кадр не
 * пишет в localStorage и не видит ничего, кроме демо. Хаб показывает кадр во
 * фрейме размера ТСД; «Повторить» — перезагрузка фрейма, действия заново.
 */
const params = new URLSearchParams(location.search);
const found = findShot(params.get("g") ?? "", params.get("s") ?? "");

// Стол сам держит фокус в поле скана. В хабе это мешало: кадр забирал его у
// поиска и прокручивал страницу. Фокус берём, только если в кадр нажали.
const focus = HTMLElement.prototype.focus;
HTMLElement.prototype.focus = function (options) {
  if (parent === window || parent.document.activeElement === window.frameElement)
    focus.call(this, { ...options, preventScroll: true });
};

// Пока кадр идёт к своему шагу, он молчит; дальше нажатия в кадре звучат.
muteBeeps(true);
addEventListener("pointerdown", () => muteBeeps(false));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TooltipProvider>
      <div className="h-screen">
        <WorkstationScreen />
      </div>
    </TooltipProvider>
  </React.StrictMode>,
);

// Сломанный кадр говорит об этом на самом кадре: хаб показывает текст ошибки.
const tell = (error?: string) => parent.postMessage({ type: "uklad:shot", error }, location.origin);
if (!found) tell("Такого кадра нет");
else
  void settle()
    .then(() => play(found.shot.acts))
    .then(() => missing(found.shot.see))
    .then(
      (why) => tell(why ?? undefined),
      (e: Error) => tell(e.message),
    );
