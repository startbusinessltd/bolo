// The four voice games. Each one is a board that drives itself through the shared GameCtx from GameArena.
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Flag, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { Pill, Ring, Skeleton, spring } from '@/components/ui';
import type { OrbState } from '@/components/Orb';
import type { LangCode } from '@/lib/data';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { stopListening } from '@/lib/voice';
import { useT } from '@/lib/i18n';
import { Caption, WhoTag } from './ExploreParts';
import { ToneButton } from './QuizKit';

export interface GameCtx {
  lang: LangCode; langName: string;
  /** false once the game is paused, over or unmounted */
  live: () => boolean;
  /** record one utterance and transcribe it. null = cancelled (pause / timeout), '' = nothing heard */
  hear: (o?: { noSpeechMs?: number; endSilenceMs?: number; maxMs?: number }) => Promise<string | null>;
  say: (text: string, o?: { lang?: string; rate?: number }) => Promise<void>;
  setOrb: (s: OrbState) => void;
  addScore: (n: number) => void;
  /** +base × combo, then combo + 1 */
  hit: (base: number) => void;
  /** combo reset and one life lost. Returns lives left (0 ends the game). */
  miss: () => number;
  startTimer: (seconds: number, onExpire: () => void) => void;
  stopTimer: () => void;
  /** show a static value in the HUD ring (0–100) */
  setRing: (value: number, text: string) => void;
  setHint: (text: string, action?: () => void) => void;
  /** what a tap on the idle orb does */
  onTap: (fn: (() => void) | null) => void;
  log: (role: 'user' | 'assistant', text: string) => void;
  end: () => void;
}
export interface GameProps { ctx: GameCtx; resumeTick: number; }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const shuffle = <T,>(a: T[]) => a.map((v) => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/**
 * Step runner. `begin(redo)` marks the start of an async step and returns `ok()`, which turns false as soon as the
 * game is paused / over / unmounted or a newer step began. `redo` is what runs when the learner resumes from pause.
 */
function useSteps(ctx: GameCtx, resumeTick: number, start: () => void) {
  const alive = useRef(false); const tok = useRef(0); const redo = useRef<() => void>(() => {});
  const startRef = useRef(start); startRef.current = start;
  useEffect(() => {
    alive.current = true;
    const t = window.setTimeout(() => startRef.current(), 250); // also keeps StrictMode from starting twice
    return () => { alive.current = false; tok.current++; clearTimeout(t); };
  }, []);
  const first = useRef(resumeTick);
  useEffect(() => { if (resumeTick !== first.current) redo.current(); }, [resumeTick]);
  return useCallback((again: () => void) => { redo.current = again; const t = ++tok.current; return () => alive.current && ctx.live() && t === tok.current; }, [ctx]);
}
const useBump = () => useReducer((x: number) => x + 1, 0)[1];

// ------------------------------------------------------------------ Word Chain
const EN_WORDS: Record<string, string[]> = {
  a: ['apple', 'animal', 'answer'], b: ['banana', 'bridge', 'butter'], c: ['candle', 'cloud', 'cricket'], d: ['door', 'dinner', 'dream'], e: ['elephant', 'evening', 'engine'],
  f: ['flower', 'friend', 'forest'], g: ['garden', 'guitar', 'glass'], h: ['house', 'honey', 'hammer'], i: ['island', 'ice', 'idea'], j: ['jacket', 'juice', 'jungle'],
  k: ['kitchen', 'kite', 'king'], l: ['lemon', 'letter', 'light'], m: ['market', 'mountain', 'music'], n: ['night', 'number', 'nest'], o: ['orange', 'ocean', 'office'],
  p: ['pencil', 'paper', 'planet'], q: ['queen', 'question', 'quiet'], r: ['river', 'rabbit', 'radio'], s: ['sugar', 'summer', 'street'], t: ['table', 'train', 'tiger'],
  u: ['umbrella', 'uncle', 'uniform'], v: ['village', 'violin', 'voice'], w: ['window', 'water', 'winter'], x: ['xylophone', 'xenon'], y: ['yellow', 'yogurt', 'year'], z: ['zebra', 'zero', 'zoo'],
};
const strip = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isLatin = (w: string) => /^[a-z]+$/.test(strip(w));
const cleanWord = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');

export function WordChain({ ctx, resumeTick }: GameProps) {
  const t = useT();
  const g = useRef({ chain: [] as { w: string; by: 'ai' | 'you' }[], used: new Set<string>(), need: '', msg: '', bad: false, loading: true }).current;
  const bump = useBump();
  const begin = useSteps(ctx, resumeTick, () => void aiTurn());

  const localWord = (letter: string) => {
    if (ctx.lang !== 'en') return '';
    const pool = (letter ? EN_WORDS[letter] ?? [] : Object.values(EN_WORDS).flat()).filter((w) => !g.used.has(w));
    return pool.length ? pick(pool) : '';
  };
  const add = (w: string, by: 'ai' | 'you') => { g.chain.push({ w, by }); g.used.add(w); g.need = isLatin(w) ? strip(w).slice(-1) : ''; g.msg = ''; g.bad = false; g.loading = false; bump(); };

  async function aiTurn() {
    const ok = begin(() => void aiTurn());
    ctx.stopTimer(); ctx.setOrb('thinking');
    const letter = g.need; const prev = g.chain[g.chain.length - 1]?.w;
    const rule = letter ? ` that starts with the letter "${letter}"` : prev ? ` that starts with the last letter or sound of "${prev}"` : '';
    const r = await api.generate<{ word?: string }>(`You are playing a word chain game in ${ctx.langName}. Return only JSON {"word":"..."} with one common, single ${ctx.langName} word${rule}, written in its normal script, that is not in the used list.`, `Used words: [${[...g.used].join(', ')}]`, 0.9);
    if (!ok()) return;
    let w = cleanWord(typeof r?.word === 'string' ? r.word : '');
    if (!w || g.used.has(w) || (letter && isLatin(w) && strip(w)[0] !== letter)) w = localWord(letter);
    if (!w) { // the AI is stuck: the learner gets a bonus and starts a fresh chain
      g.msg = t('exgames.stuck'); g.bad = false; g.need = ''; g.loading = false; ctx.addScore(20); bump();
      return void learnerTurn(true);
    }
    add(w, 'ai'); ctx.log('assistant', w);
    const ok2 = begin(() => void learnerTurn(true));
    await ctx.say(w);
    if (!ok2()) return;
    void learnerTurn(true);
  }

  async function fail(msg: string) {
    const ok = begin(() => void learnerTurn(true));
    ctx.stopTimer(); g.msg = msg; g.bad = true; bump();
    if (ctx.miss() === 0) return;
    ctx.setOrb('idle');
    await sleep(1200);
    if (ok()) void learnerTurn(true);
  }
  const timeUp = () => { stopListening(false); void fail(t('exgames.timeUp')); };

  async function learnerTurn(fresh: boolean) {
    const ok = begin(() => void learnerTurn(false));
    if (fresh) ctx.startTimer(12, timeUp);
    const example = localWord(g.need);
    ctx.setHint(g.need ? (example ? t('exgames.hintLetterEx', { letter: g.need.toUpperCase(), word: example }) : t('exgames.hintLetter', { letter: g.need.toUpperCase() })) : t('exgames.hintAny'));
    ctx.onTap(null);
    const text = await ctx.hear();
    if (text === null || !ok()) return;
    const w = cleanWord(text.trim().split(/\s+/)[0] ?? '');
    if (!w) return void learnerTurn(false);
    ctx.log('user', w);
    if (g.used.has(w)) return void fail(t('exgames.used', { word: w }));
    if (g.need && isLatin(w) && strip(w)[0] !== g.need) return void fail(t('exgames.wrongStart', { word: w, letter: g.need.toUpperCase() }));
    ctx.stopTimer(); ctx.hit(10); add(w, 'you');
    void aiTurn();
  }

  const last = g.chain[g.chain.length - 1];
  return (
    <div className="h-full flex flex-col gap-3">
      <div className="glass rounded-2xl border-2 p-4 flex items-center gap-4">
        <motion.div key={g.need || 'any'} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring} className="grad-btn lip w-16 h-16 mb-1 rounded-2xl grid place-items-center font-display font-extrabold text-[32px] shrink-0 uppercase">{g.need || '∗'}</motion.div>
        <div className="flex-1 min-w-0">
          <Caption>{last?.by === 'ai' ? t('exgames.yourTurn') : t('exgames.boloThinking')}</Caption>
          <div className="font-display font-bold text-[16px] mt-0.5 leading-snug">{g.loading ? t('exgames.picking') : g.need ? t.rich('exgames.sayStartsWith', { letter: <b className="text-cyan uppercase">{g.need}</b> }) : t('exgames.sayAnyNew')}</div>
        </div>
      </div>
      <AnimatePresence mode="wait">
        {g.msg && <motion.p key={g.msg} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} role="status" className={`rounded-2xl border-2 px-4 py-2.5 text-[14px] font-semibold ${g.bad ? 'text-rose border-rose/40 bg-rose/10' : 'text-mint border-mint/40 bg-mint/10'}`}>{g.msg}</motion.p>}
      </AnimatePresence>
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
        {g.loading ? <div className="space-y-2"><Skeleton className="h-[52px] w-full" /><Skeleton className="h-[52px] w-full" /></div> : (
          <div className="space-y-2">
            {g.chain.slice().reverse().map((c, i) => (
              <motion.div key={c.w} layout initial={{ opacity: 0, y: -10 }} animate={{ opacity: i === 0 ? 1 : 0.65, y: 0 }} transition={spring}
                className={`rounded-2xl border-2 min-h-[56px] px-4 flex items-center justify-between gap-3 ${c.by === 'you' ? 'border-cyan/40 bg-cyan/10' : 'border-ink/10 bg-surface'}`}>
                <span className="font-display font-bold text-[17px] truncate">{c.w}</span>
                <WhoTag who={c.by === 'ai' ? 'ai' : 'you'} />
              </motion.div>
            ))}
          </div>
        )}
      </div>
      <div className="text-[12px] text-muted text-right tabular-nums">{t.plural('exgames.words', g.chain.length)}</div>
    </div>
  );
}

