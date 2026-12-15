// The premium matching game (docs/prd/premium-word-matching.md): two-way taps (either column first), drag a card onto its partner, smart shuffle,
// Listen & Learn (speaker on cards, listen-and-match), Smart Hint (letter, clue, example; a hinted pair pays 0 XP), Learn more after a match,
// practice rounds (weak words, timed) and a completion summary. The SERVER grades the answer and pays the XP: this screen sends every tap pair as
// {l, r} (original pair indexes, left first), the pairs that used a hint, and shows only the numbers the server sends back. Practice rounds never
// call the server for a result and never pay XP.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Clock, Headphones, Lightbulb, Shuffle, Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoloMascot } from '@/components/engage/BoloMascot';
import { BoloReact, type BoloMood } from '@/components/engage/BoloReact';
import { FeedbackBar } from '@/components/engage/FeedbackBar';
import type { MatchState } from '@/components/engage/MatchCard';
import { MatchTile } from '@/components/engage/MatchTile';
import { type LineKind } from '@/components/engage/lines';
import { playResult } from '@/components/engage/sfx';
import { useET } from '@/components/engage/text';
import { Button, Sheet } from '@/components/ui';
import type { AnswerOut, ExerciseView, ItemView, MatchAttempt } from '@/lib/learning/day';
import { dayProblem, itemName, seenItemList } from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import { speak, stopSpeaking } from '@/lib/voice';
import { Note } from './day-parts';
import { forgetWeakWords, hintOf, isDeva, loadWeakWords, matchOrders, scoreLocal, speakLangOf, type HintShape } from './engage-state';
import { RewardLine } from './reward-bits';
import type { WeakWord } from '@/lib/learning-api';

type Side = 'l' | 'r';
type Mode = 'standard' | 'meaning' | 'listen';
type PracticeKind = 'review' | 'timed';
interface PairInfo { l: string; r: string; key: string; item: ItemView | null }
export interface MatchCtl { bump: (ok: boolean) => number; graded: (ex: ExerciseView, res: AnswerOut, shown: string) => void; line: (kind: LineKind) => string }

const HINTS_PER_ROUND = 3;
const RESOLVE_MS = 700;
const DOUBLE_TAP_MS = 260;
const TIMED_MS = (): number => { const v = typeof window !== 'undefined' ? Number((window as unknown as { __MATCH_TIMED_MS?: number }).__MATCH_TIMED_MS) : 0; return v > 0 ? v : 60000; };
const norm = (s: string) => s.trim().toLowerCase();

// ================================================================== the board: all the rules of one round, in one hook
interface BoardCfg { n: number; seed: string; practice: boolean; info: PairInfo[]; line: (kind: LineKind) => string; bump?: (ok: boolean) => number; onComplete: (r: BoardResult) => void }
interface BoardResult { attempts: MatchAttempt[]; hints: number[]; firstTry: number; best: number; misses: number[] }
interface Pick { side: Side; k: number }
type Maps = { l: Record<number, MatchState>; r: Record<number, MatchState> };

