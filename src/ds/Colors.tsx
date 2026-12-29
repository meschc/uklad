import { useEffect, useState } from "react";
import css from "../index.css?raw";
import { card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useMeasured } from "./measure";
import { Item, Part } from "./parts";
import { ROLES, readTokens, toHex, tokenColor, type Token } from "./tokens";

const TOKENS = new Map(readTokens(css).map((t) => [t.name, t]));

const TEXT: Record<string, string> = {
  "color-roles":
    "Цвет назван по роли, а не по оттенку. Синий ведёт, жёлтый просит внимания, красный предупреждает об ошибке или удалении.",
  "color-surfaces": "Слои от фона до меню. У каждого слоя свой цвет текста.",
  "color-lines": "Рамка одна, у внешней поверхности. Внутри карточки блоки делит отступ.",
  "color-shell": "Экран лежит окном на сером поле, меню — на том же поле.",
  "color-tags":
    "Палитра метро. Только метки: пилюля на карточке, точка у темы. Кнопки и фоны этими цветами не красим.",
  "color-plan": "Цвета редактора плана: сетка, пол и модули.",
};

function Swatch({ token, role }: { token: Token; role: string }) {
  const [ref, hex] = useMeasured<HTMLSpanElement>((el) =>
    toHex(getComputedStyle(el).backgroundColor),
  );
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    navigator.clipboard?.writeText(`--${token.name}`).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <button
      type="button"
      onClick={copy}
      title="Скопировать имя"
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-fast hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span
        ref={ref}
        className="size-9 shrink-0 rounded-md ring-1 ring-inset ring-foreground/10"
        style={{ background: tokenColor(token) }}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{role}</span>
        <span className="mt-1 block truncate font-mono text-xs text-muted-foreground">
          {copied ? "Скопировано" : `--${token.name}`}
        </span>
      </span>
      <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{hex}</span>
    </button>
  );
}

export function Colors() {
  return (
    <Part
      id="color"
      lead="Палитра одна на сайт, кабинет и хаб. Значения сняты с этой страницы: переключите тему, и они сменятся. Нажмите на цвет, чтобы скопировать имя."
    >
      {ROLES.map((g) => (
        <Item key={g.id} id={g.id} text={TEXT[g.id]}>
          <div
            className={cn(
              card({ pad: "none" }),
              "grid overflow-hidden py-1.5 lg:grid-cols-2 lg:gap-x-2",
            )}
          >
            {Object.entries(g.tokens).map(([name, role]) => {
              const token = TOKENS.get(name);
              return token && <Swatch key={name} token={token} role={role} />;
            })}
          </div>
        </Item>
      ))}
    </Part>
  );
}
