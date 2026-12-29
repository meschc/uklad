import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { UkladLockup } from "@/components/brand/UkladLockup";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { Segmented } from "@/components/ui/segmented";
import { applyTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Base } from "./Base";
import { Brand, RulesPart } from "./Brand";
import { Colors } from "./Colors";
import { Controls } from "./Controls";
import { Data } from "./Data";
import { Messages } from "./Messages";
import { SECTIONS } from "./sections";

/** Пункт, который сейчас читают: последний, чей верх ушёл за верх экрана. */
function useSpy(): string {
  const [active, setActive] = useState(SECTIONS[0].id);
  useEffect(() => {
    const read = () => {
      const all = [...document.querySelectorAll<HTMLElement>("[data-spy]")];
      const passed = all.filter((el) => el.getBoundingClientRect().top < 140);
      const end = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4;
      const now = end ? all.at(-1) : passed.at(-1);
      setActive(now?.id ?? SECTIONS[0].id);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  return active;
}

/**
 * Ссылка на пункт (`/ds#button`): до отрисовки прокручивать было не к чему, а
 * загрузка шрифта сдвигает высоты, поэтому второй раз — когда он пришёл.
 */
function useOpenAtHash() {
  useEffect(() => {
    const id = location.hash.slice(1);
    if (!id) return;
    const go = () => document.getElementById(id)?.scrollIntoView();
    go();
    void document.fonts?.ready.then(go);
  }, []);
}

const LINK =
  "flex items-center rounded-lg px-3 text-sm transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-8 max-md:min-h-11";
const NEON = "bg-primary/10 text-primary ring-1 ring-inset ring-primary/30";

/** Меню-дерево: раскрыт раздел, который читают; на телефоне раскрыты все. */
function Tree({ active, all, onGo }: { active: string; all?: boolean; onGo?: () => void }) {
  return (
    <nav aria-label="Разделы" className="flex flex-col gap-0.5">
      {SECTIONS.map((s) => {
        const here = s.id === active || s.items.some((i) => i.id === active);
        return (
          <div key={s.id}>
            <a
              href={`#${s.id}`}
              onClick={onGo}
              aria-current={s.id === active ? "location" : undefined}
              className={cn(LINK, "font-medium", s.id === active ? NEON : "hover:bg-menu-hover")}
            >
              {s.title}
            </a>
            {(here || all) && (
              <div className="my-0.5 flex animate-expand-in flex-col gap-0.5 pl-3">
                {s.items.map((i) => (
                  <a
                    key={i.id}
                    href={`#${i.id}`}
                    onClick={onGo}
                    aria-current={i.id === active ? "location" : undefined}
                    className={cn(
                      LINK,
                      i.id === active
                        ? NEON
                        : "text-menu-muted hover:bg-menu-hover hover:text-menu-foreground",
                    )}
                  >
                    {i.title}
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function App() {
  const active = useSpy();
  useOpenAtHash();
  const [menu, setMenu] = useState(false);
  // Тему до первой отрисовки поставил скрипт в `ds/index.html`. Выбор здесь
  // никуда не пишется: память браузера под этим адресом принадлежит кабинету.
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.classList.contains("dark") ? "dark" : "light",
  );
  const pick = (next: "light" | "dark") => {
    applyTheme(next);
    setTheme(next);
  };
  const themes = (
    <Segmented
      ariaLabel="Тема"
      value={theme}
      onChange={pick}
      options={[
        { value: "light", label: "Светлая" },
        { value: "dark", label: "Тёмная" },
      ]}
    />
  );
  return (
    <div className="min-h-full bg-shell md:py-2 md:pl-60 md:pr-2">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-6 overflow-y-auto p-4 text-menu-foreground md:flex">
        <a href="/" aria-label="На сайт Уклада" className="w-fit rounded-lg">
          <UkladLockup onMenu />
        </a>
        <Tree active={active} />
        <div className="mt-auto">{themes}</div>
      </aside>
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border bg-background px-4 py-2 md:hidden">
        <a href="/" aria-label="На сайт Уклада">
          <UkladLockup />
        </a>
        <Button variant="ghost" size="icon" aria-label="Разделы" onClick={() => setMenu(true)}>
          <Menu />
        </Button>
      </header>
      {menu && (
        <DialogShell scroll sheet onClose={() => setMenu(false)}>
          <DialogHeader>
            <h2 className="font-heading">Разделы</h2>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Закрыть"
              onClick={() => setMenu(false)}
            >
              <X />
            </Button>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <Tree active={active} all onGo={() => setMenu(false)} />
          </div>
        </DialogShell>
      )}
      <main className="bg-background md:rounded-2xl md:border md:border-border">
        <div
          // Смена темы пересобирает страницу: значения цветов снимаются заново.
          key={theme}
          className="mx-auto flex max-w-[860px] flex-col gap-16 px-4 pb-24 pt-10 md:px-10 md:pt-14"
        >
          <div>
            <h1 className="text-4xl font-heading tracking-tight">Дизайн-система</h1>
            <p className="mt-4 max-w-[60ch] leading-relaxed text-muted-foreground">
              Из чего собраны сайт, кабинет и хаб Уклада. Цвета, размеры и компоненты взяты прямо из
              кода, поэтому страница обновляется вместе с продуктом.
            </p>
            <div className="mt-6 md:hidden">{themes}</div>
          </div>
          <Colors />
          <Base />
          <Controls />
          <Data />
          <Messages />
          <Brand />
          <RulesPart />
        </div>
      </main>
    </div>
  );
}