function useBoard(cfg: BoardCfg) {
  const et = useET();
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const n = cfg.n;
  const [orders, setOrders] = useState(() => matchOrders(n, cfg.seed, 0));
  const [sel, setSel] = useState<Pick | null>(null);
  const [maps, setMaps] = useState<Maps>({ l: {}, r: {} });
  const [busy, setBusy] = useState(false);                         // a wrong pair is showing, or the round is over
  const [nudge, setNudge] = useState(false);
  const [bolo, setBolo] = useState<{ mood: BoloMood; line: string }>({ mood: 'idle', line: '' });
  const [hot, setHot] = useState<Pick | null>(null);
  const [hintsLeft, setHintsLeft] = useState(HINTS_PER_ROUND);
  const [hintLine, setHintLine] = useState<{ k: number; text: string; shape: HintShape | null } | null>(null);
  const [hintLevels, setHintLevels] = useState<Record<number, number>>({});
  const hintsLeftRef = useRef(HINTS_PER_ROUND);
  const [doneN, setDoneN] = useState(0);
  const [run, setRun] = useState(0);
  const [bestRun, setBestRun] = useState(0);

  // refs hold the truth for rapid taps; the state above only paints it
  const pick = useRef<Pick | null>(null);
  const lock = useRef(false);
  const over = useRef(false);
  const doneL = useRef(new Set<number>()); const doneR = useRef(new Set<number>());
  const attempts = useRef<MatchAttempt[]>([]);
  const hints = useRef(new Map<number, number>());
  const last = useRef<{ side: Side; k: number; at: number } | null>(null);
  const prevPick = useRef<Pick | null>(null);
  const runRef = useRef(0); const bestRef = useRef(0);
  const timers = useRef<number[]>([]);
  const nudgeT = useRef<number | null>(null);
  useEffect(() => () => { timers.current.forEach((t) => window.clearTimeout(t)); if (nudgeT.current) window.clearTimeout(nudgeT.current); }, []);
  const later = (fn: () => void, t: number) => { timers.current.push(window.setTimeout(fn, t)); };

  const setPick = (p: Pick | null) => { pick.current = p; setSel(p); setHintLine(null); };
  const stateOf = (side: Side, k: number): MatchState => maps[side][k] ?? (sel && sel.side === side && sel.k === k ? 'selected' : 'idle');
  const isDone = (side: Side, k: number) => (side === 'l' ? doneL : doneR).current.has(k);

  const evaluate = (l: number, r: number) => {
    const c = cfgRef.current;
    if (attempts.current.length < 60 || l === r) attempts.current = [...attempts.current, { l, r }];
    setPick(null);
    if (l === r) {
      const w = scoreLocal(attempts.current, c.n, [...hints.current.keys()]);
      const hinted = (hints.current.get(l) ?? 0) > 0;
      const wasFirst = w.order.length > 0 && w.miss.indexOf(l) < 0;      // this pair counts as a first try
      doneL.current.add(l); doneR.current.add(r);
      setDoneN(doneL.current.size);
      setMaps((m) => ({ l: { ...m.l, [l]: 'correct' }, r: { ...m.r, [r]: 'correct' } }));
      later(() => setMaps((m) => ({ l: { ...m.l, [l]: 'matched' }, r: { ...m.r, [r]: 'matched' } })), 520);
      if (wasFirst) {
        runRef.current += 1; bestRef.current = Math.max(bestRef.current, runRef.current); setRun(runRef.current); setBestRun(bestRef.current);
        const n2 = c.bump ? c.bump(true) : runRef.current;
        const combo = n2 > 0 && n2 % 3 === 0;
        playResult(combo ? 'combo' : 'right');
        setBolo(combo ? { mood: 'excited', line: c.line('combo') } : { mood: 'happy', line: c.line('right') });
      } else {
        if (hinted) { runRef.current = 0; setRun(0); c.bump?.(false); }
        playResult('right'); setBolo({ mood: 'happy', line: c.line('right') });
      }
      if (doneL.current.size === c.n) {
        over.current = true; setBusy(true);
        const wf = scoreLocal(attempts.current, c.n, [...hints.current.keys()]);
        c.onComplete({ attempts: attempts.current, hints: [...hints.current.keys()].sort((a, b) => a - b), firstTry: wf.correct, best: wf.best, misses: wf.miss });
      }
    } else {
      lock.current = true; setBusy(true);
      runRef.current = 0; setRun(0); c.bump?.(false);
      playResult('wrong');
      setBolo({ mood: 'supportive', line: c.line('wrong') });
      setMaps((m) => ({ l: { ...m.l, [l]: 'wrong' }, r: { ...m.r, [r]: 'wrong' } }));
      later(() => { setMaps((m) => { const nl = { ...m.l }; const nr = { ...m.r }; if (nl[l] === 'wrong') delete nl[l]; if (nr[r] === 'wrong') delete nr[r]; return { l: nl, r: nr }; }); lock.current = false; if (!over.current) setBusy(false); }, RESOLVE_MS);
    }
  };

  /** One tap. Returns false when it was ignored (round over, a wrong pair showing, a matched card, a rapid double tap). */
  const tap = (side: Side, k: number): boolean => {
    if (over.current || lock.current || isDone(side, k)) return false;
    const now = performance.now(); const lt = last.current;
    if (lt && lt.side === side && lt.k === k && now - lt.at < DOUBLE_TAP_MS) return false;
    last.current = { side, k, at: now };
    const p = pick.current;
    if (!p) { setPick({ side, k }); setNudge(false); return true; }
    if (p.side === side) {
      if (p.k === k) { setPick(null); return true; }                 // the selected card again: deselect
      setPick({ side, k });                                          // another card of the same column: switch, with a short hint line
      setNudge(true); if (nudgeT.current) window.clearTimeout(nudgeT.current); nudgeT.current = window.setTimeout(() => setNudge(false), 2400);
      return true;
    }
    setNudge(false);
    evaluate(side === 'l' ? k : p.k, side === 'r' ? k : p.k);       // always (left, right), whichever card was tapped first
    return true;
  };

  // ---- drag: the dragged card is selected while it moves; a drop on the opposite column evaluates like two taps; a miss restores the old selection
  const under = (side: Side, x: number, y: number): number | null => {
    const opp: Side = side === 'l' ? 'r' : 'l';
    const el = document.elementsFromPoint(x, y).find((e) => (e as HTMLElement).dataset?.side === opp) as HTMLElement | undefined;
    if (!el) return null;
    const k = Number(el.dataset.k);
    return Number.isInteger(k) && !isDone(opp, k) ? k : null;
  };
  const dragStart = (side: Side, k: number) => { prevPick.current = pick.current; pick.current = { side, k }; setSel({ side, k }); setHintLine(null); setNudge(false); };
  const dragMove = (side: Side, x: number, y: number) => { const k = under(side, x, y); const opp: Side = side === 'l' ? 'r' : 'l'; setHot((h) => (k === null ? (h ? null : h) : h && h.side === opp && h.k === k ? h : { side: opp, k })); };
  const dragEnd = (side: Side, k: number, x: number, y: number): boolean => {
    setHot(null);
    const t = under(side, x, y);
    if (t === null || over.current || lock.current) { pick.current = prevPick.current; setSel(prevPick.current); return false; }
    last.current = { side: side === 'l' ? 'r' : 'l', k: t, at: performance.now() };
    pick.current = { side, k };
    evaluate(side === 'l' ? k : t, side === 'r' ? k : t);
    return true;
  };
  const dragCancel = () => { setHot(null); pick.current = prevPick.current; setSel(prevPick.current); };

  // ---- smart shuffle: both columns on their own seeds; only with nothing selected and no pair resolving; matched cards keep their state
  const canShuffle = !sel && !busy;
  const shuffle = () => {
    if (pick.current || lock.current || over.current) return;
    setOrders((o) => matchOrders(n, cfg.seed, o.counter + 1, o));
  };

  // ---- smart hint: the selected pair, else the first unmatched pair in the left column; never shows the answer text
  const hint = () => {
    if (over.current || lock.current) return;
    const left = orders.l.filter((k) => !doneL.current.has(k));
    const target = pick.current ? pick.current.k : left[0];
    if (target === undefined || doneL.current.has(target)) return;
    const level = (hints.current.get(target) ?? 0) + 1;
    if (level > 3) { setHintLine({ k: target, text: et('engage.match.hintDone'), shape: null }); return; }
    if (hintsLeftRef.current <= 0) { setHintLine({ k: target, text: et('engage.match.noHints'), shape: null }); return; }
    hints.current.set(target, level); hintsLeftRef.current -= 1; setHintsLeft(hintsLeftRef.current);
    setHintLevels((h) => ({ ...h, [target]: level }));
    const info = cfgRef.current.info[target];
    const shape = hintOf(level as 1 | 2 | 3, info?.l ?? '', info?.item, info?.r);
    const text = shape.kind === 'letter' ? et('engage.match.hintStarts', { letter: shape.value }) : shape.kind === 'letters' ? et('engage.match.hintLetters', { n: shape.value })
      : shape.kind === 'clue' ? et('engage.match.hintClue', { text: shape.value }) : shape.kind === 'example' ? et('engage.match.hintExample', { text: shape.value }) : et('engage.match.hintNoExample');
    setHintLine({ k: target, text, shape });
  };

  /** Ends the round from outside (the timer ran out): taps stop. */
  const finish = () => { over.current = true; setBusy(true); setPick(null); };
  return { orders, sel, maps, busy, nudge, bolo, hot, hintsLeft, hintLine, hintLevels, doneN, run, bestRun, stateOf, tap, canShuffle, shuffle, hint, finish,
    drag: { start: dragStart, move: dragMove, end: dragEnd, cancel: dragCancel }, attempts, hints, setBolo,
    result: () => { const w = scoreLocal(attempts.current, n, [...hints.current.keys()]); return { attempts: attempts.current, hints: [...hints.current.keys()].sort((a, b) => a - b), firstTry: w.correct, best: w.best, misses: w.miss } as BoardResult; } };
}
type Board = ReturnType<typeof useBoard>;

