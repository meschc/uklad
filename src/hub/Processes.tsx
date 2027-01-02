import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogShell } from "@/components/ui/dialog-shell";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { Call, CodeFacts } from "./codeFacts";
import { loadFacts, STATUS_WORD, type HubMap } from "./data";
import { PROCESSES } from "./flows";
import type { Process, Step } from "./flows/types";
import { ProcessPoster } from "./ProcessPoster";
import { dataName, fill, permOf, question, tableName, whoOf } from "./processText";
import { Crumbs, TILES } from "./ui";
import { ProcessSearch } from "./ProcessSearch";
import { ALL, SCREENS, screensOf } from "./findProcess";
import { DeviceSwitch, Screens, StepScreens, type Device } from "./DeskScreens";
import { groupsForOps } from "./screens/shots";

/**
 * «Процессы» (Кирилл 28.12): как на самом деле работает каждый процесс Уклада.
 * Слова и порядок шагов — `flows/`, связи, права и сроки читаются из кода
 * при каждом открытии (`codeFacts.ts`) и раз в минуту, пока экран открыт.
 */
export function Processes({
  map,
  at,
  onGo,
  onNode,
  onTable,
}: {
  map: HubMap | null;
  at: string;
  onNode: (id: string) => void;
  onGo: (n: string) => void;
  onTable: (id: string) => void;
}) {
  const [facts, setFacts] = useState<CodeFacts | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () =>
      loadFacts().then(
        (f) => {
          setFacts(f);
          setError("");
        },
        (e: Error) => setError(e.message),
      );
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  const statusOf = (node?: string) => map?.nodes.find((n) => n.id === node)?.status;
  const onMap = (s: Step) => {
    const status = statusOf(s.node);
    return status ? STATUS_WORD[status] : "ещё нет";
  };
  const [id, stepId, shotId] = at.split("/");
  // Один выбор на окно этапа и «Все сразу»: сравнивают экраны одного устройства.
  const [picked, setDevice] = useState<Device | null>(null);
  const p = PROCESSES.find((x) => x.id === id);
  const step = p?.steps.find((s) => s.id === stepId);
  const problem = error && (
    <p role="alert" className="mb-3 text-sm text-destructive">
      Связи из кода не прочитались: {error}
    </p>
  );
  if (!facts) return problem || <p className="text-sm text-muted-foreground">Читаю код…</p>;
  if (!p)
    return (
      <>
        {problem}
        <List facts={facts} onGo={onGo} />
      </>
    );
  const screens = screensOf(p);
  // Пока не выбрали сами — то, на чём работают: пакуют только за компьютером
  // (Кирилл 02.01.2027), остальное с ТСД в руке.
  const shownHere = step
    ? groupsForOps(step.ops)
    : screens.filter((g, i) => (shotId ? shotId === ALL || shotId.startsWith(`${g.id}.`) : !i));
  const device =
    picked ?? (shownHere.length > 0 && shownHere.every((g) => g.desktop) ? "desktop" : "tsd");
  const onScreens = stepId === SCREENS && screens.length > 0;
  const head = (
    <ProcessHead process={p} onGo={onGo} screens={screens.length > 0} onScreens={onScreens}>
      {problem}
    </ProcessHead>
  );
  if (onScreens)
    return (
      <div className="flex flex-col gap-6 px-6 pb-6">
        <div className="sticky top-0 z-10 -mx-6 border-b border-border bg-background">{head}</div>
        {shotId === ALL ? (
          <>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => onGo(`${p.id}/${SCREENS}`)}>
                По одному
              </Button>
              <DeviceSwitch value={device} onChange={setDevice} />
            </div>
            <Screens groups={screens} device={device} />
          </>
        ) : (
          <StepScreens
            page
            groups={screens}
            at={shotId}
            device={device}
            onDevice={setDevice}
            onPick={(x) => onGo(`${p.id}/${SCREENS}/${x}`)}
            onAll={() => onGo(`${p.id}/${SCREENS}/${ALL}`)}
          />
        )}
      </div>
    );
  return (
    <>
      {/* key: у каждой схемы своё место холста и свои сдвинутые карточки. */}
      <ProcessPoster
        key={p.id}
        process={p}
        facts={facts}
        onMap={onMap}
        selected={step?.id}
        onStep={(s) => onGo(`${p.id}/${s}`)}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0">{head}</div>
      {step && (
        <StepPanel
          process={p}
          step={step}
          shot={shotId}
          device={device}
          onDevice={setDevice}
          facts={facts}
          status={step.node ? onMap(step) : ""}
          onClose={() => onGo(p.id)}
          onGo={onGo}
          onNode={onNode}
          onTable={onTable}
        />
      )}
    </>
  );
}

