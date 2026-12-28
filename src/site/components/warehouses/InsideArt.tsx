import { isoBoxes, isoEmpty, isoHero } from "./isoScene";

/**
 * Микроиллюстрации четырёх функций (Кирилл 28 дек): один предмет крупно и со
 * светом, остальное тихое или срезано краем плашки. Подложка серая, детали
 * белые, акцент — фирменный градиент. Это картинки: смысл несёт текст под
 * ними, поэтому плашка скрыта от чтения с экрана.
 */

export function CellsArt() {
  return (
    <>
      <svg
        viewBox="-150 0 300 200"
        preserveAspectRatio="xMidYMid slice"
        className="wh-iso absolute inset-0 size-full"
      >
        <defs>
          <filter id="iso-blur" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
          <linearGradient id="iso-top" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#7CC0FF" />
            <stop offset="1" stopColor="#4C92FF" />
          </linearGradient>
          <linearGradient id="iso-left" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#2563EB" />
            <stop offset="1" stopColor="#3F86FA" />
          </linearGradient>
          <linearGradient id="iso-right" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#1A48C4" />
            <stop offset="1" stopColor="#2563EB" />
          </linearGradient>
        </defs>
        <g transform="translate(-22 -28)">
          {isoEmpty.map((d) => (
            <path key={d} d={d} className="wh-iso-empty" />
          ))}
          <path d={isoHero.pad} fill="#2563EB" fillOpacity="0.16" />
          <ellipse
            cx={isoHero.shadow[0]}
            cy={isoHero.shadow[1]}
            rx="34"
            ry="19"
            fill="#2563EB"
            fillOpacity="0.34"
            filter="url(#iso-blur)"
          />
          {isoBoxes.map((b) => (
            <g key={b.key}>
              <path d={b.left} className="wh-iso-left" />
              <path d={b.right} className="wh-iso-right" />
              <path d={b.top} className="wh-iso-top" />
              <path d={b.edge} className="wh-iso-edge" />
            </g>
          ))}
          <path d={isoHero.left} fill="url(#iso-left)" />
          <path d={isoHero.right} fill="url(#iso-right)" />
          <path d={isoHero.top} fill="url(#iso-top)" />
          <path d={isoHero.tape} fill="#E3F3FF" fillOpacity="0.6" />
          <path d={isoHero.edge} fill="none" stroke="#A9D6FF" strokeLinecap="round" />
        </g>
      </svg>
      <span className="wh-art-card absolute left-[min(56%,calc(100%-114px))] top-11 rounded-[10px] px-2.5 py-1.5 font-mono text-[12.5px] font-medium text-[var(--wh-blue)] dark:text-[#6DB6FF]">
        B-01-02-03
      </span>
    </>
  );
}

/** Полоса из делений: выработка читается, а сплошной черты нет. */
function Ticks({ total, done }: { total: number; done: number }) {
  return (
    <div className="mt-3 flex gap-[3px]">
      {Array.from({ length: total }, (_, i) => (
        <i
          key={i}
          className="h-4 flex-1 rounded-[2px]"
          style={{
            background:
              i < done
                ? `color-mix(in srgb, #5CB2FF ${Math.round((i / done) * 100)}%, #2563EB)`
                : "var(--wh-line)",
          }}
        />
      ))}
    </div>
  );
}

const AVATAR =
  "grid size-[30px] shrink-0 place-items-center rounded-full text-[11px] font-semibold lg:max-xl:hidden";

export function StaffArt() {
  return (
    <>
      <div className="wh-art-card absolute -right-12 left-[34px] top-[102px] h-32 rounded-2xl px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className={`${AVATAR} wh-muted bg-[var(--wh-line)]`}>ДК</span>
          <span className="leading-snug">
            <span className="block font-medium">Дарья Кузьмина</span>
            <span className="wh-muted text-xs">Приёмка</span>
          </span>
        </div>
        <Ticks total={26} done={17} />
      </div>
      <div className="wh-art-card absolute left-5 right-9 top-6 rounded-2xl px-4 pb-4 pt-3.5 lg:max-xl:right-5">
        <div className="flex items-center gap-2.5">
          <span
            className={`${AVATAR} bg-[linear-gradient(160deg,#2563EB_30%,#5CB2FF)] text-[#fff]`}
          >
            АК
          </span>
          <span className="flex-1 whitespace-nowrap leading-snug">
            <span className="block font-medium">Алексей Ким</span>
            <span className="wh-muted text-xs">Сборка</span>
          </span>
          <span className="whitespace-nowrap text-xl font-semibold tracking-[-0.03em]">
            339 <span className="wh-muted text-xs font-normal tracking-normal">ед.</span>
          </span>
        </div>
        <Ticks total={24} done={21} />
      </div>
    </>
  );
}

export function ChatArt() {
  return (
    <>
      <span className="wh-art-card absolute left-4 top-8 whitespace-nowrap rounded-[18px_18px_18px_6px] px-3.5 py-2.5 text-sm">
        Поставка уже принята?
      </span>
      <span className="wh-art-glow absolute right-4 top-[88px] whitespace-nowrap rounded-[20px_20px_6px_20px] px-4 pb-3 pt-3">
        <span className="block text-[17px] font-medium tracking-[-0.02em]">Да, 120 из 120</span>
        <span className="mt-0.5 block">всё на местах</span>
      </span>
    </>
  );
}

/** Ширины полосок штрихкода: рисунок, а не настоящий код. */
const BARS = [2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 3, 1, 2, 1, 1, 2, 3, 1, 2, 1, 3, 1, 1, 2];
const SHEET =
  "wh-art-card absolute left-1/2 h-[180px] w-[138px] rounded-xl px-3.5 py-[15px] font-medium";

function Line({ width }: { width: string }) {
  return <i className="block h-[5px] rounded-[3px] bg-[var(--wh-line)]" style={{ width }} />;
}

function SideSheet({ title, className }: { title: string; className: string }) {
  return (
    <div className={`${SHEET} top-[50px] ${className}`}>
      {title}
      <div className="mt-3.5 grid gap-[9px]">
        <Line width="70%" />
        <Line width="90%" />
        <Line width="60%" />
      </div>
    </div>
  );
}

export function DocsArt() {
  return (
    <>
      <SideSheet title="Лист сборки" className="-ml-32 -rotate-[10deg]" />
      <SideSheet title="Лист приёмки" className="-ml-2.5 rotate-[10deg]" />
      <div className={`${SHEET} top-[26px] -ml-[69px]`}>
        Накладная
        <div className="mb-3.5 mt-3 flex h-[22px] gap-0.5">
          {BARS.map((w, i) => (
            <i key={i} className="bg-[var(--wh-ink)]" style={{ width: w }} />
          ))}
        </div>
        <div className="grid gap-[9px]">
          {["58%", "44%", "64%", "50%"].map((w) => (
            <span key={w} className="flex justify-between">
              <Line width={w} />
              <Line width="18%" />
            </span>
          ))}
        </div>
      </div>
      <span className="wh-art-glow absolute left-1/2 top-[142px] ml-9 rounded-[11px] px-[11px] py-[7px] font-mono font-semibold">
        PDF
      </span>
    </>
  );
}