// ================================================================== speaking (the existing speak(): one call per tap, re-taps debounced)
function useSayIt(learnLang: string) {
  const at = useRef<{ t: string; at: number } | null>(null);
  useEffect(() => () => stopSpeaking(), []);
  return useCallback((text: string) => {
    const now = Date.now();
    if (!text.trim() || (at.current && at.current.t === text && now - at.current.at < 700)) return;
    at.current = { t: text, at: now };
    void speak(text, { lang: speakLangOf(text, learnLang) }).catch(() => undefined);
  }, [learnLang]);
}

// ================================================================== the learn-more sheet
function LearnSheet({ info, k, onClose, say }: { info: PairInfo[]; k: number | null; onClose: () => void; say: (t: string) => void }) {
  const et = useET();
  const p = k === null ? null : info[k];
  const it = p?.item;
  return (
    <Sheet open={!!p} onClose={onClose} title={et('engage.match.learnTitle')}>
      {p && (
        <div data-testid="match-learn-sheet" className="flex flex-col gap-3 pb-2">
          <div className="flex items-center gap-3">
            <p data-testid="learn-word" className="flex-1 min-w-0 font-display font-extrabold text-[26px] leading-tight">{p.l}</p>
            <button type="button" aria-label={et('engage.match.speak', { text: p.l })} data-testid="learn-speak" onClick={() => say(p.l)} className="w-11 h-11 shrink-0 rounded-full grid place-items-center bg-cyan/10 text-cyan"><Volume2 aria-hidden size={20} /></button>
          </div>
          <div>
            <div className="text-[13px] font-bold text-muted">{et('engage.match.learnMeaning')}</div>
            <p data-testid="learn-meaning" className="text-[18px] font-semibold text-cyan leading-snug [html[lang=hi]_&]:leading-[1.5]">{it?.meaning || p.r}</p>
          </div>
          {it?.example && (
            <div className="border-t border-ink/10 pt-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-bold text-muted">{et('engage.match.learnExample')}</div>
                <p data-testid="learn-example" className="text-[16px] leading-snug">{it.example.text}</p>
                {it.example.meaning && <p data-testid="learn-example-meaning" className="text-[16px] text-muted leading-snug [html[lang=hi]_&]:leading-[1.5]">{it.example.meaning}</p>}
              </div>
              <button type="button" aria-label={et('engage.match.speak', { text: it.example.text })} data-testid="learn-speak-example" onClick={() => say(it.example!.text)} className="w-11 h-11 shrink-0 rounded-full grid place-items-center bg-cyan/10 text-cyan"><Volume2 aria-hidden size={20} /></button>
            </div>
          )}
          <Button variant="soft" onClick={onClose} data-testid="learn-close">{et('engage.close')}</Button>
        </div>
      )}
    </Sheet>
  );
}

