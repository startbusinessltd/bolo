import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Heart, Lightbulb, Loader2, Mic, MicOff, Pause, Play, RotateCcw, Trophy, Volume2, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Chip, CountUp, IconBadge, PhotoCard, Ring, Screen, Title, Wave, goBack, item, spring, stagger } from '@/components/ui';
import type { OrbState } from '@/components/Orb';
import { haptic } from '@/lib/store';
import { companionById, gameById, langByCode } from '@/lib/data';
import { useStore, type Turn } from '@/lib/store';
import { api } from '@/lib/api';
import { useT, t as tNow, uiLangOf, type Key } from '@/lib/i18n';
import { td as tdIn, useLangName, useTd } from '@/lib/dataText';
import { audioCtx, ensureMic, listenOnce, outLevel, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { ToneButton } from './parts/QuizKit';
import { Caption, NumDot, iconFor } from './parts/ExploreParts';
import { Debate, Twenty, Twister, WordChain, type GameCtx } from './parts/ExploreGames';

type Status = 'ready' | 'playing' | 'paused' | 'over';
const HOW: Record<string, Key[]> = {
  wordchain: ['gamearena.how.wordchain1', 'gamearena.how.wordchain2', 'gamearena.how.wordchain3'],
  twenty: ['gamearena.how.twenty1', 'gamearena.how.twenty2', 'gamearena.how.twenty3'],
  twister: ['gamearena.how.twister1', 'gamearena.how.twister2', 'gamearena.how.twister3'],
  debate: ['gamearena.how.debate1', 'gamearena.how.debate2', 'gamearena.how.debate3'],
};
const BOARDS = { wordchain: WordChain, twenty: Twenty, twister: Twister, debate: Debate } as const;
const STATUS_LINE: Record<OrbState, Key> = { idle: 'gamearena.st.idle', listening: 'gamearena.st.listening', thinking: 'gamearena.st.thinking', speaking: 'gamearena.st.speaking', paused: 'gamearena.paused' };

/**
 * The big round mic for the voice games (it stands in for the orb and keeps its states): accent with a 3D lip;
 * mint while listening, a spinner while thinking, a speaker while Bolo talks, play while paused.
 */
function ArenaMic({ state, paused, label, onClick }: { state: OrbState; paused: boolean; label: string; onClick: () => void }) {
  const reduce = useReducedMotion();
  const listening = state === 'listening';
  return (
    <div className="relative grid place-items-center w-[112px] h-[112px] -my-4">
      {listening && !reduce && <motion.span aria-hidden className="absolute w-[100px] h-[100px] rounded-full border-[3px] border-mint" animate={{ scale: [1, 1.16, 1], opacity: [0.7, 0.15, 0.7] }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }} />}
      {state === 'thinking' && <span aria-hidden className="absolute w-[100px] h-[100px] rounded-full border-[3px] border-cyan/20 border-t-cyan animate-spin" />}
      <button aria-label={label} title={label} onPointerDown={() => haptic()} onClick={onClick}
        className={`relative w-[84px] h-[84px] rounded-full grid place-items-center transition-[transform,box-shadow,background-color] duration-75 ${listening ? 'btn-mint' : 'grad-btn lip'}`}>
        {paused ? <Play size={32} fill="currentColor" /> : state === 'thinking' ? <Loader2 size={30} className="animate-spin" /> : state === 'speaking' ? <Volume2 size={32} /> : <Mic size={32} />}
      </button>
    </div>
  );
}

const bestKey = (id: string) => `bolo-best-${id}`;
const readBest = (id: string) => { try { return Number(localStorage.getItem(bestKey(id))) || 0; } catch { return 0; } };
const writeBest = (id: string, n: number) => { try { localStorage.setItem(bestKey(id), String(n)); } catch { /* storage off */ } };

