import type { ReactNode } from "react";
import { card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { SECTIONS } from "./sections";

/** Тире, предлоги и единицы держатся за соседнее слово: без висячих хвостов. */
const glue = (s: string) =>
  s
    .replace(/ —/g, "\u00a0—")
    .replace(/(\d) (?=px|шт|мс)/g, "$1\u00a0")
    .replace(/(^|[\s(«])([а-яё]{1,2}) /gi, "$1$2\u00a0");

const TITLES = new Map(SECTIONS.flatMap((s) => [s, ...s.items]).map((x) => [x.id, x.title]));

/** Раздел страницы: крупный заголовок и пункты под ним. */
export function Part({ id, lead, children }: { id: string; lead: string; children: ReactNode }) {
  return (
    <section id={id} data-spy className="scroll-mt-20 border-t border-border pt-10 md:scroll-mt-8">
      <h2 className="text-2xl font-heading">{TITLES.get(id)}</h2>
      <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
        {glue(lead)}
      </p>
      <div className="mt-8 flex flex-col gap-12">{children}</div>
    </section>
  );
}

/** Пункт раздела: что это, когда брать, живой пример. `code` — имя в коде. */
export function Item({
  id,
  code,
  text,
  children,
}: {
  id: string;
  code?: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <section id={id} data-spy className="flex min-w-0 scroll-mt-20 flex-col gap-4 md:scroll-mt-8">
      <div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-lg font-heading">{TITLES.get(id)}</h3>
          {code && <code className="font-mono text-xs text-muted-foreground">{code}</code>}
        </div>
        <p className="mt-1.5 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
          {glue(text)}
        </p>
      </div>
      {children}
    </section>
  );
}

/** Рамка с живыми компонентами. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn(card(), "flex min-w-0 flex-wrap items-center gap-3 md:p-6", className)}>
      {children}
    </div>
  );
}

/** Строка примера: подпись слева, компоненты справа. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2">
      <span className="w-full text-xs text-muted-foreground md:w-32">{label}</span>
      {children}
    </div>
  );
}

/** Список правил: строка — одно правило. */
export function Rules({ items }: { items: [string, string][] }) {
  return (
    <dl className={cn(card({ pad: "none" }), "divide-y divide-border")}>
      {items.map(([name, text]) => (
        <div key={name} className="grid gap-1 px-4 py-3 text-sm md:grid-cols-[180px_1fr] md:gap-6">
          <dt className="font-medium">{name}</dt>
          <dd className="leading-relaxed text-muted-foreground">{glue(text)}</dd>
        </div>
      ))}
    </dl>
  );
}