// ================================================================== the board view: header, two columns, action bar
function BoardView({ b, info, n, mode, practice, learnLang, autoSpeak, setAutoSpeak, showBar, banner }: {
  b: Board; info: PairInfo[]; n: number; mode: Mode; practice: boolean; learnLang: string; autoSpeak: boolean; setAutoSpeak: (v: boolean) => void; showBar: boolean; banner?: React.ReactNode;
}) {
  const et = useET();
  const reduce = useReducedMotion();
  const say = useSayIt(learnLang);
  const [learnK, setLearnK] = useState<number | null>(null);
  const listen = mode === 'listen';
  const prompt = et(mode === 'meaning' ? 'engage.match.promptMeaning' : listen ? 'engage.match.promptListen' : 'engage.match.promptStandard');
  const active = b.bolo.line || b.bolo.mood !== 'idle';
  const tapped = (side: Side, k: number) => { if (b.tap(side, k) && side === 'l' && (listen || autoSpeak)) say(info[k].l); };
  const canLearn = (k: number) => !!(info[k].item && (info[k].item?.example || info[k].item?.meaning));
  const column = (side: Side) => (side === 'l' ? b.orders.l : b.orders.r).map((k) => {
    const st = b.stateOf(side, k);
    const text = side === 'l' ? info[k].l : info[k].r;
    const speakable = !isDeva(text);
    const matched = st === 'matched' || st === 'correct';
    const hinted = b.hintLine?.k === k && side === 'l' && !matched;
    return (
      <MatchTile key={`${side}${k}`} side={side} k={k} testId={`pair-${side}-${k}`} text={text} state={st} onTap={() => tapped(side, k)}
        hideText={side === 'l' && listen && !matched}
        speaker={side === 'l' || (speakable && !matched) ? { onClick: () => say(text), label: listen && side === 'l' && !matched ? et('engage.match.speakHidden') : et('engage.match.speak', { text }), testId: `match-speak-${k}${side === 'r' ? '-r' : ''}` } : undefined}
        learn={side === 'r' && st === 'matched' && canLearn(k) ? { onClick: () => setLearnK(k), label: et('engage.match.learnMore'), testId: `match-learn-${k}` } : undefined}
        hot={!!b.hot && b.hot.side === side && b.hot.k === k} hinted={hinted}
        note={side === 'l' && (b.hintLevels[k] ?? 0) > 0 && matched ? et('engage.match.hintUsed') : undefined} noteTestId={`match-hintnote-${k}`}
        drag={b.busy ? undefined : { start: () => b.drag.start(side, k), move: (x, y) => b.drag.move(side, x, y), end: (x, y) => b.drag.end(side, k, x, y), cancel: b.drag.cancel }} />
    );
  });
  const hintLabel = b.hintsLeft <= 0 ? et('engage.match.noHints') : et('engage.match.hintCount', { n: b.hintsLeft });
  // bottom dock: three equal tools in one calm card; each is a round colour chip with its label underneath
  const dockBtn = 'group flex-1 min-h-[64px] rounded-2xl py-1.5 flex flex-col items-center justify-center gap-1 font-display font-bold text-[13px] leading-tight text-ink/80 transition active:scale-[0.95] disabled:opacity-40 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-cyan';
  const chip = 'relative w-10 h-10 rounded-full grid place-items-center transition-colors';
  return (
    <div className="flex flex-col gap-3" data-testid="match-board">
      <div className="flex items-center gap-2 min-h-[52px]" data-testid="match-bolo-row">
        {active
          ? <div data-testid="match-bolo" className="flex-1 min-w-0"><BoloReact mood={b.bolo.mood} line={b.bolo.line} size={40} /></div>
          : <div className="flex-1 min-w-0 flex items-center gap-3"><BoloMascot mood="idle" size={44} decorative /><p data-testid="match-prompt" className="flex-1 min-w-0 text-[14px] text-muted leading-snug [html[lang=hi]_&]:leading-[1.5]">{prompt}</p></div>}
        <span className="shrink-0 flex flex-col items-end gap-1">
          {practice && <span data-testid="match-practice-chip" className="px-2 py-0.5 rounded-full bg-amber/15 text-amber text-[13px] font-bold">{et('engage.match.practice')}</span>}
          <span data-testid="match-hints-left" className="px-2 py-0.5 rounded-full bg-cyan/10 text-cyan text-[13px] font-bold inline-flex items-center gap-1"><Lightbulb aria-hidden size={13} strokeWidth={2.6} />{et('engage.match.hintsLeft', { n: b.hintsLeft })}</span>
        </span>
      </div>
      {banner}
      {b.nudge && <p data-testid="match-nudge" role="status" className="text-[14px] font-semibold text-cyan text-center leading-snug [html[lang=hi]_&]:leading-[1.5]">{et('engage.match.pickOther')}</p>}
      <div className="grid grid-cols-2 gap-3" data-testid="match-columns">
        <motion.div key={`l${b.orders.counter}`} initial={reduce ? false : { opacity: 0.35 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} className="flex flex-col gap-3" data-col="l">{column('l')}</motion.div>
        <motion.div key={`r${b.orders.counter}`} initial={reduce ? false : { opacity: 0.35 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} className="flex flex-col gap-3" data-col="r">{column('r')}</motion.div>
      </div>
      <span role="status" className="sr-only">{et('engage.match.matchedOf', { n: b.doneN, total: n })}</span>
      {showBar && (
        <div data-testid="match-bar" className="sticky bottom-0 z-10 -mx-[var(--page-x)] px-4 pt-3 pb-[max(10px,env(safe-area-inset-bottom))] bg-gradient-to-t from-bg via-bg/90 to-transparent pointer-events-none">
          <AnimatePresence initial={false}>
            {b.hintLine && (
              <motion.p key={b.hintLine.text} data-testid="match-hint-line" data-level={b.hintLine.shape?.level ?? 0} role="status" initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="mb-2 rounded-xl bg-amber/15 text-ink px-3 py-2 text-[15px] font-semibold leading-snug [html[lang=hi]_&]:leading-[1.5] flex items-start gap-2"><Lightbulb aria-hidden size={16} strokeWidth={2.6} className="mt-0.5 shrink-0 text-amber" /><span className="min-w-0">{b.hintLine.text}</span></motion.p>
            )}
          </AnimatePresence>
          <div className="pointer-events-auto flex items-stretch rounded-[26px] bg-surface/95 backdrop-blur-md p-1.5 border border-line/10 shadow-[0_10px_28px_-10px_rgb(0_0_0/0.35)]">
            <button type="button" data-testid="match-hint" aria-label={hintLabel} disabled={b.busy || b.hintsLeft <= 0} onClick={b.hint} className={dockBtn}>
              <span className={`${chip} bg-amber/20 text-amber group-active:bg-amber/30`}>
                <Lightbulb aria-hidden size={21} strokeWidth={2.5} />
                <span data-testid="match-hint-count" className="absolute -top-1 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-amber text-[#3b2400] text-[12px] font-extrabold grid place-items-center tabular-nums ring-2 ring-surface">{b.hintsLeft}</span>
              </span>
              {et('engage.match.hint')}
            </button>
            <button type="button" data-testid="match-shuffle" aria-label={b.canShuffle ? et('engage.match.shuffle') : et('engage.match.shuffleOff')} title={b.canShuffle ? undefined : et('engage.match.shuffleOff')} disabled={!b.canShuffle} onClick={b.shuffle} className={dockBtn}>
              <span className={`${chip} bg-cyan/15 text-cyan group-active:bg-cyan/25`}><Shuffle aria-hidden size={21} strokeWidth={2.5} /></span>
              {et('engage.match.shuffle')}
            </button>
            <button type="button" data-testid="match-listen" aria-pressed={autoSpeak || listen} disabled={listen} onClick={() => setAutoSpeak(!autoSpeak)} className={dockBtn}>
              <span className={`${chip} ${autoSpeak || listen ? 'bg-cyan text-white' : 'bg-cyan/15 text-cyan group-active:bg-cyan/25'}`}><Headphones aria-hidden size={21} strokeWidth={2.5} /></span>
              {et('engage.match.listenToggle')}
            </button>
          </div>
        </div>
      )}
      <LearnSheet info={info} k={learnK} onClose={() => setLearnK(null)} say={say} />
    </div>
  );
}

// ================================================================== practice rounds (weak words, mistakes, timed): local, no XP, no server
function PracticeBoard({ info, seed, line, learnLang, autoSpeak, setAutoSpeak, onDone, banner }: { info: PairInfo[]; seed: string; line: (k: LineKind) => string; learnLang: string; autoSpeak: boolean; setAutoSpeak: (v: boolean) => void; onDone: (r: BoardResult) => void; banner?: React.ReactNode }) {
  const b = useBoard({ n: info.length, seed, practice: true, info, line, onComplete: onDone });
  return <BoardView b={b} info={info} n={info.length} mode="standard" practice learnLang={learnLang} autoSpeak={autoSpeak} setAutoSpeak={setAutoSpeak} showBar banner={banner} />;
}

function PracticeRound({ kind, title, info, run, line, learnLang, autoSpeak, setAutoSpeak, onAgain, onBack }: {
  kind: PracticeKind; title: string; info: PairInfo[]; run: number; line: (k: LineKind) => string; learnLang: string; autoSpeak: boolean; setAutoSpeak: (v: boolean) => void; onAgain: () => void; onBack: () => void;
}) {
  const et = useET();
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [result, setResult] = useState<BoardResult | null>(null);
  const [ended, setEnded] = useState(false);
  const total = TIMED_MS();
  const t0 = useRef(Date.now());
  const [left, setLeft] = useState(total);
  useEffect(() => {
    if (kind !== 'timed' || ended) return;
    const id = window.setInterval(() => { const rem = total - (Date.now() - t0.current); if (rem <= 0) { setLeft(0); setEnded(true); window.clearInterval(id); } else setLeft(rem); }, 200);
    return () => window.clearInterval(id);
  }, [kind, ended, total]);
  const done = (r: BoardResult) => {
    if (kind === 'timed') { setScore((s) => s + r.firstTry); window.setTimeout(() => setRound((x) => x + 1), 650); } else setResult(r);
  };
  const seed = `practice:${kind}:${run}:${round}:${info.map((p) => p.key || p.l).join('|')}`;
  const finished = kind === 'timed' ? ended : !!result;
  return (
    <div className="flex flex-col gap-3" data-testid="match-practice" data-kind={kind} data-finished={finished ? '1' : '0'}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 min-w-0 font-display font-extrabold text-[17px] leading-tight [html[lang=hi]_&]:leading-[1.5]" data-testid="match-practice-title">{title}</h3>
        {kind === 'timed' && <span data-testid="match-timer" aria-live="off" className="px-2.5 py-1 rounded-full bg-rose/15 text-rose font-bold text-[14px] tabular-nums inline-flex items-center gap-1"><Clock aria-hidden size={14} strokeWidth={2.6} />{et('engage.match.timeLeft', { s: Math.ceil(left / 1000) })}</span>}
      </div>
      <p className="text-[13px] text-muted leading-snug" data-testid="match-practice-note">{et('engage.match.practiceNote')}</p>
      {finished ? (
        <div data-testid="match-practice-summary" className="glass rounded-[20px] p-4 flex flex-col gap-3 items-start">
          <BoloReact mood="proud" line={kind === 'timed' ? et('engage.match.timeUp') : line('done')} size={44} />
          <p data-testid="match-practice-score" className="font-display font-extrabold text-[18px] leading-snug [html[lang=hi]_&]:leading-[1.5]">
            {kind === 'timed' ? et('engage.match.timedScore', { n: score, s: Math.round(total / 1000) }) : et('engage.match.practiceScore', { n: result?.firstTry ?? 0, total: info.length })}
          </p>
          <p className="text-[14px] text-muted">{et('engage.match.reviewNoXp')}</p>
          <div className="flex gap-2 w-full">
            <Button variant="soft" onClick={onAgain} data-testid="match-practice-again" className="flex-1">{et('engage.match.again')}</Button>
            <Button onClick={onBack} data-testid="match-practice-back" className="flex-1">{et('engage.match.backToLesson')}</Button>
          </div>
        </div>
      ) : (
        <>
          <PracticeBoard key={`${run}:${round}`} info={info} seed={seed} line={line} learnLang={learnLang} autoSpeak={autoSpeak} setAutoSpeak={setAutoSpeak} onDone={done} />
          <button type="button" data-testid="match-practice-exit" onClick={onBack} className="self-center min-h-[44px] px-4 inline-flex items-center gap-1.5 text-[15px] font-bold text-muted"><X aria-hidden size={16} />{et('engage.match.backToLesson')}</button>
        </>
      )}
    </div>
  );
}

// ================================================================== the exercise: the real, server-graded round plus the modes around it
export interface MatchGameProps {
  ex: ExerciseView;
  lang: string;
  submit: (ex: ExerciseView, body: Record<string, unknown>) => Promise<AnswerOut>;
  ctl: MatchCtl;
  /** The block's item cards (hints and learn-more join them through ex.itemKeys). */
  items?: ItemView[];
  onNext: () => void;
  last: boolean;
  nextLabel: string;
  finishLabel: string;
}

export function MatchGame({ ex, lang, submit, ctl, items: given, onNext, last, nextLabel, finishLabel }: MatchGameProps) {
  const et = useET();
  const l = useLT();
  const pairs = ex.pairs ?? [];
  const n = pairs.length;
  const items = useMemo(() => (given && given.length ? given : seenItemList()), [given]);
  const started = useMemo(() => Date.now(), []);
  const info = useMemo<PairInfo[]>(() => {
    const byKey = new Map(items.map((i) => [i.itemKey, i])); const byText = new Map(items.map((i) => [norm(i.text), i]));
    return pairs.map(([a, b], k) => { const key = ex.itemKeys?.[k] || ''; return { l: a, r: b, key, item: (key && byKey.get(key)) || byText.get(norm(a)) || null }; });
  }, [pairs, items, ex.itemKeys]);                                    // eslint-disable-line react-hooks/exhaustive-deps

  const mode: Mode = 'standard';                                     // the mode switch bar was removed: the real round is always the standard one
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [practice, setPractice] = useState<{ kind: PracticeKind; run: number; info: PairInfo[]; title: string } | null>(null);
  const [weak, setWeak] = useState<WeakWord[]>([]);
  const [sending, setSending] = useState(false);
  const [fail, setFail] = useState('');
  const [res, setRes] = useState<AnswerOut | null>(null);
  const [fx, setFx] = useState<{ mood: BoloMood; line: string }>({ mood: 'idle', line: '' });
  const sendingRef = useRef(false);
  const lastRes = useRef<BoardResult | null>(null);
  useEffect(() => { let on = true; void loadWeakWords(10).then((w) => { if (on) setWeak(w); }); return () => { on = false; }; }, []);

  const send = async (r: BoardResult) => {
    if (sendingRef.current) return;
    lastRes.current = r;
    sendingRef.current = true; setSending(true); setFail('');
    try {
      const body: Record<string, unknown> = { exerciseId: ex.id, attempts: r.attempts, matched: { correct: r.firstTry, total: n }, ms: Math.min(3600000, Date.now() - started) };
      if (r.hints.length) body.hints = r.hints;
      const out = await submit(ex, body);
      setRes(out); forgetWeakWords();
      ctl.graded(ex, out, pairs.map(([a, b]) => `${a} = ${b}`).join('; '));
      const perfect = (out.reward?.bonus?.perfect ?? 0) > 0;
      if (out.correct !== null) setFx({ mood: 'proud', line: ctl.line(out.correct === true ? (perfect ? 'perfect' : 'right') : 'done') });   // finishing the round is worth a proud Bolo either way
    } catch (e) { setFail(dayProblem(e) === 'daily' ? 'daily' : 'fail'); }
    finally { sendingRef.current = false; setSending(false); }
  };

  const board = useBoard({ n, seed: ex.id, practice: false, info, line: ctl.line, bump: ctl.bump, onComplete: (r) => { void send(r); } });

  const reviewInfo = useMemo<PairInfo[]>(() => weak.slice(0, 5).map((w) => ({ l: w.text, r: w.meaning ?? '', key: w.itemKey, item: { itemKey: w.itemKey, type: w.type, text: w.text, meaning: w.meaning, example: w.example, gloss: w.gloss ?? undefined } })), [weak]);
  const startPractice = (kind: PracticeKind, over?: PairInfo[], title?: string) => {
    const src = over ?? (kind === 'review' ? reviewInfo : info);
    if (src.length < 1) return;
    setPractice((p) => ({ kind, run: (p?.run ?? 0) + 1, info: src, title: title ?? et(kind === 'review' ? 'engage.match.reviewTitle' : 'engage.match.timedTitle') }));
  };

  // ---- the summary of the finished round: the server's numbers (misses, best) first, the local count only when an older server did not send them
  const ftCount = res?.misses ? n - res.misses.length : lastRes.current?.firstTry ?? 0;
  const missIdx = useMemo(() => {
    if (!res) return [];
    if (res.misses) return res.misses.map((key) => (ex.itemKeys ?? []).indexOf(key)).filter((k) => k >= 0);
    return lastRes.current?.misses ?? [];
  }, [res, ex.itemKeys]);                                           // eslint-disable-line react-hooks/exhaustive-deps
  const missNames = res?.misses ? res.misses.map((key) => { const k = (ex.itemKeys ?? []).indexOf(key); return k >= 0 ? info[k].l : (items.find((i) => i.itemKey === key)?.text ?? itemName(key)); }) : missIdx.map((k) => info[k].l);
  const bestShown = typeof res?.best === 'number' ? res.best : lastRes.current?.best ?? board.bestRun;
  const hintedShown = typeof res?.hinted === 'number' ? res.hinted : lastRes.current?.hints.length ?? 0;
  const pct = n ? Math.round((ftCount / n) * 100) : 0;
  const tone = !res ? 'neutral' : res.correct === true ? 'mint' : res.correct === false ? 'rose' : 'neutral';
  const title = !res ? '' : res.correct === true ? et('engage.feedback.right') : res.correct === false ? et('engage.feedback.wrong') : '';
  const reviewMisses = () => {
    const ks = [...new Set(missIdx)];
    const extra = info.map((_, k) => k).filter((k) => !ks.includes(k));
    while (ks.length < Math.min(3, n) && extra.length) ks.push(extra.shift() as number);
    startPractice('review', ks.map((k) => info[k]), et('engage.match.reviewMisses'));
  };

  const needRight = !res && board.doneN === n;
  if (n < 1) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="match-game" data-mode={practice ? practice.kind : mode}>
      {practice ? (
        <PracticeRound key={practice.run} kind={practice.kind} title={practice.title} info={practice.info} run={practice.run} line={ctl.line} learnLang={lang} autoSpeak={autoSpeak} setAutoSpeak={setAutoSpeak}
          onAgain={() => startPractice(practice.kind, practice.info, practice.title)} onBack={() => setPractice(null)} />
      ) : (
        <>
          <BoardView b={board} info={info} n={n} mode={mode} practice={false} learnLang={lang} autoSpeak={autoSpeak} setAutoSpeak={setAutoSpeak} showBar={!res} />
          {sending && <p role="status" className="text-[14px] text-muted text-center">{et('engage.match.sending')}</p>}
          {fail === 'daily' && <Note tone="warn" role="alert" testId="ex-daily">{l('learning.dayx.err.daily')}</Note>}
          {fail === 'fail' && <Note tone="warn" role="alert" testId="send-fail">{l('learning.assess.sendFail')}</Note>}
          {needRight && fail && <Button variant="soft" disabled={sending} onClick={() => lastRes.current && void send(lastRes.current)} data-testid="match-resend">{et('engage.done.sendAgain')}</Button>}
          {res && (
            <FeedbackBar tone={tone} title={title}
              bolo={res.correct !== null ? <BoloReact mood={fx.mood} line={fx.line} size={44} /> : undefined}
              action={<Button onClick={onNext} data-testid="ex-next">{last ? finishLabel : nextLabel}</Button>}>
              <div data-testid="feedback" data-correct={String(res.correct)}>
                <ul data-testid="match-summary" aria-label={et('engage.match.summary')} className="grid grid-cols-2 gap-x-3 gap-y-1 text-[15px]">
                  <li data-testid="sum-matches"><span className="text-muted">{et('engage.match.matchesDone')}</span> <b className="tabular-nums">{n}/{n}</b></li>
                  <li data-testid="sum-first" data-first={ftCount} data-total={n}><span className="text-muted">{et('engage.match.firstTry')}</span> <b className="tabular-nums">{ftCount}/{n} ({pct}%)</b></li>
                  <li data-testid="sum-best" data-best={bestShown}><span className="text-muted">{et('engage.match.bestCombo')}</span> <b className="tabular-nums">{bestShown}</b></li>
                  {hintedShown > 0 && <li data-testid="sum-hints" data-hinted={hintedShown}><span className="text-muted">{et('engage.match.hintsUsed')}</span> <b className="tabular-nums">{hintedShown}</b></li>}
                </ul>
                {res.explain && <p className="text-[14px] text-ink/85 mt-1.5 leading-snug">{res.explain}</p>}
                <RewardLine reward={res.reward} />
                {missNames.length > 0 && (
                  <div data-testid="match-misses" className="mt-2">
                    <p className="text-[13px] font-bold text-muted">{et('engage.match.misses')}</p>
                    <p className="text-[15px] font-semibold leading-snug">{missNames.join(', ')}</p>
                    <Button variant="soft" className="mt-2 !min-h-[48px]" onClick={reviewMisses} data-testid="match-review">{et('engage.match.reviewMisses')}</Button>
                  </div>
                )}
              </div>
            </FeedbackBar>
          )}
        </>
      )}
    </div>
  );
}