/** Шапка процесса: где мы, схема или экраны, поиск и другой процесс. */
function ProcessHead(props: {
  process: Process;
  screens: boolean;
  onScreens: boolean;
  onGo: (n: string) => void;
  children: ReactNode;
}) {
  const { process: p, onGo } = props;
  return (
    <div className="flex items-start justify-between gap-4 p-4">
      <div className="pointer-events-auto rounded-lg bg-background/90 px-2 py-1">
        <Crumbs path={[{ label: "Все процессы", to: "root" }]} onGo={onGo} />
        <h1 className="text-xl font-semibold tracking-tight">{p.title}</h1>
        <p className="max-w-xl text-sm text-muted-foreground">{p.sub}</p>
        {props.children}
      </div>
      <div className="pointer-events-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
        {props.screens && (
          <Segmented
            ariaLabel="Что показать"
            value={props.onScreens ? "screens" : "scheme"}
            options={[
              { value: "scheme", label: "Схема" },
              { value: "screens", label: "Экраны" },
            ]}
            onChange={(v) => onGo(v === "screens" ? `${p.id}/${SCREENS}` : p.id)}
          />
        )}
        <ProcessSearch onGo={onGo} />
        <Select
          className="w-64"
          aria-label="Другой процесс"
          value={p.id}
          onChange={(e) => onGo(e.target.value)}
        >
          {groupsOf().map(([g, list]) => (
            <optgroup key={g} label={g}>
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
    </div>
  );
}

const groupsOf = () =>
  [...new Set(PROCESSES.map((p) => p.group))].map(
    (g) => [g, PROCESSES.filter((p) => p.group === g)] as const,
  );
const READY = { part: "наполовину", none: "ещё нет" } as const;

function List({ facts, onGo }: { facts: CodeFacts; onGo: (n: string) => void }) {
  // «Из чего состоит склад» — устройство, а не процесс: в счёт не идёт.
  const flows = PROCESSES.filter((p) => p.id !== "parts");
  const count = (ready?: Process["ready"]) => flows.filter((p) => p.ready === ready).length;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          Всего процессов {flows.length}. Работают {count()}, сделаны наполовину {count("part")},
          ещё нет {count("none")}.
        </p>
        <ProcessSearch onGo={onGo} />
      </div>
      {facts.loose.length > 0 && (
        <section>
          <h2 className="text-base font-heading">Ещё не на схеме</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Эти действия в коде уже есть, а места на схеме у них пока нет.
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {facts.loose.map((x) => (
              <li key={x} className="rounded-md bg-warning/10 px-2 py-1 font-mono text-xs">
                {x}
              </li>
            ))}
          </ul>
        </section>
      )}
      {groupsOf().map(([g, list]) => (
        <section key={g}>
          <h2 className="text-base font-heading">{g}</h2>
          <div className={TILES}>
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onGo(p.id)}
                className="rounded-xl flex flex-col gap-3 border border-border bg-card p-4 text-left transition-colors hover:border-primary"
              >
                <span className="flex w-full items-start justify-between gap-3">
                  <span className="text-sm font-heading leading-snug">{p.title}</span>
                  {p.ready && (
                    <span className="shrink-0 text-xs text-warning-ink">{READY[p.ready]}</span>
                  )}
                </span>
                <Strip process={p} />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Ход процесса в одну строку: значки шагов по порядку. */
function Strip({ process: p }: { process: Process }) {
  const main = p.steps.filter((s) => s.n);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {(main.length ? main : p.steps).map((s) => (
        <span
          key={s.id}
          title={s.title}
          className={cn(
            "flex size-7 items-center justify-center rounded-md",
            s.tone === "todo"
              ? "border border-dashed border-warning-ink/50 text-warning-ink"
              : "bg-primary/10 text-primary",
          )}
        >
          <s.icon className="size-3.5" />
        </span>
      ))}
    </span>
  );
}

function StepPanel(props: {
  process: Process;
  step: Step;
  /** Открытый экран этапа: `<схема>/<шаг>/<кадр>`. */
  shot?: string;
  device: Device;
  onDevice: (d: Device) => void;
  facts: CodeFacts;
  status: string;
  onClose: () => void;
  onGo: (n: string) => void;
  onNode: (id: string) => void;
  onTable: (id: string) => void;
}) {
  const { process: p, step: s, facts, onClose, onGo, onNode, onTable } = props;
  // Шаг, который делают за столом, показывает свои экраны (папка `screens/`).
  const screens = groupsForOps(s.ops);
  const deeper = PROCESSES.find((x) => x.id === s.opens);
  const code = facts.steps[`${p.id}/${s.id}`];
  const perm = permOf(s, facts);
  const able = perm
    ? ["Владелец", ...facts.roles.filter((r) => r.perms.includes(perm)).map((r) => r.name)]
    : [];
  return (
    <DialogShell
      size={screens.length > 0 && props.device === "desktop" ? "3xl" : "lg"}
      scroll
      onClose={onClose}
    >
      <DialogHeader>
        <h2 className="text-sm font-semibold">
          {s.n ? `${s.n}. ` : ""}
          {s.title}
        </h2>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Закрыть" onClick={onClose}>
          <X />
        </Button>
      </DialogHeader>
      <div className="flex flex-col gap-6 overflow-y-auto px-5 py-4 text-sm">
        {/* Экраны первыми: ради них этап и открывают, рамка должна влезть без прокрутки. */}
        {screens.length > 0 && (
          <StepScreens
            groups={screens}
            at={props.shot}
            device={props.device}
            onDevice={props.onDevice}
            onPick={(x) => onGo(`${p.id}/${s.id}/${x}`)}
            onAll={() => onGo(`${p.id}/${SCREENS}/${ALL}`)}
          />
        )}
        <div>
          <p className="leading-relaxed">{fill(s.more, facts)}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {deeper && (
              <Button size="sm" onClick={() => onGo(deeper.id)}>
                Открыть «{deeper.title}» <ArrowRight />
              </Button>
            )}
            <AskButton text={question(p.title, s)} />
          </div>
        </div>
        <Block title="Кто может">
          <p>{able.length ? able.join(", ") : whoOf(s, facts)}</p>
        </Block>
        {s.node && (
          <Block title="Это ещё не сделано">
            <button type="button" className="text-primary" onClick={() => onNode(s.node!)}>
              На карте: {props.status}
            </button>
          </Block>
        )}
        {s.risks && (
          <Block title="Что может пойти не так">
            <ul className="flex list-disc flex-col gap-1 pl-4">
              {s.risks.map((r) => (
                <li key={r}>{fill(r, facts)}</li>
              ))}
            </ul>
          </Block>
        )}
        {code && <CodeLinks code={code} notes={facts.tables} onTable={onTable} />}
      </div>
    </DialogShell>
  );
}

function CodeLinks(props: {
  code: CodeFacts["steps"][string];
  notes: Record<string, string>;
  onTable: (id: string) => void;
}) {
  const { code, notes, onTable } = props;
  const tables = (ids: string[]) =>
    ids.map((id) => (
      <button
        key={id}
        type="button"
        title={notes[id] || id}
        onClick={() => onTable(id)}
        className="rounded-md bg-muted px-2 py-1 text-xs hover:text-primary"
      >
        {tableName(id)}
      </button>
    ));
  return (
    <>
      {code.missing.length > 0 && (
        <p role="alert" className="text-destructive">
          В коде больше нет: {code.missing.join(", ")}. Схему пора поправить.
        </p>
      )}
      {(code.data.length > 0 || code.writes.length > 0) && (
        <Block title="Что меняет">
          <div className="flex flex-wrap gap-1.5">
            {code.data.map((d) => (
              <span key={d} className="rounded-md bg-primary/10 px-2 py-1 text-xs">
                {dataName(d)}
              </span>
            ))}
            {tables(code.writes)}
          </div>
        </Block>
      )}
      {code.reads.length > 0 && (
        <Block title="Куда смотрит">
          <div className="flex flex-wrap gap-1.5">{tables(code.reads)}</div>
        </Block>
      )}
      {code.calls.length > 0 && (
        <Block title={`Функции в коде, ${code.calls.length}`}>
          <ul className="flex flex-col">
            {code.calls.map((f) => (
              <CallRow key={`${f.file}#${f.name}`} call={f} />
            ))}
          </ul>
        </Block>
      )}
    </>
  );
}

function CallRow({ call: f }: { call: Call }) {
  return (
    <li className="border-b border-border py-2 last:border-0">
      {f.note && <p>{f.note}</p>}
      <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
        {f.name} · {f.file}
        {f.line ? `:${f.line}` : ""}
      </p>
    </li>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function AskButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setState("done"),
      () => setState("failed"),
    );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" variant="outline" onClick={() => void copy()}>
        {state === "done" ? <Check /> : <Copy />} Спросить про этот шаг
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {state === "done" && "Начало вопроса скопировано, вставь его в чат и допиши."}
        {state === "failed" && "Не скопировалось. Назови в чате процесс и шаг."}
      </span>
    </div>
  );
}
