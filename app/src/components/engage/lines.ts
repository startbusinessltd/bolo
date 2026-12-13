// Bolo's short reaction lines. English and Hindi (compile-enforced: same kinds in both). No blame ("wrong" is never said) and no
// claim about fluency. For 'right', the other explain languages Kai's praise() already covers are reused; everything else falls back to English.
import { praise } from '@/lib/course/feedback';

export type LineKind = 'right' | 'wrong' | 'combo' | 'done' | 'perfect';
type Table = Record<LineKind, string[]>;

const EN: Table = {
  right: ['Excellent!', "You're doing great!", 'Perfect match!', 'Fantastic work!', 'Nice one!', 'That is it!', 'Well done!'],
  wrong: ['Oops! Almost there. Try again!', 'So close! Have another go.', "No worries, you've got this. Try again!", 'Good try! One more time.'],
  combo: ['3 in a row!', "You're on a roll!", 'Keep it going!', 'What a streak!'],
  done: ['Great session! I am proud of you.', 'You finished it. Nice effort!', 'Lesson done. Well played!'],
  perfect: ['Perfect! Every answer on the first try!', 'Flawless round. So proud!', 'Spot on, all the way through!'],
};
const HI: Table = {
  right: ['बहुत बढ़िया!', 'आप शानदार कर रहे हैं!', 'बिल्कुल सही जोड़ी!', 'कमाल का काम!', 'वाह, सही!', 'यही तो है!', 'शाबाश!'],
  wrong: ['अरे! बस थोड़ा और। फिर कोशिश करें!', 'बहुत करीब! एक बार और।', 'कोई बात नहीं, आप कर लेंगे। फिर कोशिश करें!', 'अच्छी कोशिश! एक बार फिर।'],
  combo: ['लगातार 3!', 'आप तो छा गए!', 'ऐसे ही चलते रहिए!', 'क्या बात है!'],
  done: ['बढ़िया सत्र! मुझे आप पर गर्व है।', 'आपने पूरा कर लिया। अच्छी मेहनत!', 'पाठ पूरा। बहुत अच्छे!'],
  perfect: ['बिल्कुल सही! हर जवाब पहली बार में!', 'एकदम सटीक दौर। गर्व है!', 'शुरू से आख़िर तक सही!'],
};

/** All lines of a kind in a language (for tests and previews). */
export function linesFor(kind: LineKind, lang: string): string[] {
  if (lang === 'hi') return HI[kind];
  if (kind === 'right' && lang !== 'en') {
    const set = new Set<string>();
    for (let i = 0; i < 10; i++) set.add(praise(lang, i));
    return [...set];
  }
  return EN[kind];
}

/**
 * One line for `kind` in `lang` ('en', 'hi'; other codes use Kai's praise for 'right' and English for the rest).
 * Never returns `lastLine` when another line exists, so the same line does not show twice in a row.
 * `rnd` (0..1) is only for tests.
 */
export function pickLine(kind: LineKind, lang: string, lastLine?: string | null, rnd: () => number = Math.random): string {
  const all = linesFor(kind, lang);
  const pool = all.length > 1 ? all.filter((l) => l !== lastLine) : all;
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}
