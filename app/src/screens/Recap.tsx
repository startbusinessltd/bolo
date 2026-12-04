import { AnimatePresence, motion } from 'framer-motion';
import { Check, CloudOff, CloudUpload, Flame, Layers, Loader2, Play, Plus, RotateCcw, SearchX, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Orb } from '@/components/Orb';
import { useOldServer, useOnline } from '@/components/Safety';
import { Aurora, Button, Card, Chip, CountUp, EmptyState, IconButton, Img, Ring, Screen, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { companionById } from '@/lib/data';
import { onOwedSettled, owedEvents, settle } from '@/lib/owed';
import { haptic, useStore, type Turn } from '@/lib/store';
import { speak, stopSpeaking } from '@/lib/voice';
import { NATIVE_FONT } from './parts/CoreExplainSheet';

// Guards against analysing the same session twice (StrictMode / quick re-mounts).
const inflight = new Set<string>();
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const isScore = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
// Below this there is too little speech for a fair score: the talk is not sent for analysis and gets no numbers.
const MIN_SECONDS = 20, MIN_WORDS = 8;
const learnerWords = (turns: Turn[]) => turns.filter((t) => t.role === 'user').map((t) => t.content).join(' ').split(/\s+/).filter(Boolean).length;
/** "17 sec" under a minute, whole minutes after that. */
const lengthOf = (seconds: number) => (seconds < 60 ? `${Math.max(1, Math.round(seconds))} sec` : `${Math.round(seconds / 60)} min`);

export default function Recap() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const session = useStore((s) => s.sessions.find((x) => x.id === id));
  const learnLang = useStore((s) => s.learnLang);
  const updateSession = useStore((s) => s.updateSession);
  const addVocab = useStore((s) => s.addVocab);
  const [failed, setFailed] = useState(false);
  const [short, setShort] = useState(false);   // the server said there was too little speech
  const [attempt, setAttempt] = useState(0);
  const streak = useStore((s) => s.streak);
  // fixes the learner marked as known on this screen (hidden here only)
  const [known, setKnown] = useState<number[]>([]);

  // XP is only "earned" once the server has said so (`session.credited`, written by lib/sync.ts). Until then this
  // screen says what is really true: being sent, waiting on this phone for a connection, or not accepted.
  const credited = session?.credited;
  const eventId = `s-${id}`;
  const [xpState, setXpState] = useState<'sending' | 'later' | 'none'>('sending');
  const online = useOnline(); const oldServer = useOldServer();     // why the XP is not saved yet, in honest words
  const [sendTry, setSendTry] = useState(0);
  const hasEvent = !!session && session.kind !== 'assessment';
  useEffect(() => {
    if (!hasEvent || credited !== undefined) return;
    // no event waiting for this talk: it is from an older version of the app, or the server did not take it
    if (!owedEvents().some((e) => e.id === eventId)) { setXpState('none'); return; }
    let on = true;
    setXpState('sending');
    const hear = (s: { state: string }) => { if (on && s.state !== 'done') setXpState(s.state === 'later' ? 'later' : 'none'); };
    const off = onOwedSettled((eid, s) => { if (eid === eventId) hear(s); });
    void settle(eventId).then(hear);
    return () => { on = false; off(); };
  }, [hasEvent, credited, eventId, sendTry]);

  const hasSession = !!session;
  const analysed = !!session?.scores;
  const tooShort = !!session && !analysed && (short || session.seconds < MIN_SECONDS || learnerWords(session.transcript) < MIN_WORDS);

  useEffect(() => {
    if (!hasSession || analysed || tooShort || inflight.has(id)) return;
    const s = useStore.getState().sessions.find((x) => x.id === id);
    if (!s) return;
    inflight.add(id); setFailed(false);
    api.analyze(s.transcript, s.seconds)
      .then((a) => {
        // `degraded` = the analysis did not happen. Nothing is stored then: scores on a session are always real ones.
        if (a.tooShort) { setShort(true); return; }
        if (a.degraded || !isScore(a.fluency) || !isScore(a.grammar)) { setFailed(true); return; }
        // FEAT-022: pronunciation only when the speech service measured it (never a model's guess)
        const measured = a.measured === true && isScore(a.pronunciation);
        const words = Array.isArray(a.words) ? a.words.filter((w) => w && w.word) : [];
        updateSession(id, { scores: { fluency: clamp(a.fluency), grammar: clamp(a.grammar), ...(measured ? { pronunciation: clamp(a.pronunciation as number) } : {}) }, measured, fixes: Array.isArray(a.fixes) ? a.fixes : [], words, heat: measured && Array.isArray(a.heat) ? a.heat : [], summary: a.summary || '', wpm: Math.round(Number(a.wpm) || 0) });
        addVocab(words);
      })
      .catch(() => setFailed(true))
      .finally(() => inflight.delete(id));
  }, [id, hasSession, analysed, tooShort, attempt, updateSession, addVocab]);

  useEffect(() => () => stopSpeaking(), []);

  if (!session) {
    return (
      <Screen back title="Recap">
        <EmptyState icon={<SearchX size={26} />} title="This session is no longer saved." action="Back home" onAction={() => navigate('/home', { replace: true })} />
      </Screen>
    );
  }

  const companion = companionById(session.companionId);
  const length = lengthOf(session.seconds);
  const words = session.words ?? [];
  const fixes = (session.fixes ?? []).slice(0, 3);
  // Every gentle correction the tutor noted during the call (the end-of-talk summary for "Summary at the end" mode).
  const notes = session.transcript.flatMap((t) => (t.role === 'user' && t.correction && t.correction.right ? [{ said: t.content || t.correction.wrong, c: t.correction }] : []));
  const say = (t: string) => void speak(t, { lang: learnLang, voice: companion.voice });
  const goHome = () => navigate('/home', { replace: true });
  const done = analysed || failed || tooShort;
  const saved = credited !== undefined;
  const xpNote = saved ? ' Your XP is saved.' : xpState === 'later' ? (session && session.xp > 0 ? ' The talk is kept on this phone; its XP is added once it reaches Bolo.' : ' The talk is kept on this phone.') : '';

  const shownFixes = fixes.filter((_, i) => !known.includes(i));
  const shortSummary = session.summary && session.summary.length <= 72 ? session.summary : '';

  return (
    <Screen
      footer={done ? (
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, duration: 0.35 }}>
          {words.length > 0 ? (
            <div className="flex gap-3">
              <Button variant="ghost" className="!w-auto shrink-0 !px-7" onClick={goHome}>Home</Button>
              <Button className="flex-1 !px-4 whitespace-nowrap" icon={<Layers size={18} />} onClick={() => navigate('/vocab')}>Practise {words.length} {words.length === 1 ? 'word' : 'words'}</Button>
            </div>
          ) : (
            <Button onClick={goHome}>Back home</Button>
          )}
        </motion.div>
      ) : undefined}
    >
      <Aurora />
      <AnimatePresence mode="wait">
        {!done ? (
          <motion.div key="thinking" exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.25 }} className="h-full flex flex-col items-center justify-center text-center gap-6 pb-10" aria-busy="true">
            <Orb size={96} image={companion.image} state="thinking">{companion.name[0]}</Orb>
            <div className="-mt-6">
              <h1 className="font-display font-extrabold text-[26px] leading-tight tracking-tight">{companion.name} is reviewing your call</h1>
              <p className="mt-2.5 text-[16px] text-muted">Analysing {length} of speech…</p>
            </div>
            <div className="w-full h-3 rounded-full bg-ink/10 overflow-hidden" role="progressbar" aria-label="Analysing">
              <motion.div className="h-full w-2/5 rounded-full bg-amber" animate={{ x: ['-100%', '260%'] }} transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} />
            </div>
            <div className="glass w-full rounded-[20px] p-4 text-left">
              <div className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-amber">Quick tip</div>
              <p className="mt-1.5 text-[15px] font-semibold leading-snug">Look at your recap right after the call — fixes stick better while the chat is fresh.</p>
            </div>
          </motion.div>
        ) : (
          <motion.div key="reveal" variants={stagger} initial="hidden" animate="show" className="pt-1 pb-6 flex flex-col gap-3.5">
            {/* top row */}
            <motion.div variants={item} className="flex items-center justify-between">
              <IconButton label="Close recap" onClick={goHome} className="!rounded-[14px] !bg-surface shadow-[var(--card-shadow)]"><X size={20} /></IconButton>
              {streak > 0 && (
                <span className="h-9 px-3 rounded-full inline-flex items-center gap-1.5 bg-amber/15 text-amber font-display font-extrabold text-[13px]">
                  <Flame size={15} fill="currentColor" />{streak}-day streak!
                </span>
              )}
            </motion.div>

            {/* header */}
            <motion.div variants={item} className="flex items-center gap-3.5">
              <div className="relative shrink-0">
                <span className="block relative w-[72px] h-[72px] rounded-full overflow-hidden bg-cyan ring-[3px] ring-amber">
                  <Img src={companion.image} className="absolute inset-0 w-full h-full object-cover" />
                </span>
                {credited !== undefined && credited > 0 && (
                  <span className="absolute -right-2 -bottom-1 px-2 py-0.5 rounded-full btn-mango !shadow-none text-[12px] font-extrabold tabular-nums">+{credited} XP</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-dim">Call recap · {length}</div>
                <h1 className="mt-0.5 font-display font-extrabold text-[23px] leading-[1.2] tracking-tight" style={shortSummary ? NATIVE_FONT : undefined}>
                  {shortSummary ? `“${shortSummary}”` : 'Session complete — well done!'}
                </h1>
              </div>
            </motion.div>

            {/* scores */}
            {session.scores ? (
              <motion.div variants={item}>
                <Card className="!px-2 !py-4 flex">
                  <div className="flex-1 flex justify-center"><Ring value={session.scores.fluency} size={70} stroke={8} color="rgb(var(--violet))" label="Fluency" /></div>
                  <div className="flex-1 flex justify-center"><Ring value={session.scores.grammar} size={70} stroke={8} color="rgb(var(--amber))" label="Grammar" /></div>
                  {session.measured && typeof session.scores.pronunciation === 'number' && <div className="flex-1 flex justify-center" title="How clearly the speech service heard you"><Ring value={session.scores.pronunciation} size={70} stroke={8} color="rgb(var(--mint))" label="Clarity" /></div>}
                  {session.wpm ? (
                    <div className="flex-1 flex flex-col items-center gap-1.5">
                      <div className="h-[70px] grid place-items-center font-display font-extrabold text-[26px] tabular-nums"><CountUp to={session.wpm} /></div>
                      <div className="text-[12px] text-muted">words/min</div>
                    </div>
                  ) : null}
                </Card>
              </motion.div>
            ) : tooShort ? (
              <motion.div variants={item}>
                <Card className="text-center space-y-1.5">
                  <div className="font-display font-bold text-[16px]">Too little speech to score</div>
                  <p className="text-[14px] text-muted">This talk was too short for a fair score. Speak for a little longer next time.{xpNote}</p>
                </Card>
              </motion.div>
            ) : (
              <motion.div variants={item} role="alert">
                <Card className="text-center space-y-3">
                  <div className="font-display font-bold text-[16px]">Analysis is not available right now</div>
                  <p className="text-[14px] text-muted">We could not analyse this talk, so there are no scores to show.{xpNote}</p>
                  <Chip icon={<RotateCcw size={16} />} onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Try again</Chip>
                </Card>
              </motion.div>
            )}

            {/* XP status: only what the server has really confirmed */}
            <motion.div variants={item}>
              <Card className="!p-3.5 flex items-start gap-3">
                {saved ? (
                  <>
                    <span className="w-10 h-10 rounded-[14px] grid place-items-center bg-mint/15 text-mint shrink-0"><Check size={18} strokeWidth={3} aria-hidden /></span>
                    <div className="flex-1 min-w-0">
                      <div className="font-display font-extrabold text-[15px]">You earned <span className="text-cyan tabular-nums">+<CountUp to={credited} duration={1.2} /> XP</span></div>
                      <p className="mt-0.5 text-[13px] text-muted leading-snug">{credited > 0 ? (session.xpCapped ? 'Saved to your account. Today’s limit of 600 XP is reached, so only part of this talk’s XP was added.' : 'Saved to your account.')
                        : session.xpCapped ? 'Talk saved. It added no new XP: today’s limit of 600 XP is reached. XP starts again tomorrow.'
                          : session.seconds < 30 ? 'Talk saved. Talks under 30 seconds earn no XP.'
                            : 'Talk saved. It added no new XP: it was already counted, or today’s XP limit is reached.'}</p>
                    </div>
                  </>
                ) : xpState === 'sending' ? (
                  <div role="status" className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-[14px] grid place-items-center bg-cyan/10 text-cyan shrink-0"><Loader2 size={18} className="animate-spin" aria-hidden /></span>
                    <div>
                      <div className="font-display font-extrabold text-[15px]">Saving your XP</div>
                      <div className="text-[13px] text-muted">Sending this talk to your account…</div>
                    </div>
                  </div>
                ) : xpState === 'later' ? (
                  <div role="status" className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-[14px] grid place-items-center bg-amber/15 text-amber shrink-0"><CloudOff size={18} aria-hidden /></span>
                    <div className="flex-1 min-w-0">
                      <div className="font-display font-extrabold text-[15px]">XP not saved yet</div>
                      <p className="mt-0.5 text-[13px] text-ink/90 leading-snug">{!online ? 'Your phone is offline, so this talk is not on your account yet.' : oldServer ? 'This server cannot save talks to your account yet (your internet is fine).' : 'This talk has not reached Bolo yet, so it is not on your account.'} The talk is kept on this phone and sent again automatically. {session.xp > 0 ? `The server adds the XP then (about ${session.xp}).` : 'Talks under 30 seconds earn no XP.'}</p>
                      <Chip className="mt-2" icon={<CloudUpload size={16} />} onClick={() => setSendTry((n) => n + 1)}>Send now</Chip>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-[14px] grid place-items-center bg-ink/5 text-muted shrink-0"><CloudOff size={18} aria-hidden /></span>
                    <div>
                      <div className="font-display font-extrabold text-[15px]">Talk saved on this phone</div>
                      <p className="mt-0.5 text-[13px] text-muted">No XP was confirmed by the server for this talk.</p>
                    </div>
                  </div>
                )}
              </Card>
              <p className="mt-2 px-1 text-[13px] text-muted">{length} with {companion.name}{session.wpm ? ` · ${session.wpm} words/min` : ''}</p>
            </motion.div>

            {session.summary && !shortSummary && (
              <motion.p variants={item} className="text-[15px] leading-relaxed text-ink/90 px-1" style={NATIVE_FONT}>{session.summary}</motion.p>
            )}

            {fixes.length > 0 && (
              <motion.div variants={item} className="mt-1">
                <div className="flex items-baseline justify-between mb-2.5">
                  <span className="font-display font-extrabold text-[16px]">Fix these next time</span>
                  <span className="text-[12px] text-dim">{shownFixes.length} left</span>
                </div>
                <div className="space-y-2.5">
                  <AnimatePresence initial={false}>
                    {fixes.map((f, i) => known.includes(i) ? null : (
                      <motion.div key={i} layout exit={{ opacity: 0, height: 0 }} className="glass rounded-[20px] pl-2.5 pr-2.5 py-2.5 flex items-center gap-2.5 overflow-hidden">
                        <IconButton label={`Listen: ${f.right}`} onClick={() => say(f.right)} className="!bg-cyan/10 !text-cyan !border-transparent"><Play size={15} fill="currentColor" /></IconButton>
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-bold leading-snug">
                            <span className="text-rose line-through decoration-rose/70">{f.wrong}</span>
                            <span className="text-dim mx-1">→</span>
                            <span className="text-mint">{f.right}</span>
                          </div>
                          {f.note && <p className="text-[12px] text-muted mt-0.5 leading-snug" style={NATIVE_FONT}>{f.note}</p>}
                        </div>
                        <button onClick={() => { haptic(); setKnown((k) => [...k, i]); }} className="shrink-0 min-h-[40px] px-3 rounded-[12px] bg-mint/15 text-mint font-display font-extrabold text-[12px]">I know it</button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  {shownFixes.length === 0 && (
                    <div className="rounded-[16px] p-3.5 bg-mint/10 text-mint text-[14px] font-bold text-center">All clear — nice work!</div>
                  )}
                </div>
              </motion.div>
            )}

            {(notes.length > 0 || session.kind === 'chat' || session.kind === 'scenario') && (
              <motion.div variants={item} className="mt-1">
                <div className="font-display font-extrabold text-[16px]">Your notes from this talk</div>
                {notes.length > 0 ? (
                  <>
                    <p className="mt-0.5 mb-2.5 text-[13px] text-muted">{notes.length === 1 ? 'One small polish' : `${notes.length} small polishes`} — you were understood every time.</p>
                    <div className="space-y-2.5">
                      {notes.map((n, i) => (
                        <div key={i} className="glass rounded-[20px] p-3.5 flex items-start gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="text-[12px] font-medium text-muted">You said</div>
                            <p className="text-[14px] text-ink/80 leading-snug">{n.said}</p>
                            <div className="mt-2 text-[12px] font-semibold text-cyan">A natural way</div>
                            <p className="text-[16px] text-mint font-bold leading-snug">{n.c.right}</p>
                            {n.c.note && <p className="text-[13px] text-muted mt-1.5 leading-snug" style={NATIVE_FONT}>{n.c.note}</p>}
                            {n.c.better && <p className="text-[13px] mt-1.5 leading-snug"><span className="font-semibold text-cyan">Even more natural: </span><span className="text-ink/90">{n.c.better}</span></p>}
                            {n.c.say && <p className="text-[13px] mt-1.5 leading-snug"><span className="font-semibold text-cyan">Say it like: </span><span className="text-ink/90">{n.c.say}</span></p>}
                          </div>
                          <IconButton label={`Listen: ${n.c.better || n.c.right}`} onClick={() => say(n.c.better || n.c.right)} className="!bg-cyan/10 !text-cyan !border-transparent"><Volume2 size={18} /></IconButton>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-[13px] text-muted">{analysed ? 'Nothing to polish this time. That was a smooth talk.' : `${companion.name} made no notes during this talk.`}</p>
                )}
              </motion.div>
            )}

            {words.length > 0 && (
              <motion.div variants={item} className="mt-1">
                <div className="rounded-[18px] px-4 py-3 flex items-start gap-2.5 bg-violet/10 text-cyan text-[13px] font-bold">
                  <Plus size={18} strokeWidth={2.6} className="shrink-0 mt-[1px]" />
                  <span>{words.length} new {words.length === 1 ? 'word' : 'words'} saved: {words.slice(0, 3).map((w) => w.word).join(', ')}{words.length > 3 ? '…' : ''}</span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {words.map((w) => (
                    <Chip key={w.word} className="!bg-surface !border-transparent shadow-[var(--card-shadow)]" icon={<Volume2 size={14} className="text-cyan" />} onClick={() => say(w.word)}>
                      <span className="font-semibold">{w.word}</span>{w.meaning && <span className="text-muted font-normal" style={NATIVE_FONT}>{w.meaning}</span>}
                    </Chip>
                  ))}
                </div>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Screen>
  );
}