// ---------------------------------------------------------------- 20 Questions
const SECRETS = [{ answer: 'elephant', category: 'animal' }, { answer: 'bicycle', category: 'vehicle' }, { answer: 'mango', category: 'fruit' }, { answer: 'umbrella', category: 'everyday object' }, { answer: 'mobile phone', category: 'gadget' }, { answer: 'tea', category: 'drink' }, { answer: 'moon', category: 'thing in the sky' }, { answer: 'pillow', category: 'thing at home' }];

export function Twenty({ ctx, resumeTick }: GameProps) {
  const t = useT();
  const g = useRef({ answer: '', category: '', intro: '', introLang: 'en' as string, qa: [] as { q: string; a: string }[], asked: 0, pending: '', msg: '', done: false, won: false }).current;
  const bump = useBump();
  const begin = useSteps(ctx, resumeTick, () => void setup());

  async function setup() {
    const ok = begin(() => void setup());
    ctx.setOrb('thinking'); ctx.setRing(100, '20');
    if (!g.answer) {
      const r = await api.generate<{ answer?: string; category?: string; intro?: string }>(`You host a game of 20 Questions for a ${ctx.langName} learner. Secretly pick one simple, concrete, everyday thing (an animal, food, object or place). Return only JSON {"answer":"the thing in ${ctx.langName}","category":"a 1-3 word category in ${ctx.langName}","intro":"one short sentence in ${ctx.langName} that names only the category and invites yes/no questions"}.`, 'Pick one now. Avoid: ' + SECRETS.map((s) => s.answer).slice(0, 4).join(', '), 1);
      if (!ok()) return;
      if (r && typeof r.answer === 'string' && r.answer.trim() && typeof r.category === 'string' && r.category.trim()) {
        g.answer = r.answer.trim(); g.category = r.category.trim();
        if (typeof r.intro === 'string' && r.intro.trim()) { g.intro = r.intro.trim(); g.introLang = ctx.lang; }
      } else { const s = pick(SECRETS); g.answer = s.answer; g.category = s.category; }
      if (!g.intro) g.intro = `I am thinking of something. The category is ${g.category}. Ask me yes or no questions.`;
    }
    ctx.setHint(t('exgames.twentyHint', { cat: g.category }));
    ctx.onTap(() => void ask());
    bump();
    const ok2 = begin(() => void ask());
    await ctx.say(g.intro, { lang: g.introLang });
    if (ok2()) void ask();
  }

  async function wrapUp() {
    const ok = begin(() => void wrapUp());
    if (!g.won) { bump(); await ctx.say(g.answer); if (!ok()) return; }
    await sleep(g.won ? 500 : 1400);
    if (ok()) ctx.end();
  }

  async function ask() {
    if (g.done) return void wrapUp();
    const ok = begin(() => void ask());
    const text = await ctx.hear();
    if (text === null || !ok()) return;
    if (!text) { g.msg = t('exgames.tapToAsk'); bump(); begin(() => {}); return; }
    g.msg = ''; g.pending = text; ctx.log('user', text); ctx.setOrb('thinking'); bump();
    const r = await api.generate<{ reply?: string; guessed?: boolean }>(`You host a game of 20 Questions for a ${ctx.langName} learner. The secret answer is "${g.answer}" (category: ${g.category}). The learner asks a yes/no question or makes a guess. Return only JSON {"reply":"Yes or No in ${ctx.langName}, plus one short simple sentence in ${ctx.langName}. Never say the secret answer unless they guessed it.","guessed":true only if the learner clearly named the secret answer, else false}.`, `Learner said: "${text}"`, 0.3);
    if (!ok()) return;
    let reply = typeof r?.reply === 'string' ? r.reply.trim() : ''; let guessed = r?.guessed === true; let lang: string = ctx.lang; let counts = true;
    if (!reply) { // model unavailable: judge a direct guess locally
      guessed = text.toLowerCase().includes(g.answer.toLowerCase()); counts = guessed; lang = 'en';
      reply = guessed ? `Yes! It is ${g.answer}.` : 'Hmm, I am not sure. Ask me in another way.';
    }
    if (counts) g.asked += 1;
    g.pending = ''; g.qa.unshift({ q: text, a: reply }); ctx.log('assistant', reply);
    ctx.setRing(((20 - g.asked) / 20) * 100, String(20 - g.asked));
    if (guessed) { g.done = true; g.won = true; ctx.addScore(60 + 6 * (20 - g.asked)); } else { ctx.addScore(2); if (g.asked >= 20) g.done = true; }
    bump();
    await ctx.say(reply, { lang });
    if (!ok()) return;
    if (g.done) return void wrapUp();
    void ask();
  }

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="glass rounded-2xl border-2 p-4 flex items-center justify-between gap-3">
        <div className="min-w-0"><Caption>{t('exgames.thinkingOf')}</Caption><div className="font-display font-extrabold text-[22px] leading-tight mt-0.5 truncate">{g.done ? g.answer : g.category ? t('exgames.secretCat', { cat: g.category }) : t('exgames.somethingSecret')}</div></div>
        <span className="shrink-0 tabular-nums"><Pill tone="accent">{t('exgames.qOf', { n: Math.min(20, g.asked + (g.done ? 0 : 1)) })}</Pill></span>
      </div>
      {g.done && <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={`rounded-2xl border-2 px-4 py-2.5 text-[14px] font-semibold ${g.won ? 'text-mint border-mint/40 bg-mint/10' : 'text-amber border-amber/40 bg-amber/10'}`}>{g.won ? t('exgames.gotIt', { n: g.asked }) : t('exgames.outOfQuestions')}</motion.p>}
      {g.msg && <p role="status" className="text-[14px] text-amber">{g.msg}</p>}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-2">
        {g.pending && <div className="glass rounded-2xl border-2 px-4 py-3 flex items-start justify-between gap-3 opacity-70"><span className="font-display font-bold text-[15px] leading-snug">{g.pending}</span><WhoTag who="you" /></div>}
        {!g.qa.length && !g.pending && (g.category ? <p className="text-muted text-[14px]">{t('exgames.askLike')}</p> : <div className="space-y-2"><Skeleton className="h-[52px] w-full" /><Skeleton className="h-[52px] w-full" /></div>)}
        <AnimatePresence initial={false}>
          {g.qa.map((x, i) => (
            <motion.div key={g.qa.length - i} layout initial={{ opacity: 0, y: -10 }} animate={{ opacity: i === 0 ? 1 : 0.65, y: 0 }} className="glass rounded-2xl border-2 px-4 divide-y divide-ink/10">
              <div className="py-3 flex items-start justify-between gap-3"><span className="font-display font-bold text-[15px] leading-snug">{x.q}</span><WhoTag who="you" /></div>
              <div className="py-3 flex items-start justify-between gap-3"><span className="text-[14px] text-ink/85 leading-snug">{x.a}</span><WhoTag who="ai" /></div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ------------------------------------------------------------- Tongue Twisters
const TWISTERS = [
  'She sells seashells by the seashore',
  'Red lorry, yellow lorry, red lorry, yellow lorry',
  'Peter Piper picked a peck of pickled peppers',
  'How much wood would a woodchuck chuck',
  'Fresh fried fish, fish fresh fried',
  'I scream, you scream, we all scream for ice cream',
  'Six slippery snails slid slowly seaward',
  'A proper copper coffee pot',
];
const ROUNDS = 5;
const tokens = (s: string) => { const t = s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean); return t.length > 1 ? t : [...(t[0] ?? '')]; };

export function Twister({ ctx, resumeTick }: GameProps) {
  const t = useT();
  const g = useRef({ list: [] as string[], lang: 'en' as string, round: 0, res: null as null | { hits: boolean[]; pct: number; heard: string }, msg: '' }).current;
  const bump = useBump();
  const begin = useSteps(ctx, resumeTick, () => void setup());
  const current = g.list[g.round] ?? '';

  async function setup() {
    const ok = begin(() => void setup());
    ctx.setOrb('thinking');
    let list = TWISTERS;
    if (ctx.lang !== 'en') {
      const r = await api.generate<{ twisters?: unknown }>(`Return only JSON {"twisters":[...]} with 6 short, well-known tongue twisters in ${ctx.langName}, written in its normal script, each 4 to 10 words.`, 'Give them now.', 0.7);
      if (!ok()) return;
      const got = Array.isArray(r?.twisters) ? r.twisters.filter((s): s is string => typeof s === 'string' && s.trim().length > 5).map((s) => s.trim()) : [];
      if (got.length >= ROUNDS) { list = got; g.lang = ctx.lang; }
    }
    if (!ok()) return;
    g.list = shuffle(list).slice(0, ROUNDS); g.round = 0;
    ctx.setOrb('idle'); showRound();
  }

  function showRound() {
    g.res = null; g.msg = '';
    const line = g.list[g.round];
    ctx.setRing((g.round / ROUNDS) * 100, `${g.round + 1}/${ROUNDS}`);
    ctx.setHint(t('exgames.twisterHint'), () => void ctx.say(line, { lang: g.lang, rate: 0.8 }));
    ctx.onTap(() => void attempt());
    begin(() => ctx.setOrb('idle'));
    bump();
  }

  async function attempt() {
    if (g.res || !g.list.length) return;
    const ok = begin(() => ctx.setOrb('idle'));
    g.msg = ''; bump();
    const text = await ctx.hear();
    if (text === null || !ok()) return;
    if (!text) { g.msg = t('exgames.notHeard'); bump(); return; }
    ctx.log('user', text);
    const said = tokens(text); const bag = new Map<string, number>();
    said.forEach((w) => bag.set(w, (bag.get(w) ?? 0) + 1));
    const hits = tokens(g.list[g.round]).map((w) => { const n = bag.get(w) ?? 0; if (n > 0) { bag.set(w, n - 1); return true; } return false; });
    const pct = Math.round((hits.filter(Boolean).length / Math.max(1, hits.length)) * 100);
    g.res = { hits, pct, heard: text }; bump();
    if (pct >= 70) ctx.hit(Math.round(pct * 0.3)); else if (pct >= 40) ctx.addScore(Math.round(pct * 0.2)); else ctx.miss();
  }

  const next = () => { if (g.round + 1 >= ROUNDS) return ctx.end(); g.round += 1; showRound(); };

  if (!g.list.length) return <div className="glass rounded-2xl border-2 p-4 space-y-3"><Skeleton className="h-4 w-28" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-2/3" /></div>;
  const words = current.split(/\s+/); const single = words.length === 1;
  const parts = single ? [...current] : words; let k = 0;
  return (
    <div className="h-full flex flex-col gap-3">
      <div className="glass rounded-2xl border-2 p-5">
        <Caption>{t('exgames.roundOf', { n: g.round + 1, total: ROUNDS })}</Caption>
        <AnimatePresence mode="wait">
          <motion.p key={g.round} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="font-display font-extrabold text-[26px] leading-snug tracking-tight mt-2">
            {parts.map((w, i) => {
              const counts = /[\p{L}\p{N}]/u.test(w); const hit = counts && g.res ? g.res.hits[k] : undefined; if (counts) k += 1;
              return <span key={i} className={`transition-colors ${hit === undefined ? '' : hit ? 'text-mint' : 'text-rose'}`}>{w}{single ? '' : ' '}</span>;
            })}
          </motion.p>
        </AnimatePresence>
      </div>
      <div className="flex-1" />
      {g.msg && <p role="status" className="text-[14px] text-amber">{g.msg}</p>}
      {g.res ? (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={`rounded-2xl border-2 p-4 ${g.res.pct >= 70 ? 'border-mint/40 bg-mint/10' : g.res.pct >= 40 ? 'border-amber/40 bg-amber/10' : 'border-rose/40 bg-rose/10'}`}>
          <div className="flex items-start justify-between gap-3"><p className="text-[14px] text-ink/85 leading-snug">“{g.res.heard}”</p><WhoTag who="you" /></div>
          <div className="flex items-end justify-between gap-3 mt-3">
            <div><span className="font-display font-extrabold text-[40px] leading-none tabular-nums">{g.res.pct}<span className="text-[18px] text-muted font-bold">%</span></span><span className={`text-[13px] font-medium ml-2 ${g.res.pct >= 70 ? 'text-mint' : g.res.pct >= 40 ? 'text-amber' : 'text-rose'}`}>{g.res.pct >= 70 ? t('exgames.clean') : g.res.pct >= 40 ? t('exgames.close') : t('exgames.tricky')}</span></div>
            <ToneButton tone={g.res.pct >= 70 ? 'mint' : g.res.pct >= 40 ? 'mango' : 'coral'} className="!w-auto !min-h-[48px] !px-5 shrink-0" icon={g.round + 1 >= ROUNDS ? <Flag size={16} /> : <ArrowRight size={16} />} onClick={next}>{g.round + 1 >= ROUNDS ? t('lesson.finish') : t('welcome.next')}</ToneButton>
          </div>
        </motion.div>
      ) : <p className="text-[13px] text-muted">{t('exgames.tapThenSay')}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Quick Debate
const DEBATE_PRAISE = 'Nice effort. You kept talking and made your point.';
const DEBATE_TIP = 'Next time, add one real example from your own life.';
const TOPICS = [{ topic: 'Cats are better pets than dogs', side: 'for' }, { topic: 'Working from home is better than the office', side: 'against' }, { topic: 'Tea is better than coffee', side: 'for' }, { topic: 'Everyone should learn to cook', side: 'for' }, { topic: 'Mobile phones should be banned in classrooms', side: 'against' }, { topic: 'Summer is better than winter', side: 'against' }];

export function Debate({ ctx, resumeTick }: GameProps) {
  const t = useT();
  const g = useRef({ topic: '', side: 'for' as 'for' | 'against', topicLang: 'en' as string, said: '', judging: false, msg: '', result: null as null | { score: number; praise: string; tip: string } }).current;
  const bump = useBump();
  const begin = useSteps(ctx, resumeTick, () => void setup());

  async function setup() {
    const ok = begin(() => void setup());
    ctx.setOrb('thinking'); ctx.setRing(100, '45');
    if (!g.topic) {
      const r = await api.generate<{ topic?: string; side?: string }>(`You set up a light, fun one-minute debate for a ${ctx.langName} learner. Return only JSON {"topic":"a short, harmless everyday statement in ${ctx.langName} that people can agree or disagree with","side":"for" or "against"}. No politics or religion.`, 'Give one now.', 1);
      if (!ok()) return;
      if (r && typeof r.topic === 'string' && r.topic.trim()) { g.topic = r.topic.trim().replace(/\.$/, ''); g.side = String(r.side).toLowerCase().includes('against') ? 'against' : 'for'; g.topicLang = ctx.lang; }
      else { const t = pick(TOPICS); g.topic = t.topic; g.side = t.side as 'for' | 'against'; }
    }
    ctx.setHint(t('exgames.debateHint'));
    ctx.onTap(() => void argue());
    begin(() => ctx.setOrb('idle'));
    bump();
    await ctx.say(g.topicLang === 'en' ? `${g.topic}. You are ${g.side === 'for' ? 'for' : 'against'} it. Tap the orb and speak.` : g.topic, { lang: g.topicLang });
  }

  async function argue() {
    if (g.result || g.judging || !g.topic) return;
    const ok = begin(() => { ctx.setRing(100, '45'); ctx.setOrb('idle'); });
    g.msg = ''; bump();
    ctx.startTimer(45, () => stopListening(true));
    const text = await ctx.hear({ maxMs: 45000, endSilenceMs: 2500 });
    ctx.stopTimer();
    if (text === null || !ok()) return;
    if (!text) { g.msg = t('exgames.notHeard'); ctx.setRing(100, '45'); bump(); return; }
    ctx.log('user', text); g.said = text; g.judging = true; bump();
    void judge();
  }

  async function judge() {
    if (g.result) return;
    const ok = begin(() => void judge());
    ctx.setOrb('thinking');
    const level = useStore.getState().dna?.level || 'B1';
    const r = await api.generate<{ score?: number; praise?: string; tip?: string }>(`You are a warm debate judge for a ${ctx.langName} learner (level ${level}). Topic: "${g.topic}". The learner argued ${g.side} it. Judge clarity, reasons and fluency, generously. Return only JSON {"score": integer 0-100, "praise":"one warm, specific sentence in ${ctx.langName}", "tip":"one short, practical tip in simple English"}.`, `Learner said: "${g.said}"`, 0.4);
    if (!ok()) return;
    const words = g.said.split(/\s+/).filter(Boolean).length;
    const score = Math.max(0, Math.min(100, Math.round(typeof r?.score === 'number' ? r.score : Math.min(88, 35 + words))));
    const local = typeof r?.praise !== 'string' || !r.praise.trim();
    g.result = { score, praise: local ? DEBATE_PRAISE : r!.praise!.trim(), tip: typeof r?.tip === 'string' && r.tip.trim() ? r.tip.trim() : DEBATE_TIP };
    g.judging = false;
    ctx.addScore(Math.round(score * 1.5)); ctx.setRing(score, String(score)); ctx.log('assistant', g.result.praise); ctx.setHint(g.result.tip === DEBATE_TIP ? t('gamex.tip') : g.result.tip); ctx.onTap(null);
    begin(() => ctx.setOrb('idle')); bump();
    await ctx.say(g.result.praise, { lang: local ? 'en' : ctx.lang });
  }

  if (!g.topic) return <div className="glass rounded-2xl border-2 p-4 space-y-3"><Skeleton className="h-4 w-20" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-3/5" /></div>;
  const For = g.side === 'for';
  return (
    <div className="h-full flex flex-col gap-3">
      <div className="glass rounded-2xl border-2 p-5">
        <div className="flex items-center justify-between gap-3">
          <Caption>{t('exgames.topic')}</Caption>
          <Pill tone={For ? 'mint' : 'rose'} icon={For ? <ThumbsUp size={14} /> : <ThumbsDown size={14} />}>{For ? t('exgames.youFor') : t('exgames.youAgainst')}</Pill>
        </div>
        <motion.h2 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="font-display font-extrabold text-[24px] leading-snug tracking-tight mt-3">{g.topic}</motion.h2>
      </div>
      <div className="flex-1 min-h-3" />
      {g.msg && <p role="status" className="text-[14px] text-amber">{g.msg}</p>}
      {g.result ? (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-2xl border-2 p-4 space-y-3">
          <div className="flex items-center gap-4">
            <Ring value={g.result.score} size={84} stroke={8} />
            <div className="min-w-0"><p className="text-[15px] font-medium leading-snug">{g.result.praise === DEBATE_PRAISE ? t('gamex.praise') : g.result.praise}</p><p className="text-[13px] text-muted mt-1.5 leading-snug">{t('exgames.tip', { tip: g.result.tip === DEBATE_TIP ? t('gamex.tip') : g.result.tip })}</p></div>
          </div>
          <div className="flex justify-end"><ToneButton tone="mint" className="!w-auto !min-h-[48px] !px-5" icon={<Flag size={16} />} onClick={ctx.end}>{t('lesson.finish')}</ToneButton></div>
        </motion.div>
      ) : g.judging ? <p className="text-[14px] text-cyan font-display font-bold">{t('exgames.judging')}</p> : <p className="text-[13px] text-muted">{t('exgames.argueNote')}</p>}
    </div>
  );
}
