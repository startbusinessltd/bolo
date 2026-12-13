// FEAT-021 M5: instant feedback in a lesson: short soft tones made with Web Audio (no sound files), a buzz, a spring
// for the "pop" animation, and Kai's short praise line in the learner's explain language.
import { audioCtx } from '../voice';
import { haptic, soundOn } from '../store';

export type Tone = 'correct' | 'wrong' | 'finish' | 'combo';

/** Notes (Hz) and length of each note (s). Soft sine tones, quiet, under a second in total. */
const NOTES: Record<Tone, { f: number[]; step: number; len: number; type: OscillatorType; vol: number }> = {
  correct: { f: [659.25, 987.77], step: 0.09, len: 0.16, type: 'sine', vol: 0.12 },          // E5 -> B5, bright and short
  wrong: { f: [311.13, 261.63], step: 0.11, len: 0.2, type: 'triangle', vol: 0.08 },         // E♭4 -> C4, low and gentle
  combo: { f: [523.25, 659.25, 880], step: 0.07, len: 0.14, type: 'sine', vol: 0.11 },            // short rising 3-note
  finish: { f: [523.25, 659.25, 783.99, 1046.5], step: 0.11, len: 0.28, type: 'sine', vol: 0.12 },   // C major run up
};

/** Play one feedback tone. Silent (never throws) where audio is off or not allowed yet. */
export function playTone(kind: Tone) {
  if (!soundOn()) return;                                              // Settings > Sound effects off
  try {
    const ac = audioCtx();
    const n = NOTES[kind];
    const t0 = ac.currentTime + 0.01;
    n.f.forEach((f, i) => {
      const at = t0 + i * n.step;
      const osc = ac.createOscillator(); const g = ac.createGain();
      osc.type = n.type; osc.frequency.setValueAtTime(f, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(n.vol, at + 0.015);          // quick soft attack
      g.gain.exponentialRampToValueAtTime(0.0001, at + n.len);         // gentle fade
      osc.connect(g); g.connect(ac.destination);
      osc.start(at); osc.stop(at + n.len + 0.02);
    });
  } catch { /* no audio on this device */ }
}

/** Tone + buzz together, the one call a step makes after an answer. */
export function feedback(kind: Tone) {
  playTone(kind);
  haptic(kind === 'correct' ? 14 : kind === 'combo' ? [14, 30, 14, 30, 24] : kind === 'wrong' ? [20, 40, 20] : [30, 40, 30, 40, 60]);
}

/** The spring every "pop" in the lesson uses (right answer, star, picture). */
export const POP = { type: 'spring', stiffness: 520, damping: 18 } as const;
export const popIn = { initial: { scale: 0.6, opacity: 0 }, animate: { scale: 1, opacity: 1 }, transition: POP } as const;

/** Kai's short praise, by explain language. Unknown languages use English. */
const PRAISE: Record<string, string[]> = {
  en: ['Super work!', 'Great job!', 'Well done!', 'You got it!', 'Super!'],
  hi: ['शाबाश!', 'बहुत बढ़िया!', 'सही जवाब!', 'कमाल कर दिया!', 'बढ़िया!'],
  ta: ['அருமை!', 'சபாஷ்!', 'சரியான பதில்!'],
  te: ['భలే!', 'శభాష్!', 'సరైన జవాబు!'],
  bn: ['দারুণ!', 'শাবাশ!', 'ঠিক উত্তর!'],
  mr: ['शाब्बास!', 'छान!', 'बरोबर उत्तर!'],
  kn: ['ಭೇಷ್!', 'ಶಹಬ್ಬಾಸ್!', 'ಸರಿಯಾದ ಉತ್ತರ!'],
  gu: ['શાબાશ!', 'સરસ!', 'સાચો જવાબ!'],
};
/** One praise line; `n` picks which (so a lesson does not repeat the same line every time). */
export function praise(explain: string, n: number): string {
  const list = PRAISE[explain] ?? PRAISE.en;
  return list[Math.abs(Math.floor(n)) % list.length];
}
