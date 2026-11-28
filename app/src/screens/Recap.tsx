import { AnimatePresence, motion } from 'framer-motion';
import { Check, CloudOff, CloudUpload, Layers, Loader2, RotateCcw, SearchX, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Orb } from '@/components/Orb';
import { useOldServer, useOnline } from '@/components/Safety';
import { Aurora, Button, Card, Chip, CountUp, EmptyState, IconButton, Ring, Screen, Swoosh, Title, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { companionById } from '@/lib/data';
import { onOwedSettled, owedEvents, settle } from '@/lib/owed';
import { useStore, type Turn } from '@/lib/store';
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
        if (a.degraded || !isScore(a.fluency) || !isScore(a.grammar) || !isScore(a.pronunciation)) { setFailed(true); return; }
        const words = Array.isArray(a.words) ? a.words.filter((w) => w && w.word) : [];
        updateSession(id, { scores: { fluency: clamp(a.fluency), grammar: clamp(a.grammar), pronunciation: clamp(a.pronunciation) }, fixes: Array.isArray(a.fixes) ? a.fixes : [], words, heat: Array.isArray(a.heat) ? a.heat : [], summary: a.summary || '', wpm: Math.round(Number(a.wpm) || 0) });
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
          <motion.div key="thinking" exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.25 }} className="h-full flex flex-col items-center justify-center text-center pb-10" aria-busy="true">
            <Orb size={120} image={companion.image} state="thinking">{companion.name[0]}</Orb>
            <p className="font-display font-bold text-[20px] -mt-2">Analysing {length} of speech…</p>
            <p className="mt-2 text-[14px] text-muted">Fluency, grammar and pronunciation</p>
          </motion.div>
        ) : (
          <motion.div key="reveal" variants={stagger} initial="hidden" animate="show" className="pt-3 pb-6 flex flex-col gap-3">
            <motion.div variants={item} className="mb-2">
              <Title lead="Session complete">Well <em>done</em></Title>
            </motion.div>

            <motion.div variants={item}>
              <Card glow className="relative overflow-hidden !p-5">
                <Swoosh />
                <div className="relative">
                  {saved ? (
                    <>
                      <div className="font-display font-bold text-[16px]">You earned</div>
                      <div className="mt-2 font-display font-extrabold text-[56px] leading-none text-cyan tabular-nums">
                        +<CountUp to={credited} duration={1.2} /><span className="ml-2 text-[18px] font-semibold text-muted">XP</span>
                      </div>
                      <p className="mt-3 text-[13px] text-muted flex items-center gap-1.5"><Check size={14} strokeWidth={3} className="text-mint shrink-0" aria-hidden /><span>{credited > 0 ? (session.xpCapped ? 'Saved to your account. Today’s limit of 600 XP is reached, so only part of this talk’s XP was added.' : 'Saved to your account.')
                        : session.xpCapped ? 'Talk saved. It added no new XP: today’s limit of 600 XP is reached. XP starts again tomorrow.'
                          : session.seconds < 30 ? 'Talk saved. Talks under 30 seconds earn no XP.'
                            : 'Talk saved. It added no new XP: it was already counted, or today’s XP limit is reached.'}</span></p>
                    </>
                  ) : xpState === 'sending' ? (
                    <div role="status">
                      <div className="font-display font-bold text-[16px]">Saving your XP</div>
                      <div className="mt-3 flex items-center gap-2 text-[14px] text-muted"><Loader2 size={18} className="animate-spin text-cyan" aria-hidden />Sending this talk to your account…</div>
                    </div>
                  ) : xpState === 'later' ? (
                    <div role="status">
                      <div className="flex items-center gap-2 font-display font-bold text-[16px]"><CloudOff size={18} className="text-amber shrink-0" aria-hidden />XP not saved yet</div>
                      <p className="mt-2 text-[14px] text-ink/90">{!online ? 'Your phone is offline, so this talk is not on your account yet.' : oldServer ? 'This server cannot save talks to your account yet (your internet is fine).' : 'This talk has not reached Bolo yet, so it is not on your account.'} The talk is kept on this phone and sent again automatically. {session.xp > 0 ? `The server adds the XP then (about ${session.xp}).` : 'Talks under 30 seconds earn no XP.'}</p>
                      <Chip className="mt-3" icon={<CloudUpload size={16} />} onClick={() => setSendTry((n) => n + 1)}>Send now</Chip>
                    </div>
                  ) : (
                    <div>
                      <div className="font-display font-bold text-[16px]">Talk saved on this phone</div>
                      <p className="mt-2 text-[14px] text-muted">No XP was confirmed by the server for this talk.</p>
                    </div>
                  )}
                  <p className="mt-3 text-[13px] text-muted">
                    {length} with {companion.name}{session.wpm ? ` · ${session.wpm} words/min` : ''}
                  </p>
                </div>
              </Card>
            </motion.div>

            {session.scores ? (
              <motion.div variants={item}>
                <Card>
                  <div className="font-display font-bold text-[16px]">Your scores</div>
                  <div className="mt-4 mb-1 flex justify-around">
                    <Ring value={session.scores.fluency} size={84} stroke={9} label="Fluency" />
                    <Ring value={session.scores.grammar} size={84} stroke={9} label="Grammar" />
                    <Ring value={session.scores.pronunciation} size={84} stroke={9} label="Pronunciation" />
                  </div>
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

            {session.summary && (
              <motion.p variants={item} className="mt-1 text-[15px] leading-relaxed text-ink/90 px-1" style={NATIVE_FONT}>{session.summary}</motion.p>
            )}

            {fixes.length > 0 && (
              <motion.div variants={item} className="mt-3">
                <div className="font-display font-bold text-[16px] mb-3">What to work on</div>
                <div className="space-y-3">
                  {fixes.map((f, i) => (
                    <Card key={i} className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-2 text-[14px] text-rose">
                          <X size={15} strokeWidth={3} className="shrink-0 mt-[3px]" />
                          <span className="line-through decoration-rose/70">{f.wrong}</span>
                        </div>
                        <div className="flex items-start gap-2 mt-1 text-[16px] text-mint font-bold">
                          <Check size={15} strokeWidth={3} className="shrink-0 mt-[5px]" />
                          <span>{f.right}</span>
                        </div>
                        {f.note && <p className="text-[13px] text-muted mt-1.5 leading-snug" style={NATIVE_FONT}>{f.note}</p>}
                      </div>
                      <IconButton label={`Listen: ${f.right}`} onClick={() => say(f.right)}><Volume2 size={18} /></IconButton>
                    </Card>
                  ))}
                </div>
              </motion.div>
            )}

            {(notes.length > 0 || session.kind === 'chat' || session.kind === 'scenario') && (
              <motion.div variants={item} className="mt-3">
                <div className="font-display font-bold text-[16px]">Your notes from this talk</div>
                {notes.length > 0 ? (
                  <>
                    <p className="mt-1 mb-3 text-[13px] text-muted">{notes.length === 1 ? 'One small polish' : `${notes.length} small polishes`} — you were understood every time.</p>
                    <div className="space-y-3">
                      {notes.map((n, i) => (
                        <Card key={i} className="flex items-start gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="text-[12px] font-medium text-muted">You said</div>
                            <p className="text-[14px] text-ink/80 leading-snug">{n.said}</p>
                            <div className="mt-2 text-[12px] font-semibold text-cyan">A natural way</div>
                            <p className="text-[16px] text-mint font-bold leading-snug">{n.c.right}</p>
                            {n.c.note && <p className="text-[13px] text-muted mt-1.5 leading-snug" style={NATIVE_FONT}>{n.c.note}</p>}
                            {n.c.better && <p className="text-[13px] mt-1.5 leading-snug"><span className="font-semibold text-cyan">Even more natural: </span><span className="text-ink/90">{n.c.better}</span></p>}
                            {n.c.say && <p className="text-[13px] mt-1.5 leading-snug"><span className="font-semibold text-cyan">Say it like: </span><span className="text-ink/90">{n.c.say}</span></p>}
                          </div>
                          <IconButton label={`Listen: ${n.c.better || n.c.right}`} onClick={() => say(n.c.better || n.c.right)}><Volume2 size={18} /></IconButton>
                        </Card>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-[13px] text-muted">{analysed ? 'Nothing to polish this time. That was a smooth talk.' : `${companion.name} made no notes during this talk.`}</p>
                )}
              </motion.div>
            )}

            {words.length > 0 && (
              <motion.div variants={item} className="mt-3">
                <div className="font-display font-bold text-[16px] mb-3">New words</div>
                <div className="flex flex-wrap gap-2">
                  {words.map((w) => (
                    <Chip key={w.word} icon={<Volume2 size={14} className="text-cyan" />} onClick={() => say(w.word)}>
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
