import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Captions, CaptionsOff, Check, Lightbulb, Mic, MicOff, NotebookPen, Pause, PhoneOff, Play, RotateCcw, SlidersHorizontal, Target, Turtle, WifiOff, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Orb } from '@/components/Orb';
import { Button, Chip, IconButton, Pill, Screen, Title, Wave, spring } from '@/components/ui';
import type { Teach } from '@/lib/api';
import { SCENARIOS, companionById, scenarioById } from '@/lib/data';
import { useStore, type Correction, type Session, type Turn } from '@/lib/store';
import { micLevel, releaseMic, useConversation } from '@/lib/voice';
import { ExplainSheet } from './parts/CoreExplainSheet';
import { CorrectionCard, CorrectionModeSheet, TeachCard, cleanTeach } from './parts/TutorParts';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
/** A talk counts once the tutor has answered the learner at least once (a line that never got an answer is not a talk). */
const wasTalk = (turns: Turn[]) => turns.some((t, i) => t.role === 'assistant' && turns.slice(0, i).some((u) => u.role === 'user'));
const FALLBACK_HINTS = ['Could you say that again?', 'Can you speak a little slower?', 'What does that mean?'];

export default function Live() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const storeCompanionId = useStore((s) => s.companionId);
  const learnLang = useStore((s) => s.learnLang);
  const subtitles = useStore((s) => s.settings.subtitles);
  const emotionAdaptive = useStore((s) => s.settings.emotionAdaptive);
  const correctionMode = useStore((s) => s.settings.correctionMode);
  const setSettings = useStore((s) => s.setSettings);
  const addSession = useStore((s) => s.addSession);

  const mode: 'chat' | 'scenario' = params.get('mode') === 'scenario' ? 'scenario' : 'chat';
  const scenarioId = params.get('scenario') || '';
  const scenario = mode === 'scenario' ? (SCENARIOS.some((s) => s.id === scenarioId) ? scenarioById(scenarioId) : SCENARIOS[0]) : null;
  const topic = (params.get('topic') || '').trim();
  const difficulty = params.get('difficulty') || 'normal';
  const mood = params.get('mood') || 'friendly';
  const companion = companionById(params.get('companion') || scenario?.companionId || storeCompanionId);
  const topicLabel = scenario ? scenario.title : topic || 'Free talk';

  // Built once per call so the tutor brief does not shift mid-conversation.
  const context = useMemo(() => {
    if (scenario) {
      return `Roleplay. Setting: ${scenario.place}. You play: ${scenario.ai}. The learner plays: ${scenario.you}. Their missions: ${scenario.missions.join('; ')}. Difficulty: ${difficulty}. Your mood: ${mood}. Stay in the roleplay; open the scene yourself.`;
    }
    const mem = useStore.getState().memory[0];
    return [topic ? `Topic: ${topic}.` : '', mem ? `You remember this about the learner: ${mem}. You may bring it up naturally.` : ''].filter(Boolean).join(' ');
  }, [scenario, topic, difficulty, mood]);

  // A reply can carry a short lesson when the learner asked a language question.
  const [teach, setTeach] = useState<Teach | null>(null);
  const [modeOpen, setModeOpen] = useState(false);

  const c = useConversation({ companion, mode, context, onReply: (r) => { const t = cleanTeach(r.teach); if (t) setTeach(t); } });

  const [started, setStarted] = useState(false);
  const [hintOn, setHintOn] = useState(false);
  const [explain, setExplain] = useState<{ correction: Correction | null } | null>(null);
  const pausedByExplain = useRef(false);
  // `hold` = the learner asked for a pause (button or Explain). The hook can only pause between phases,
  // so if a reply was already on its way we pause again the moment it starts speaking.
  const [hold, setHold] = useState(false);
  const ended = useRef(false);

  const lastTutor = useMemo(() => [...c.turns].reverse().find((t) => t.role === 'assistant')?.content, [c.turns]);
  const userTurns = useMemo(() => c.turns.filter((t) => t.role === 'user'), [c.turns]);
  const lastUser = userTurns[userTurns.length - 1]?.content;
  // `trouble` = the tutor or the speech service cannot be reached: the screen says so and offers a retry, it never acts as if it were listening
  const trouble = c.trouble;
  const connecting = started && c.turns.length === 0 && !trouble;
  const live = started && c.turns.length > 0;

  const hesitant = emotionAdaptive && live && !trouble && (c.misses > 0 || (userTurns.length >= 2 && userTurns.slice(-2).every((t) => t.content.trim().split(/\s+/).length <= 3)));
  const showHints = live && (hintOn || c.misses >= 2 || !c.micOk);
  const hints = c.suggestions.length ? c.suggestions : learnLang === 'en' ? FALLBACK_HINTS : [];

  /** Keep a finished talk: the recap, "Recent talks" and the XP event (lib/sync.ts) all start from this. */
  const keep = (turns: Turn[], seconds: number): string => {
    const id = String(Date.now());
    const session: Session = { id, date: Date.now(), seconds, companionId: companion.id, topic: topicLabel, kind: mode, transcript: turns, xp: seconds >= 30 ? Math.round((seconds / 60) * 5) + 10 : 0 };   // this phone's estimate only (the server gives nothing under 30 s)
    addSession(session);
    return id;
  };
  const keepRef = useRef(keep); keepRef.current = keep;
  const secondsRef = useRef(0); secondsRef.current = c.seconds;

  // Stop everything when the screen goes away. Leaving with the phone's Back button (or any other way than
  // "End call") must not throw the talk away: it is kept exactly as "End call" keeps it.
  const stopRef = useRef(c.stop); stopRef.current = c.stop;
  useEffect(() => () => {
    const turns = stopRef.current(); releaseMic();
    if (!ended.current && wasTalk(turns)) { ended.current = true; keepRef.current(turns, secondsRef.current); }
  }, []);

  // Corrections fade on their own after ~9 s (unless the learner is reading the explanation).
  const clearRef = useRef(c.clearCorrection); clearRef.current = c.clearCorrection;
  const explaining = !!explain;
  // When a correction may appear depends on the learner's preference:
  // immediate / important = with the reply · after = once the tutor has finished speaking that reply ·
  // summary = never during the call (it stays on the turn and is listed in the recap).
  const [revealed, setRevealed] = useState<Correction | null>(null);
  useEffect(() => {
    if (!c.correction) { setRevealed(null); return; }
    if (correctionMode === 'summary') { clearRef.current(); return; }
    const tutorBusy = c.phase === 'thinking' || c.phase === 'speaking';
    // In tap mode (mic off) the phase never leaves "speaking", so do not wait there.
    if (correctionMode === 'after' && c.micOk && tutorBusy) return;
    setRevealed(c.correction);
  }, [c.correction, c.phase, c.micOk, correctionMode]);
  const shownCorrection = correctionMode !== 'summary' && c.correction && revealed === c.correction ? c.correction : null;
  const notesSaved = useMemo(() => c.turns.filter((t) => t.role === 'user' && t.correction).length, [c.turns]);

  useEffect(() => {
    if (!shownCorrection || explaining) return;
    const id = window.setTimeout(() => clearRef.current(), 9000);
    return () => clearTimeout(id);
  }, [shownCorrection, explaining]);

  // Hint chips are one-shot: hide them again after the next learner turn.
  useEffect(() => { setHintOn(false); }, [userTurns.length]);

  const pauseRef = useRef(c.pause); pauseRef.current = c.pause;
  useEffect(() => { if (hold && c.phase === 'speaking') pauseRef.current(); }, [hold, c.phase]);
  const pauseCall = () => { setHold(true); c.pause(); };
  const resumeCall = () => { setHold(false); c.resume(); };

  const begin = () => { if (started) return; setStarted(true); void c.start(); };

  const leave = () => { if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1); else navigate('/home', { replace: true }); };

  const end = () => {
    if (ended.current) return; ended.current = true;
    const seconds = c.seconds;
    const turns = c.stop();
    releaseMic();
    if (wasTalk(turns)) navigate(`/recap/${keep(turns, seconds)}`, { replace: true });
    else leave();
  };

  const openExplain = (correction: Correction | null) => {
    if (!hold) { pausedByExplain.current = true; pauseCall(); }
    setExplain({ correction });
  };
  const closeExplain = () => {
    setExplain(null);
    if (pausedByExplain.current) { pausedByExplain.current = false; resumeCall(); }
  };

  const orbTap = () => { if (!started) begin(); else if (trouble) void c.retry(); else if (hold || c.phase === 'paused') resumeCall(); else c.interrupt(); };
  const orbLabel = !started ? 'Start talking' : trouble ? 'Try again' : hold ? 'Resume' : c.phase === 'listening' ? 'Tap when you are done' : 'Tap to interrupt';

  const status = !started ? 'Tap to start talking'
    : trouble === 'offline' ? `Your phone is offline. ${companion.name} cannot hear you.`
    : trouble === 'unreachable' ? `Cannot reach ${companion.name}. Check your internet.`
    : trouble ? `${companion.name} is not available right now.`
    : connecting ? `Connecting to ${companion.name}…`
    : hold ? 'Paused — tap the photo to resume'
    : c.phase === 'listening' ? 'Listening…'
    : c.phase === 'thinking' ? 'Thinking…'
    : c.phase === 'speaking' ? `${companion.name} is speaking — tap to interrupt`
    : c.phase === 'paused' ? 'Paused — tap the photo to resume'
    : c.micOk ? 'One moment…' : 'Tap a reply below';

  const banner = trouble ? { key: 'net', tone: 'amber', icon: <WifiOff size={16} />, text: trouble === 'offline' ? 'No internet connection' : trouble === 'unreachable' ? 'No answer from Bolo' : 'Tutor not available' }
    : !live ? null : !c.micOk ? { key: 'mic', tone: 'amber', icon: <MicOff size={16} />, text: 'Mic is off — tap mode' }
    : c.misses === 1 ? { key: 'miss', tone: 'ink', icon: <Mic size={16} />, text: "Didn't catch that — try again" }
    : correctionMode === 'summary' && notesSaved > 0 ? { key: 'notes', tone: 'ink', icon: <NotebookPen size={15} />, text: `${notesSaved} ${notesSaved === 1 ? 'note' : 'notes'} saved for the end` } : null;

  const missionsDone = scenario ? scenario.missions.map((_, i) => userTurns.length >= i + 1) : [];
  const missionNow = scenario ? Math.min(scenario.missions.length - 1, missionsDone.filter(Boolean).length) : 0;
  const allDone = missionsDone.length > 0 && missionsDone.every(Boolean);

  return (
    <Screen scroll={false} pad={false}>
      <div className="h-full flex flex-col">
        {/* top bar */}
        <div className="shrink-0 px-5 flex items-center gap-3 min-h-[48px]">
          <AnimatePresence mode="popLayout" initial={false}>
            {started ? (
              <motion.div key="live" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={spring} role="timer" aria-label={`Live ${mmss(c.seconds)}`}>
                {trouble ? <Pill tone="amber" icon={<span className="w-2 h-2 rounded-full bg-amber" />}>Not connected <span className="tabular-nums">{mmss(c.seconds)}</span></Pill> : (
                  <Pill tone="mint" icon={<span className={`w-2 h-2 rounded-full bg-mint ${hold ? 'opacity-40' : ''}`} />}>
                    {connecting ? 'Connecting' : <>Live <span className="tabular-nums">{mmss(c.seconds)}</span></>}
                  </Pill>
                )}
              </motion.div>
            ) : (
              <motion.div key="ready" exit={{ opacity: 0 }}><Pill>Ready</Pill></motion.div>
            )}
          </AnimatePresence>
          <div className="flex-1 min-w-0 text-right">
            <div className="font-display font-bold text-[16px] leading-tight truncate">{companion.name}</div>
            <div className="text-[12px] text-muted truncate">{topicLabel}</div>
          </div>
          {started && <IconButton label="Correction preference" onClick={() => setModeOpen(true)}><SlidersHorizontal size={19} /></IconButton>}
          {!started && <IconButton label="Close" onClick={leave}><X size={20} /></IconButton>}
        </div>

        {/* scenario missions */}
        {scenario && (
          <div className="shrink-0 px-5 mt-3">
            <div className="flex items-center gap-3" aria-label={`Missions: ${missionsDone.filter(Boolean).length} of ${scenario.missions.length} done`}>
              <div className="flex gap-1.5 shrink-0">
                {scenario.missions.map((m, i) => (
                  <motion.span key={m} title={m} animate={{ scale: missionsDone[i] ? [1, 1.2, 1] : 1 }} transition={{ duration: 0.35 }}
                    className={`w-7 h-7 rounded-full grid place-items-center ${missionsDone[i] ? 'bg-mint/15 border border-mint/50 text-mint' : i === missionNow ? 'border border-cyan/60 text-cyan' : 'hairline text-dim'}`}>
                    {missionsDone[i] ? <Check size={14} strokeWidth={3} /> : <span className="text-[12px] font-bold tabular-nums">{i + 1}</span>}
                  </motion.span>
                ))}
              </div>
              <div className="flex-1 min-w-0">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={allDone ? 'done' : missionNow} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className={`text-[13px] font-medium truncate flex items-center gap-1.5 ${allDone ? 'text-mint' : 'text-ink/90'}`}>
                    {!allDone && <Target size={14} className="text-cyan shrink-0" />}
                    <span className="truncate">{allDone ? 'All missions done — wrap up when ready' : scenario.missions[missionNow]}</span>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        )}

        {/* edge-state banner */}
        <div className="shrink-0 px-5 h-10 mt-1 flex items-center justify-center" aria-live="polite">
          <AnimatePresence mode="wait">
            {banner && (
              <motion.div key={banner.key} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
                <Pill tone={banner.tone === 'amber' ? 'amber' : 'neutral'} icon={banner.icon}>{banner.text}</Pill>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* stage */}
        <div className={`flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col items-center px-5 ${started ? '' : 'justify-center pb-6'}`}>
          <div className={`${started ? '-my-6' : '-mt-6 -mb-2'} shrink-0`}>
            <Orb size={started ? 132 : 168} image={companion.image} state={connecting ? 'thinking' : hold || trouble ? 'paused' : c.phase} onClick={orbTap} label={orbLabel}>
              {companion.name[0]}
            </Orb>
          </div>

          {!started ? (
            <div className="shrink-0 text-center">
              <Title lead={`Talk with ${companion.name}`}>Ready when <em>you are</em></Title>
              <p className="mt-3 mx-auto text-[14px] text-muted max-w-[270px]">{scenario ? `${scenario.place} · you are the ${scenario.you.toLowerCase()}` : `A real voice call with ${companion.name}. Just speak.`}</p>
            </div>
          ) : (
            <div className="shrink-0 min-h-[40px] flex flex-col items-center text-center" aria-live="polite">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                  className={`text-[14px] font-medium ${trouble ? 'text-amber' : c.phase === 'listening' && live ? 'text-mint' : 'text-muted'}`}>
                  {status}
                </motion.div>
              </AnimatePresence>
              {trouble && <Chip className="mt-2" icon={<RotateCcw size={15} />} onClick={() => void c.retry()}>Try again</Chip>}
              <AnimatePresence>
                {hesitant && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-1 text-[12px] text-dim">Sensed hesitation — slowing down</motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* live subtitles */}
          {live && (
            <div className="w-full mt-3 flex flex-col gap-3 pb-3">
              {subtitles && (
                <>
                  <AnimatePresence mode="popLayout" initial={false}>
                    {lastTutor && (
                      <motion.div key={`t-${c.turns.length}-${lastTutor.slice(0, 12)}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring}
                        className="w-full glass rounded-[24px] px-4 py-3.5">
                        <div className="text-[12px] font-medium text-muted mb-1">{companion.name}</div>
                        <p className="font-display font-bold text-[17px] leading-snug line-clamp-5">{lastTutor}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <AnimatePresence mode="popLayout" initial={false}>
                    {lastUser && (
                      <motion.p key={`u-${userTurns.length}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}
                        className="self-end max-w-[88%] px-1 text-[14px] text-muted leading-snug line-clamp-3 text-right">
                        {lastUser}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </>
              )}
              <div className="h-11 grid place-items-center">
                <AnimatePresence>
                  {c.phase === 'listening' && !hold && !trouble && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><Wave level={micLevel} color="rgb(var(--mint))" /></motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>

        {/* pre-call: one primary action */}
        {!started && (
          <div className="shrink-0 px-5 pt-3 pb-[max(18px,env(safe-area-inset-bottom))]">
            <Button icon={<Mic size={18} />} onClick={begin}>Start talking</Button>
          </div>
        )}

        {/* bottom: correction card, hints, controls */}
        {started && (
          <div className="relative shrink-0">
            {/* help cards float above the controls; they never stop the voice loop */}
            <div className="absolute bottom-full left-5 right-5 mb-2 z-20 flex flex-col gap-2 pointer-events-none">
              <AnimatePresence>
                {teach && !explain && (
                  <motion.div key={`teach-${teach.title}`} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={spring} className="pointer-events-auto">
                    <TeachCard teach={teach} onDismiss={() => setTeach(null)} onPractice={(line) => { setTeach(null); void c.say(line); }} />
                  </motion.div>
                )}
              </AnimatePresence>
              <AnimatePresence>
                {shownCorrection && !explain && (
                  <motion.div key={shownCorrection.wrong + shownCorrection.right} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={spring} className="pointer-events-auto">
                    <CorrectionCard correction={shownCorrection} onDismiss={c.clearCorrection} onExplain={() => openExplain(shownCorrection)} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <AnimatePresence initial={false}>
              {showHints && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
                  <div className="px-5 pb-3">
                    <div className="text-[12px] font-medium text-muted mb-2">{c.micOk ? 'Try saying' : 'Tap to reply'}</div>
                    {hints.length ? (
                      <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar">
                        {hints.map((h) => <Chip key={h} className="shrink-0 whitespace-nowrap" onClick={() => { setHintOn(false); void c.say(h); }}>{h}</Chip>)}
                      </div>
                    ) : (
                      <p className="text-[13px] text-muted min-h-[44px] flex items-center">{c.phase === 'thinking' ? 'Getting ideas…' : 'Hints appear after the next line.'}</p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.1 }} className="border-t border-ink/10 px-5 pt-4 pb-[max(18px,env(safe-area-inset-bottom))]">
              <div className="flex justify-between">
                <Control label="Slow" onClick={() => void c.replay()}><Turtle size={20} /></Control>
                <Control label="Explain" onClick={() => openExplain(null)}><BookOpen size={20} /></Control>
                <Control label="Hint" active={hintOn} onClick={() => setHintOn((v) => !v)}><Lightbulb size={20} /></Control>
                <Control label="Subtitles" active={subtitles} onClick={() => setSettings({ subtitles: !subtitles })}>{subtitles ? <Captions size={20} /> : <CaptionsOff size={20} />}</Control>
                <Control label={hold ? 'Resume' : 'Pause'} active={hold} onClick={() => (hold ? resumeCall() : pauseCall())}>{hold ? <Play size={20} /> : <Pause size={20} />}</Control>
              </div>
              <Button variant="danger" className="mt-4 !min-h-[52px]" icon={<PhoneOff size={18} />} onClick={end}>End call</Button>
            </motion.div>
          </div>
        )}
      </div>

      <ExplainSheet open={!!explain} onClose={closeExplain} correction={explain?.correction ?? null} lastTutor={lastTutor} lastUser={lastUser} />
      <CorrectionModeSheet open={modeOpen} onClose={() => setModeOpen(false)} note="Your choice applies from your next line." />
    </Screen>
  );
}

function Control({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 w-[60px]">
      <IconButton label={label} onClick={onClick} active={active} size={48}>{children}</IconButton>
      <span className={`text-[12px] ${active ? 'text-cyan font-medium' : 'text-muted'}`}>{label}</span>
    </div>
  );
}
