/**
 * Звук подтверждения скана. Упаковщик смотрит на товар, а не на экран, поэтому
 * результат должен быть слышен: короткий высокий — принято, длинный средний —
 * «не всё» (жёлтый), двойной низкий — ошибка. Звук — дополнение к цвету, а не замена: на складе шумно, и без
 * пользовательского жеста браузер может его не пустить — тогда молчим.
 */
export type BeepTone = "ok" | "warn" | "error";

let muted = false;
/** Экран хаба проигрывает действия сам, без человека: в это время молчим. */
export function muteBeeps(on: boolean): void {
  muted = on;
}

let ctx: AudioContext | undefined;

export function beep(tone: BeepTone): void {
  play(
    tone === "ok"
      ? [{ f: 1040, at: 0, len: 0.09 }]
      : tone === "warn"
        ? [{ f: 620, at: 0, len: 0.35 }]
        : [
            { f: 330, at: 0, len: 0.14 },
            { f: 330, at: 0.2, len: 0.14 },
          ],
  );
}

/** Звук назначения (`destinationMark`): две короткие ноты, свои у каждого. */
export function beepNotes([a, b]: readonly [number, number]): void {
  play([
    { f: a, at: 0, len: 0.08 },
    { f: b, at: 0.11, len: 0.1 },
  ]);
}

function play(notes: { f: number; at: number; len: number }[]): void {
  if (muted) return;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    const c = ctx;
    for (const n of notes) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "square";
      osc.frequency.value = n.f;
      gain.gain.value = 0.06;
      osc.connect(gain).connect(c.destination);
      osc.start(c.currentTime + n.at);
      osc.stop(c.currentTime + n.at + n.len);
    }
  } catch {
    // Нет звука — остаётся цвет.
  }
}
