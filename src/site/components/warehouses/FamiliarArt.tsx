/**
 * Рисунки блока «Знакомо?» — в одном стиле с `InsideArt` (Кирилл 28 дек), но
 * здесь боль, поэтому карточки лежат вразнобой: один товар с тремя разными
 * остатками, задача голосом без исполнителя, вопросы, которые копятся.
 */

const LEFT = "absolute left-1/2";

/** Один и тот же товар, а остаток в каждом источнике свой. */
export function ScatteredArt() {
  const rows = [
    { name: "Футболка, S", left: "120" },
    { name: "Футболка, M", left: "64" },
    { name: "Кружка", left: "?" },
    { name: "Рюкзак", left: "8" },
  ];
  return (
    <>
      <div
        className={`wh-art-card ${LEFT} top-7 -ml-[158px] h-[210px] w-[206px] rotate-[-5deg] overflow-hidden rounded-2xl`}
      >
        <p className="wh-muted border-b border-[var(--wh-line)] px-4 py-2.5 font-mono text-xs">
          остатки.xlsx
        </p>
        {rows.map((r) => (
          <p key={r.name} className="flex gap-3 border-b border-[var(--wh-line)] px-4 py-2">
            <span className="w-7 font-mono font-medium">{r.left}</span>
            <span className="wh-muted">{r.name}</span>
          </p>
        ))}
      </div>
      <div
        className={`wh-art-card ${LEFT} top-[116px] ml-3 h-[130px] w-[150px] rotate-[6deg] rounded-2xl px-4 py-3`}
      >
        <span className="wh-muted text-xs">Другая программа</span>
        <span className="mt-1.5 block">Футболка, S</span>
        <span className="block text-2xl font-semibold tracking-[-0.03em]">118</span>
      </div>
      <div
        className={`wh-art-glow ${LEFT} top-8 ml-0 whitespace-nowrap rounded-[20px_20px_20px_6px] px-4 py-2.5 text-[15px] font-medium`}
      >
        Вроде 96 штук
      </div>
    </>
  );
}

/** Высоты столбиков голосового сообщения. */
const WAVE = [6, 10, 16, 9, 20, 14, 24, 12, 18, 8, 14, 22, 11, 17, 7, 13, 9, 5];

/** Задачу сказали голосом, исполнителя и часов у неё нет. */
export function TasksArt() {
  return (
    <>
      <div className={`wh-art-card ${LEFT} top-[104px] -ml-[104px] w-[262px] rounded-2xl p-4`}>
        <span className="flex items-center gap-3">
          <i className="wh-muted grid size-9 shrink-0 place-items-center rounded-full bg-[var(--wh-line)] text-base font-medium not-italic">
            ?
          </i>
          <span>
            <span className="block text-[15px] font-medium">Собрать заказ</span>
            <span className="wh-muted">Кто взял, неизвестно</span>
          </span>
        </span>
        <span className="mt-3.5 flex justify-between border-t border-[var(--wh-line)] pt-3">
          <span className="wh-muted">Часы за смену</span>
          <span className="wh-muted font-mono">—:—</span>
        </span>
      </div>
      <div
        className={`wh-art-glow ${LEFT} top-7 -ml-[158px] flex items-center gap-3 rounded-[22px_22px_22px_6px] py-3 pl-3 pr-4`}
      >
        <i className="grid size-9 place-items-center rounded-full bg-[#fff]">
          <svg viewBox="0 0 12 12" className="ml-0.5 size-3.5 fill-[#2563EB]">
            <path d="M2.5 1.5v9l8-4.5Z" stroke="#2563EB" strokeLinejoin="round" />
          </svg>
        </i>
        <span className="flex items-center gap-[3px]">
          {WAVE.map((h, i) => (
            <i
              key={i}
              className={`w-[3px] rounded-full bg-[#fff] ${i > 6 ? "opacity-50" : ""}`}
              style={{ height: h }}
            />
          ))}
        </span>
        <span className="font-mono text-xs">0:47</span>
      </div>
    </>
  );
}

/** Вопросы клиентов ложатся стопкой, сверху счётчик непрочитанных. */
export function QuestionsArt() {
  const asks = [
    { from: "Р", text: "Где моя поставка?", place: "top-[124px] w-[248px] opacity-60" },
    { from: "М", text: "Когда отгрузка?", place: "top-[80px] w-[276px]" },
    { from: "К", text: "Сколько осталось?", place: "top-9 w-[304px]" },
  ];
  return (
    <>
      {asks.map((a, i) => (
        <div
          key={a.text}
          className={`wh-art-card ${LEFT} flex h-[68px] max-w-[88%] -translate-x-1/2 items-center gap-3 rounded-[20px] px-3.5 ${a.place}`}
        >
          <i className="wh-muted grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--wh-line)] font-semibold not-italic">
            {a.from}
          </i>
          <span className="flex-1 whitespace-nowrap text-[15px] font-medium">{a.text}</span>
          {i === asks.length - 1 && <span className="wh-muted text-xs">11:42</span>}
        </div>
      ))}
      <span className="wh-art-glow absolute left-[calc(50%+min(152px,44%)-22px)] top-6 grid h-8 min-w-8 place-items-center rounded-full px-2 font-semibold">
        12
      </span>
    </>
  );
}