export default function GameArena() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const t = useT();
  const td = useTd();
  const ln = useLangName();
  const game = gameById(id);
  const learnLang = useStore((s) => s.learnLang);
  const companion = companionById(useStore((s) => s.companionId));
  const language = langByCode(learnLang);

  const [status, setStatus] = useState<Status>('ready');
  const [run, setRun] = useState(0);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(1);
  const [lives, setLives] = useState(3);
  const [words, setWords] = useState(0);                              // the learner's turns this run (mirrors r.spoken)
  const [orb, setOrbState] = useState<OrbState>('idle');
  const [ring, setRing] = useState({ value: 100, text: '' });
  const [hint, setHint] = useState('');
  const [hintOpen, setHintOpen] = useState(false);
  const [resumeTick, setResumeTick] = useState(0);
  const [micNote, setMicNote] = useState(false);
  const [starting, setStarting] = useState(false);
  const [result, setResult] = useState<{ score: number; best: number; xp: number; newBest: boolean } | null>(null);

  const r = useRef({
    status: 'ready' as Status, mounted: true, score: 0, combo: 1, lives: 3, orb: 'idle' as OrbState, hearId: 0, seconds: 0, spoken: 0,
    turns: [] as Turn[], timer: { total: 0, left: 0, running: false, shown: -1, onExpire: () => {} }, tap: null as (() => void) | null, hintAction: null as (() => void) | null,
  }).current;

  useEffect(() => { r.mounted = true; return () => { r.mounted = false; r.hearId++; stopListening(false); stopSpeaking(); }; }, [r]);

  const engine = useMemo(() => {
    const go = (s: Status) => { r.status = s; setStatus(s); };
    const live = () => r.mounted && r.status === 'playing';
    const setOrb = (s: OrbState) => { r.orb = s; setOrbState(s); };
    const pause = () => { if (r.status !== 'playing') return; go('paused'); r.hearId++; stopListening(false); stopSpeaking(); setOrb('paused'); };
    const resume = () => { if (r.status !== 'paused') return; go('playing'); setOrb('idle'); setResumeTick((t) => t + 1); };

    const finish = () => {
      if (r.status === 'over' || r.status === 'ready') return;
      go('over'); r.hearId++; r.timer.running = false; stopListening(false); stopSpeaking(); setOrb('idle');
      const sc = r.score, xp = Math.round(sc / 10) + 5, prev = readBest(game.id), newBest = sc > prev;
      if (newBest) writeBest(game.id, sc);
      const st = useStore.getState();
      // addSession already credits session.xp, so only one of the two paths runs.
      if (r.spoken >= 3) st.addSession({ id: String(Date.now()), date: Date.now(), seconds: Math.round(r.seconds), companionId: st.companionId, topic: game.title, kind: 'game', transcript: r.turns.slice(), xp });
      else st.addXp(xp);
      setResult({ score: sc, best: Math.max(prev, sc), xp, newBest });
      if (sc > 100 && newBest) window.setTimeout(() => { if (r.mounted) useStore.getState().celebrate({ kind: 'game', title: tNow('gamearena.newHigh'), sub: tdIn(uiLangOf(useStore.getState()), game.title), xp }); }, 900);
    };

    const ctx: GameCtx = {
      lang: learnLang, langName: language.name,
      live,
      setOrb,
      hear: async (o = {}) => {
        if (!live()) return null;
        const my = ++r.hearId;
        if (!(await ensureMic())) { setMicNote(true); pause(); return null; }
        if (!live() || my !== r.hearId) return null;
        setOrb('listening');
        const res = await listenOnce({ noSpeechMs: 7000, endSilenceMs: 900, ...o });
        if (!live() || my !== r.hearId || res.reason === 'cancel') return null;
        if (!res.blob) { setOrb('idle'); return ''; }
        setOrb('thinking');
        const text = (await api.stt(res.blob, learnLang)).trim();
        if (!live() || my !== r.hearId) return null;
        setOrb('idle');
        return text;
      },
      say: async (text, o) => {
        if (!live()) return;
        setOrb('speaking');
        await speak(text, { lang: o?.lang ?? learnLang, voice: companion.voice, rate: o?.rate });
        if (live() && r.orb === 'speaking') setOrb('idle');
      },
      addScore: (n) => { r.score += Math.max(0, Math.round(n)); setScore(r.score); },
      hit: (base) => { r.score += Math.round(base * r.combo); r.combo += 1; setScore(r.score); setCombo(r.combo); },
      miss: () => { r.combo = 1; r.lives = Math.max(0, r.lives - 1); setCombo(1); setLives(r.lives); if (r.lives === 0) finish(); return r.lives; },
      startTimer: (sec, onExpire) => { r.timer = { total: sec, left: sec, running: true, shown: sec, onExpire }; setRing({ value: 100, text: String(sec) }); },
      stopTimer: () => { r.timer.running = false; },
      setRing: (value, text) => { r.timer.running = false; setRing({ value, text }); },
      setHint: (text, action) => { r.hintAction = action ?? null; setHint(text); },
      onTap: (fn) => { r.tap = fn; },
      log: (role, text) => { if (!text) return; r.turns.push({ role, content: text }); if (role === 'user') { r.spoken += 1; setWords(r.spoken); } },
      end: finish,
    };
    return { ctx, go, live, setOrb, pause, resume, finish };
  }, [r, game.id, game.title, learnLang, language.name, companion.voice]);

  // game clock + turn countdown (the countdown only runs while it is the learner's move)
  useEffect(() => {
    if (status !== 'playing') return;
    const iv = window.setInterval(() => {
      r.seconds += 0.1;
      const t = r.timer;
      if (!t.running || (r.orb !== 'listening' && r.orb !== 'idle')) return;
      t.left -= 0.1;
      const shown = Math.max(0, Math.ceil(t.left));
      if (shown !== t.shown) { t.shown = shown; setRing({ value: (shown / t.total) * 100, text: String(shown) }); }
      if (t.left <= 0) { t.running = false; t.onExpire(); }
    }, 100);
    return () => clearInterval(iv);
  }, [status, r]);

  const begin = async () => {
    if (starting) return;
    setStarting(true); setMicNote(false);
    audioCtx();
    const ok = await ensureMic();
    if (!r.mounted) return;
    setStarting(false);
    if (!ok) { setMicNote(true); return; }
    Object.assign(r, { score: 0, combo: 1, lives: 3, seconds: 0, spoken: 0, turns: [], tap: null, hintAction: null });
    r.timer.running = false; r.hearId++;
    setScore(0); setCombo(1); setLives(3); setWords(0); setRing({ value: 100, text: '' }); setHint(''); setHintOpen(false); setResult(null);
    engine.setOrb('idle'); setRun((n) => n + 1); engine.go('playing');
  };

  const orbTap = () => {
    if (status !== 'playing') { if (status === 'paused') engine.resume(); return; }
    if (r.orb === 'listening') stopListening(true);
    else if (r.orb === 'speaking') stopSpeaking();
    else if (r.orb === 'idle') r.tap?.();
  };
  const showHint = () => { setHintOpen((o) => !o); if (!hintOpen && r.orb === 'idle' && r.status === 'playing') r.hintAction?.(); };

  const Board = BOARDS[game.id as keyof typeof BOARDS] ?? WordChain;
  const GameIcon = iconFor(game.icon);
  const inPlay = status === 'playing' || status === 'paused';
  const low = r.timer.running && Number(ring.text) <= 3;

  const footer = status === 'ready'
    ? <Button icon={<Play size={18} />} onClick={begin} disabled={starting}>{starting ? t('gamearena.gettingReady') : t('path.start')}</Button>
    : status === 'over'
      ? <div className="space-y-3"><ToneButton tone="mint" onClick={() => goBack(navigate)}>{t('goal.continue')}</ToneButton><Button variant="ghost" icon={<RotateCcw size={18} />} onClick={begin} disabled={starting}>{t('gamearena.playAgain')}</Button></div>
      : undefined;

  const titleWords = td(game.title).split(' ');
  const titleTail = titleWords.length > 1 ? titleWords.pop() : undefined;
  const best = readBest(game.id);
  const headline = result ? (result.newBest && result.score > 0 ? t('gamearena.newBest') : lives === 0 ? t('gamearena.outOfLives') : t('gamearena.gameOver')) : '';

  const hearts = inPlay ? (
    <div className="flex gap-1 items-center pr-1" role="img" aria-label={t.plural('gamearena.livesLeft', lives)}>
      {[0, 1, 2].map((i) => <motion.span key={i} animate={{ scale: i < lives ? 1 : 0.8, opacity: i < lives ? 1 : 0.35 }} transition={spring}><Heart size={22} className={i < lives ? 'text-rose' : 'text-dim'} fill={i < lives ? 'currentColor' : 'none'} /></motion.span>)}
    </div>
  ) : undefined;

  return (
    <Screen back title={status === 'ready' ? undefined : td(game.title)} right={hearts} scroll={false} footer={footer}>
      <div className="h-full flex flex-col">
        {/* HUD */}
        {inPlay && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="shrink-0 pb-2">
            <div className="grid grid-cols-3 gap-2">
              <div className="glass rounded-[18px] px-2 py-2 text-center">
                <div className="text-[11px] font-extrabold tracking-wider text-muted leading-none">{t('gamearena.score')}</div>
                <div className="font-display font-extrabold text-[26px] leading-none tabular-nums mt-1.5"><CountUp to={score} duration={0.4} /></div>
              </div>
              <motion.div key={combo} initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={spring}
                className={`rounded-[18px] px-2 py-2 text-center ${combo > 1 ? 'btn-mango' : 'glass'}`}>
                <div className={`text-[11px] font-extrabold tracking-wider leading-none ${combo > 1 ? '' : 'text-muted'}`}>{t('gamearena.combo')}</div>
                <div className="font-display font-extrabold text-[26px] leading-none tabular-nums mt-1.5">×{combo}</div>
              </motion.div>
              <div className="glass rounded-[18px] px-2 py-2 text-center">
                <div className="text-[11px] font-extrabold tracking-wider text-muted leading-none">{game.id === 'wordchain' ? t('gamearena.words') : t('gamearena.turns')}</div>
                <div className="font-display font-extrabold text-[26px] leading-none tabular-nums mt-1.5">{words}</div>
              </div>
            </div>
            <div className="flex justify-center pt-3">
              <Ring value={ring.value} size={56} stroke={6} color={low ? 'rgb(var(--rose))' : 'rgb(var(--cyan))'} label={undefined}><span className={`tabular-nums ${low ? 'text-rose' : ''}`}>{ring.text}</span></Ring>
            </div>
          </motion.div>
        )}

        {/* board */}
        <div className="relative flex-1 min-h-0">
          {status === 'ready' && (
            // -mx-[var(--page-x)] px-[var(--page-x)]: the scroller spans the full width so the cards' soft shadows are not clipped into a hard-edged block
            <motion.div variants={stagger} initial="hidden" animate="show" className="h-full overflow-y-auto no-scrollbar -mx-[var(--page-x)] px-[var(--page-x)] flex flex-col">
              <div className="my-auto space-y-3 py-3">
              <motion.div variants={item}>
                <PhotoCard image={game.image} side="cover" minH={280}>
                  <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center h-8 px-3 rounded-full bg-surface text-ink text-[13px] font-bold shadow-sm">{t('gamearena.playedIn', { lang: ln(learnLang) })}</span>
                    {best > 0 && <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-surface text-ink text-[13px] font-bold shadow-sm tabular-nums"><Trophy size={14} className="text-cyan" />{t('gamearena.best', { n: best })}</span>}
                  </div>
                  <IconBadge size={48}><GameIcon size={22} strokeWidth={2.2} /></IconBadge>
                  <Title className="mt-3">{titleWords.join(' ')}{titleTail && <> <em>{titleTail}</em></>}</Title>
                  <p className="text-muted text-[14px] mt-1.5 leading-snug">{td(game.blurb)}</p>
                </PhotoCard>
              </motion.div>
              <motion.div variants={item} className="glass rounded-xl3 p-4">
                <div className="font-display font-bold text-[16px]">{t('gamearena.howTo')}</div>
                <ol className="mt-3.5 space-y-3.5">
                  {(HOW[game.id] ?? []).map((line, i) => (
                    <li key={line} className="flex items-center gap-3 text-[15px] leading-snug"><NumDot n={i + 1} />{t(line)}</li>
                  ))}
                </ol>
              </motion.div>
              {micNote && <p className="text-[13px] text-amber flex items-center gap-2"><MicOff size={14} />{t('gamearena.micToPlay')}</p>}
              </div>
            </motion.div>
          )}

          {inPlay && (
            <div className={`h-full overflow-y-auto no-scrollbar transition-opacity ${status === 'paused' ? 'opacity-30' : ''}`}>
              <Board key={run} ctx={engine.ctx} resumeTick={resumeTick} />
            </div>
          )}
          <AnimatePresence>
            {status === 'paused' && (
              <motion.div key="paused" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center">
                <div className="text-center">
                  <div className="font-display font-extrabold text-[26px]">{t('gamearena.paused')}</div>
                  <p className="text-muted text-[14px] mt-1">{micNote ? t('gamearena.micResume') : t('gamearena.tapResume')}</p>
                </div>
              </motion.div>
            )}
            {inPlay && hintOpen && hint && (
              <motion.div key="hint" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} onClick={() => setHintOpen(false)} role="status" className="absolute left-0 right-0 bottom-2 rounded-xl2 bg-surface2 border border-cyan/60 px-4 py-3 text-[14px] flex items-start gap-2.5">
                <Lightbulb size={16} className="text-cyan shrink-0 mt-0.5" />{hint}
              </motion.div>
            )}
          </AnimatePresence>

          {status === 'over' && result && (
            <motion.div variants={stagger} initial="hidden" animate="show" className="h-full overflow-y-auto no-scrollbar flex flex-col justify-center gap-3 py-2">
              <motion.div variants={item} className="glass rounded-xl3 border-2 px-5 pt-5 pb-4 text-center">
                <motion.div initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }}
                  className={`mx-auto w-[96px] h-[96px] [@media(max-height:700px)]:w-[72px] [@media(max-height:700px)]:h-[72px] rounded-full grid place-items-center border-2 border-b-[6px] ${result.newBest && result.score > 0 ? 'bg-amber/15 border-amber/50 text-amber' : 'bg-cyan/15 border-cyan/40 text-cyan'}`}>
                  <Trophy size={40} strokeWidth={2.2} />
                </motion.div>
                <div className="font-display font-extrabold text-[26px] leading-tight tracking-tight mt-3">{headline}</div>
                <div className="font-display font-extrabold text-[64px] [@media(max-height:700px)]:text-[48px] leading-none tracking-tight mt-2"><CountUp to={result.score} duration={1.1} /></div>
                <Caption className="mt-2">{t('gamearena.pointsIn', { game: td(game.title) })}</Caption>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <span className="inline-flex items-center gap-2 h-11 pl-1.5 pr-4 rounded-full bg-amber/10 border-2 border-b-4 border-amber/50 font-display font-extrabold text-[18px] text-amber tabular-nums">
                    <span aria-hidden className="w-8 h-8 rounded-full grid place-items-center bg-amber/20"><Zap size={16} fill="currentColor" /></span>+<CountUp to={result.xp} /> XP
                  </span>
                  <span className="inline-flex items-center gap-2 h-11 px-4 rounded-full border-2 border-b-4 border-ink/10 font-display font-bold text-[16px] tabular-nums"><Trophy size={16} className="text-cyan" />{t('gamearena.best', { n: result.best })}</span>
                </div>
              </motion.div>
            </motion.div>
          )}
        </div>

        {/* mic + controls */}
        {inPlay && (
          <div className="shrink-0 pt-1 pb-[max(10px,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between">
              <Chip icon={<Lightbulb size={16} />} active={hintOpen} onClick={showHint} className={hint ? '' : 'opacity-40 pointer-events-none'}>{t('gamearena.hint')}</Chip>
              <ArenaMic state={orb} paused={status === 'paused'} label={t(STATUS_LINE[orb])} onClick={orbTap} />
              <Chip icon={status === 'paused' ? <Play size={16} /> : <Pause size={16} />} active={status === 'paused'} onClick={status === 'paused' ? engine.resume : engine.pause}>{status === 'paused' ? t('gamearena.resume') : t('gamearena.pause')}</Chip>
            </div>
            <div className="h-5 mt-0.5 flex items-center justify-center [@media(max-height:700px)]:hidden" aria-hidden>
              {orb === 'listening' && <Wave bars={22} height={22} color="rgb(var(--mint))" />}
              {orb === 'speaking' && <Wave bars={22} height={22} level={outLevel} />}
            </div>
            <p className={`text-center text-[14px] font-display font-bold ${orb === 'listening' ? 'text-mint' : orb === 'thinking' || orb === 'speaking' ? 'text-cyan' : 'text-muted'}`} aria-live="polite">{t(STATUS_LINE[orb])}</p>
          </div>
        )}
      </div>
    </Screen>
  );
}
