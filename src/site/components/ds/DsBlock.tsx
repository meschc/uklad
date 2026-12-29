import type { ReactNode } from "react";

/** Раздел страницы /ds: заголовок, одно правило словами и живой образец. */
export function DsBlock({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-hairline py-10">
      <h2 className="text-2xl font-heading tracking-[-0.02em]">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{note}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}
