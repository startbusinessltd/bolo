import { AnimatePresence, motion } from 'framer-motion';
import { Captions, CaptionsOff, Check, Crown, Heart, Lightbulb, Mic, MicOff, NotebookPen, Pause, PhoneOff, Play, RotateCcw, SlidersHorizontal, Target, Turtle, WifiOff, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { cameraTalk } from '@/lib/vision/tutor';
import { MiniOrb, Orb } from '@/components/Orb';
import { Button, Chip, IconButton, Img, Pill, Screen, Sheet, Title, Wave, goToLogin, spring } from '@/components/ui';
import type { Teach } from '@/lib/api';
import { findScenario } from '@/lib/course/path';
import { SCENARIOS, coachById, companionById, langByCode } from '@/lib/data';
import { clearDraft, ownerKey, recoverDraft, saveDraft, talkSession, wasTalk, type TalkInfo } from '@/lib/callDraft';
import { logEvent } from '@/lib/events';
import { haptic, useStore, type Correction, type Session, type Turn } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { micLevel, micProblem, releaseMic, useConversation } from '@/lib/voice';
import { ExplainSheet, NATIVE_FONT } from './parts/CoreExplainSheet';
import { CorrectionCard, CorrectionModeSheet, TeachCard, cleanTeach } from './parts/TutorParts';
import { useT, type Key } from '@/lib/i18n';
import { useLangName, useTd } from '@/lib/dataText';
import { useTopicText } from './parts/LoopCard';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const FALLBACK_HINTS = ['Could you say that again?', 'Can you speak a little slower?', 'What does that mean?'];

export default function Live() {
  const tl = useT();
  const td = useTd();
  const ln = useLangName();
  const topicText = useTopicText();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const storeCompanionId = useStore((s) => s.companionId);
  const learnLang = useStore((s) => s.learnLang);
  const explainCode = useStore((s) => s.explainLang);
  const upgrade = useStore((s) => s.plansOn && s.plan === 'free');
  const subtitles = useStore((s) => s.settings.subtitles);
  const emotionAdaptive = useStore((s) => s.settings.emotionAdaptive);
  const correctionMode = useStore((s) => s.settings.correctionMode);
  const setSettings = useStore((s) => s.setSettings);
  const addSession = useStore((s) => s.addSession);

  const mode: 'chat' | 'scenario' = params.get('mode') === 'scenario' ? 'scenario' : 'chat';
  const scenarioId = params.get('scenario') || '';
  const scenario = mode === 'scenario' ? (findScenario(scenarioId) ?? SCENARIOS[0]) : null;
  const camera = cameraTalk(useLocation().state);   // "Practise with Tutor" after a camera scan
  const topic = (params.get('topic') || '').trim() || camera?.word || '';
  const difficulty = params.get('difficulty') || 'normal';
  const mood = params.get('mood') || 'friendly';
  const companion = companionById(params.get('companion') || scenario?.companionId || storeCompanionId);
  const coach = mode === 'chat' ? coachById(params.get('coach')) : null;   // tutor mode for this call (Tutor screen)
  const topicLabel = scenario ? scenario.title : coach ? coach.title : topic || 'Free talk';   // stored with the talk (English); shown translated below
  const shownTopic = scenario ? td(scenario.title) : coach ? tl(`coach.${coach.id}` as Key) : topic ? topicText(topic) : tl('live.freeTalk');

  // Built once per call so the tutor brief does not shift mid-conversation.
  const context = useMemo(() => {
    if (scenario) {
      return `Roleplay. Setting: ${scenario.place}. You play: ${scenario.ai}. The learner plays: ${scenario.you}. Their missions: ${scenario.missions.join('; ')}. Difficulty: ${difficulty}. Your mood: ${mood}. Stay in the roleplay; open the scene yourself.`;
    }
    const mem = useStore.getState().memory[0];
    return [coach ? coach.brief : '', camera ? camera.note : topic ? `Topic: ${topic}.` : '', mem ? `You remember this about the learner: ${mem}. You may bring it up naturally.` : ''].filter(Boolean).join(' ');
  }, [scenario, topic, difficulty, mood, coach, camera?.note]);

  // A reply can carry a short lesson when the learner asked a language question.
  const [teach, setTeach] = useState<Teach | null>(null);
  const [modeOpen, setModeOpen] = useState(false);

  // Missions tick only when the tutor (server) says so. Without an answer (AI off, old server) nothing advances.
  const missionList = scenario?.missions;
  const [missionsDone, setMissionsDone] = useState<boolean[]>([]);
  const missionsRef = useRef<boolean[]>([]);
  const [missionsOff, setMissionsOff] = useState(false);
  const c = useConversation({
    companion, mode, context, missions: missionList, getMissionsDone: () => missionsRef.current,
    onReply: (r) => {
      const t = cleanTeach(r.teach); if (t) setTeach(t);
      if (!missionList) return;
      const d = r.missionsDone;
      if (Array.isArray(d) && d.length === missionList.length && d.every((x) => typeof x === 'boolean')) {
        const next = d.map((x, i) => x || missionsRef.current[i] === true);   // never un-done
        missionsRef.current = next; setMissionsDone(next); setMissionsOff(false);
      } else setMissionsOff(true);
    },
  });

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
  // a request failed and is being tried again by itself: not the failure screen yet
  const reconnecting = c.reconnecting && !trouble && !hold;
  const live = started && c.turns.length > 0;

  const hesitant = emotionAdaptive && live && !trouble && (c.misses > 0 || (userTurns.length >= 2 && userTurns.slice(-2).every((t) => t.content.trim().split(/\s+/).length <= 3)));
  const showHints = live && (hintOn || c.misses >= 2 || !c.micOk);
  const hints = c.suggestions.length ? c.suggestions : learnLang === 'en' ? FALLBACK_HINTS : [];

  // one id and one owner per call: the draft and the saved talk share them, so a talk can never be saved twice
  const call = useRef<{ id: string; owner: string } | null>(null);
  const info = (id: string): TalkInfo => ({ id, companionId: companion.id, topic: topicLabel, kind: mode, ...(scenario ? { scenario: scenario.id, missions: scenario.missions.map((_, i) => missionsRef.current[i] === true) } : {}) });

  /** Keep a finished talk: the recap, "Recent talks" and the XP event (lib/sync.ts) all start from this. */
  const keep = (turns: Turn[], seconds: number): string => {
    const id = call.current?.id ?? String(Date.now());
    // signed out or another account since the call began: this talk is not theirs
    if (!call.current?.owner || ownerKey(useStore.getState()) === call.current.owner) addSession(talkSession(info(id), turns, seconds, Date.now()));
    clearDraft();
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
    else if (call.current) clearDraft();
  }, []);

  // Crash safety: the talk so far is kept on this phone after each turn (and when the app leaves the screen).
  const draft = (turns: Turn[]) => {
    const who = call.current;
    if (!who || ended.current || ownerKey(useStore.getState()) !== who.owner) return;
    saveDraft({ ...info(who.id), owner: who.owner, date: Date.now(), seconds: secondsRef.current, transcript: turns });
  };
  const draftRef = useRef(draft); draftRef.current = draft;
  const turnsNow = useRef(c.turns); turnsNow.current = c.turns;
  useEffect(() => { draftRef.current(c.turns); }, [c.turns]);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') draftRef.current(turnsNow.current); };
    document.addEventListener('visibilitychange', hidden);
    return () => document.removeEventListener('visibilitychange', hidden);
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

  const begin = () => {
    if (started) return; setStarted(true);
    const st = useStore.getState(); const owner = ownerKey(st);
    recoverDraft({ owner, sessions: st.sessions, add: st.addSession });   // a left-over is saved before a new call can overwrite it
    call.current = { id: String(Date.now()), owner }; 
    if (!useStore.getState().sessions.length) logEvent('first_talk_started'); void c.start();
  };

  const leave = () => { if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1); else navigate('/home', { replace: true }); };

  // Back during a live talk asks first. Once the learner has said something we put one extra history entry
  // in front of the screen, so Back (phone button or browser) lands on it and we show the question instead of leaving.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const armed = started && !ended.current && userTurns.length > 0;
  const sentinel = useRef(false);   // the extra history entry is in place
  const leaving = useRef(false);    // we are deliberately going back: do not ask again
  useEffect(() => {
    if (!armed || sentinel.current) return;
    sentinel.current = true;
    try { window.history.pushState(window.history.state, ''); } catch { sentinel.current = false; }
  }, [armed]);
  useEffect(() => {
    const onPop = () => {
      if (!sentinel.current || leaving.current || ended.current) return;
      try { window.history.pushState(window.history.state, ''); } catch { return; }
      setConfirmLeave(true);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  /** Run `go` after the extra history entry (if any) has been stepped over. */
  const afterSentinel = (go: () => void) => {
    if (!sentinel.current) { go(); return; }
    sentinel.current = false; leaving.current = true;
    let done = false; const once = () => { if (done) return; done = true; window.removeEventListener('popstate', once); go(); };
    window.addEventListener('popstate', once);
    window.setTimeout(once, 400);
    window.history.back();
  };

  const end = () => {
    if (ended.current) return; ended.current = true;
    setConfirmLeave(false);
    const seconds = c.seconds;
    const turns = c.stop();
    releaseMic();
    if (wasTalk(turns)) { const id = keep(turns, seconds); afterSentinel(() => navigate(`/recap/${id}`, { replace: true })); }
    else { clearDraft(); afterSentinel(leave); }
  };

  const openExplain = (correction: Correction | null) => {
    if (!hold) { pausedByExplain.current = true; pauseCall(); }
    setExplain({ correction });
  };
  const closeExplain = () => {
    setExplain(null);
    if (pausedByExplain.current) { pausedByExplain.current = false; resumeCall(); }
  };

  const signInAgain = () => { ended.current = true; clearAccount(); goToLogin(navigate); };   // the wiped store gets no talk written back

  const orbTap = () => { if (!started) begin(); else if (trouble === 'limit' || trouble === 'budget') return; else if (trouble === 'signedout') signInAgain(); else if (trouble) void c.retry(); else if (hold || c.phase === 'paused') resumeCall(); else c.interrupt(); };
  const orbLabel = !started ? tl('live.startTalking') : trouble === 'limit' ? tl('live.orbLimit') : trouble === 'budget' ? tl('budget.orb') : trouble === 'signedout' ? tl('live.signInAgain') : trouble ? tl('live.tryAgain') : hold ? tl('live.resume') : c.phase === 'listening' ? tl('live.orbDone') : tl('live.orbInterrupt');

  const mp = micProblem();
  const micMsg = mp === 'busy' ? tl('live.micBusy')
    : mp === 'missing' ? tl('live.micMissing')
    : mp === 'denied' ? tl('live.micDenied')
    : tl('live.micBroken');

  const status = !started ? tl('live.stStart')
    : trouble === 'limit' ? tl('live.stLimit')
    : trouble === 'budget' ? tl('budget.status')
    : trouble === 'offline' ? tl('live.stOffline', { name: companion.name })
    : trouble === 'unreachable' ? tl('live.stUnreachable', { name: companion.name })
    : trouble === 'busy' ? tl('live.stBusy')
    : trouble === 'hiccup' ? tl('live.stHiccup', { name: companion.name })
    : trouble === 'signedout' ? tl('live.stSignedOut')
    : trouble ? tl('live.stUnavailable', { name: companion.name })
    : reconnecting ? tl('live.stReconnecting')
    : connecting ? tl('live.stConnecting', { name: companion.name })
    : hold ? tl('live.stPaused')
    : c.phase === 'listening' ? tl('live.stListening')
    : c.phase === 'thinking' ? tl('live.stThinking')
    : c.phase === 'speaking' ? tl('live.stSpeaking', { name: companion.name })
    : c.phase === 'paused' ? tl('live.stPaused')
    : c.micOk ? tl('live.stMoment') : tl('live.stTapReply');

  const banner = trouble ? { key: 'net', tone: 'amber', icon: <WifiOff size={16} />, text: trouble === 'limit' ? tl('live.banLimit') : trouble === 'budget' ? tl('budget.banner') : trouble === 'offline' ? tl('live.banOffline') : trouble === 'unreachable' ? tl('live.banUnreachable') : trouble === 'busy' ? tl('live.trBusy') : trouble === 'hiccup' ? tl('live.trHiccup', { name: companion.name }) : trouble === 'signedout' ? tl('live.trSignedOut') : tl('live.banUnavailable') }
    : !live ? null : !c.micOk ? { key: 'mic', tone: 'amber', icon: <MicOff size={16} />, text: tl('live.banMic') }
    : c.misses === 1 ? { key: 'miss', tone: 'ink', icon: <Mic size={16} />, text: tl('live.banMiss') }
    : correctionMode === 'summary' && notesSaved > 0 ? { key: 'notes', tone: 'ink', icon: <NotebookPen size={15} />, text: tl.plural('live.notesSaved', notesSaved) } : null;

  const doneCount = missionsDone.filter(Boolean).length;
  const firstOpen = scenario ? scenario.missions.findIndex((_, i) => missionsDone[i] !== true) : 0;
  const missionNow = scenario ? (firstOpen === -1 ? scenario.missions.length - 1 : firstOpen) : 0;
  const allDone = !!scenario && missionsDone.length === scenario.missions.length && missionsDone.every(Boolean);

  const explainLang = langByCode(explainCode);
  const explainGlyph = Array.from(explainLang.native)[0] ?? 'A';

  return (
    <Screen scroll={false} pad={false}>
      {/* soft, blurred companion photo behind the top of the call */}
      <div aria-hidden className="absolute inset-x-0 top-0 h-[60%] -z-10 overflow-hidden pointer-events-none" style={{ WebkitMaskImage: 'linear-gradient(180deg, #000 35%, transparent 100%)', maskImage: 'linear-gradient(180deg, #000 35%, transparent 100%)' }}>
        <Img src={companion.image} className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl saturate-150 opacity-40" />
      </div>

      <div className="h-full flex flex-col">
        {/* top bar: timer + topic */}
        <div className="shrink-0 px-4 pt-[max(14px,env(safe-area-inset-top))] flex items-center gap-2 min-h-[56px]">
          <AnimatePresence mode="popLayout" initial={false}>
            {started ? (
              <motion.div key="live" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={spring} role="timer" aria-label={tl('live.timerAria', { time: mmss(c.seconds) })}
                className="glass h-10 px-3.5 rounded-full inline-flex items-center gap-2 font-display font-extrabold text-[14px] shrink-0">
                <span className={`w-2 h-2 rounded-full ${trouble || reconnecting ? 'bg-amber' : 'bg-rose'} ${hold ? 'opacity-40' : ''}`} />
                {trouble ? <>{tl('live.notConnected')} <span className="tabular-nums">{mmss(c.seconds)}</span></> : reconnecting ? tl('live.stReconnecting') : connecting ? tl('live.connecting') : <span className="tabular-nums">{mmss(c.seconds)}</span>}
              </motion.div>
            ) : (
              <motion.div key="ready" exit={{ opacity: 0 }} className="glass h-10 px-3.5 rounded-full inline-flex items-center gap-2 font-display font-extrabold text-[14px] shrink-0">
                <span className="w-2 h-2 rounded-full bg-mint" />{tl('live.ready')}
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex-1 min-w-0 flex justify-end">
            <span className="glass h-10 max-w-full px-3.5 rounded-full inline-flex items-center text-[13px] font-bold truncate">
              <span className="truncate">{scenario ? tl('live.rolePlay') : tl('live.topic')} · {shownTopic}</span>
            </span>
          </div>
          {started && <IconButton label={tl('live.correctionPref')} onClick={() => setModeOpen(true)} className="!bg-surface shadow-[var(--card-shadow)]"><SlidersHorizontal size={19} /></IconButton>}
          {!started && <IconButton label={tl('live.close')} onClick={leave} className="!bg-surface shadow-[var(--card-shadow)]"><X size={20} /></IconButton>}
        </div>

        {/* scenario missions */}
        {scenario && (
          <div className="shrink-0 px-4 mt-2">
            <div className="glass rounded-full pl-1.5 pr-4 py-1.5 flex items-center gap-3" aria-label={tl('live.missionsAria', { n: doneCount, total: scenario.missions.length })}>
              <div className="flex gap-1 shrink-0">
                {scenario.missions.map((m, i) => (
                  <motion.span key={m} title={td(m)} animate={{ scale: missionsDone[i] ? [1, 1.2, 1] : 1 }} transition={{ duration: 0.35 }}
                    className={`w-7 h-7 rounded-full grid place-items-center ${missionsDone[i] ? 'bg-mint/15 text-mint' : i === missionNow ? 'bg-cyan/10 text-cyan' : 'bg-ink/5 text-dim'}`}>
                    {missionsDone[i] ? <Check size={14} strokeWidth={3} /> : <span className="text-[12px] font-bold tabular-nums">{i + 1}</span>}
                  </motion.span>
                ))}
              </div>
              <div className="flex-1 min-w-0">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={allDone ? 'done' : missionsOff && doneCount === 0 ? 'off' : missionNow} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className={`text-[13px] font-semibold truncate flex items-center gap-1.5 ${allDone ? 'text-mint' : 'text-ink/90'}`}>
                    {!allDone && <Target size={14} className="text-cyan shrink-0" />}
                    <span className="truncate">{allDone ? tl('live.missionsDone') : missionsOff ? tl('live.missionsOff') : td(scenario.missions[missionNow])}</span>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        )}

        {/* edge-state banner (tap mode gets its own strip below) */}
        <div className="shrink-0 px-4 min-h-[8px] flex items-center justify-center" aria-live="polite">
          <AnimatePresence mode="wait">
            {banner && banner.key !== 'mic' && banner.key !== 'net' && (
              <motion.div key={banner.key} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }} className="mt-2">
                <Pill tone={banner.tone === 'amber' ? 'amber' : 'neutral'} icon={banner.icon}>{banner.text}</Pill>
              </motion.div>
            )}
            {banner && banner.key === 'mic' && (
              <motion.div key="mic" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}
                className="mt-2 w-full rounded-[16px] px-3 py-2.5 flex items-center gap-2.5 bg-amber/10 border border-amber/35">
                <MicOff size={18} className="text-amber shrink-0" />
                <span className="flex-1 text-[13px] font-semibold leading-snug"><span className="text-amber">{tl('live.tapMode')}</span> {micMsg}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* stage */}
        <div className={`flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col items-center px-4 ${started ? '' : 'justify-center pb-6'}`}>
          <div className={`${started ? '-my-5' : '-mt-6 -mb-2'} shrink-0`}>
            <Orb size={started ? (live && !trouble ? 124 : 140) : 168} image={companion.image} state={connecting || reconnecting ? 'thinking' : hold || trouble ? 'paused' : c.phase} onClick={orbTap} label={orbLabel}>
              {companion.name[0]}
            </Orb>
          </div>

          {!started ? (
            <div className="shrink-0 text-center">
              <Title lead={tl('live.talkWith', { name: companion.name })}>{tl.rich('live.readyTitle')}</Title>
              <p className="mt-3 mx-auto text-[14px] text-muted max-w-[270px]">{scenario ? tl('live.scenarioLine', { place: td(scenario.place), role: td(scenario.you).toLowerCase() }) : tl('live.callLine', { name: companion.name })}</p>
              {!scenario && (
                <div className="glass mt-5 mx-auto max-w-[300px] rounded-[20px_20px_20px_6px] px-4 py-3 flex items-start gap-3 text-left">
                  <MiniOrb size={32} image={companion.image}>{companion.name[0]}</MiniOrb>
                  <p className="flex-1 min-w-0 text-[15px] font-semibold leading-snug">“{companion.intro}”</p>
                </div>
              )}
            </div>
          ) : trouble ? (
            /* weak / no network: say so plainly and offer the retry; the talk so far is kept */
            <div className="shrink-0 w-full flex flex-col items-center text-center gap-2" aria-live="polite">
              <div className="font-display font-extrabold text-[24px] leading-tight tracking-tight">{trouble === 'limit' ? tl('live.trLimit') : trouble === 'budget' ? tl('budget.title') : trouble === 'offline' ? tl('live.trOffline') : trouble === 'unreachable' ? tl('live.trUnreachable') : trouble === 'busy' ? tl('live.trBusy') : trouble === 'hiccup' ? tl('live.trHiccup', { name: companion.name }) : trouble === 'signedout' ? tl('live.trSignedOut') : tl('live.trUnavailable', { name: companion.name })}</div>
              <p className="text-[15px] text-muted max-w-[300px] leading-relaxed">{status}</p>
              {trouble !== 'signedout' && (
                <div className="glass mt-3 w-full rounded-[20px] p-4 text-left">
                  <div className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-cyan">{tl('live.whileWait')}</div>
                  <p className="mt-1.5 text-[14px] font-semibold leading-snug">{tl('live.keptNote')}</p>
                </div>
              )}
              {trouble === 'limit' || trouble === 'budget' ? (
                <>
                  {upgrade && trouble === 'limit' && (
                    <button onClick={() => { haptic(); navigate('/membership'); }} className="btn-mango mt-3 w-full min-h-[54px] rounded-[18px] font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2">
                      <Crown size={18} />{tl('live.getPro')}
                    </button>
                  )}
                  <button onClick={() => { haptic(); end(); }} className="btn-mint mt-3 w-full min-h-[54px] rounded-[18px] font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2">
                    <X size={18} />{tl('live.close')}
                  </button>
                </>
              ) : trouble === 'signedout' ? (
                <button onClick={() => { haptic(); signInAgain(); }} className="btn-mint mt-3 w-full min-h-[54px] rounded-[18px] font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2">
                  {tl('live.signInAgain')}
                </button>
              ) : (
                <button onClick={() => void c.retry()} className="btn-mint mt-3 w-full min-h-[54px] rounded-[18px] font-display font-extrabold text-[16px] inline-flex items-center justify-center gap-2">
                  <RotateCcw size={18} />{tl('live.tryAgain')}
                </button>
              )}
            </div>
          ) : (
            <div className="shrink-0 min-h-[40px] flex flex-col items-center text-center" aria-live="polite">
              <div className="font-display font-extrabold text-[20px] leading-tight">{companion.name}</div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                  className={`mt-0.5 text-[14px] font-medium ${c.phase === 'listening' && live ? 'text-mint' : 'text-muted'}`}>
                  {status}
                </motion.div>
              </AnimatePresence>
              <AnimatePresence>
                {hesitant && (
                  <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                    className="mt-2 h-8 px-3 rounded-full inline-flex items-center gap-1.5 bg-cyan/10 text-cyan text-[12px] font-bold">
                    <Heart size={14} />{tl('live.hesitant')}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* live subtitles as chat bubbles */}
          {live && !trouble && (
            <div className="w-full mt-auto pt-4 flex flex-col gap-2 pb-2">
              {subtitles && (
                <>
                  <AnimatePresence mode="popLayout" initial={false}>
                    {lastTutor && (
                      <motion.div key={`t-${c.turns.length}-${lastTutor.slice(0, 12)}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring}
                        className="self-start max-w-[88%] glass rounded-[20px_20px_20px_6px] px-4 py-3">
                        <p className="text-[15px] leading-[1.45] line-clamp-5">{lastTutor}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <AnimatePresence mode="popLayout" initial={false}>
                    {lastUser && (
                      <motion.p key={`u-${userTurns.length}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}
                        className="self-end max-w-[88%] grad-btn rounded-[20px_20px_6px_20px] px-4 py-3 text-[15px] leading-[1.45] line-clamp-3">
                        {lastUser}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </>
              )}
              <div className="h-9 grid place-items-center">
                <AnimatePresence>
                  {c.phase === 'listening' && !hold && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2.5 text-mint text-[12px] font-bold">
                      <Wave bars={7} height={20} level={micLevel} color="rgb(var(--mint))" />{tl('live.listeningAnytime')}
                    </motion.div>
                  )}
                  {c.phase === 'speaking' && c.bargeIn && !hold && (
                    <motion.div key="barge" data-barge-hint initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-muted text-[12px] font-semibold">
                      {tl('livex.interrupt')}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>

        {/* pre-call: one primary action */}
        {!started && (
          <div className="shrink-0 px-5 pt-3 pb-[max(18px,env(safe-area-inset-bottom))]">
            <Button icon={<Mic size={18} />} onClick={begin}>{tl('live.startTalking')}</Button>
          </div>
        )}

        {/* bottom: correction card, hints, controls */}
        {started && (
          <div className="relative shrink-0">
            {/* help cards float above the controls; they never stop the voice loop */}
            <div className="absolute bottom-full left-4 right-4 mb-2 z-20 flex flex-col gap-2 pointer-events-none">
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
                  <div className="px-4 pb-3">
                    <div className="text-[11px] font-extrabold tracking-[0.08em] uppercase text-dim mb-2">{c.micOk ? tl('live.trySaying') : tl('live.tapAReply')}</div>
                    {hints.length ? (
                      c.micOk ? (
                        <div className="-mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar">
                          {hints.map((h) => <Chip key={h} className="shrink-0 whitespace-nowrap !bg-surface !border-transparent shadow-[var(--card-shadow)]" onClick={() => { setHintOn(false); void c.say(h); }}>{h}</Chip>)}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {hints.slice(0, 3).map((h, i) => (
                            <motion.button key={h} whileTap={{ scale: 0.98 }} transition={spring} onClick={() => { haptic(); setHintOn(false); void c.say(h); }}
                              className="glass w-full min-h-[48px] rounded-[16px] px-3 py-2.5 flex items-center gap-2.5 text-left font-bold text-[14px]">
                              <span className="w-6 h-6 rounded-[8px] bg-cyan/10 text-cyan grid place-items-center text-[12px] font-extrabold shrink-0">{'ABC'[i]}</span>
                              <span className="flex-1 min-w-0">{h}</span>
                            </motion.button>
                          ))}
                        </div>
                      )
                    ) : (
                      <p className="text-[13px] text-muted min-h-[44px] flex items-center">{c.phase === 'thinking' ? tl('live.gettingIdeas') : tl('live.hintsLater')}</p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.1 }} className="px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
              <div className="glass rounded-[28px] px-3 py-3 flex items-start justify-between">
                <Control label={tl('live.slow')} onClick={() => void c.replay()}><Turtle size={20} /></Control>
                <Control label={ln(explainCode)} aria={tl('live.explainIn', { lang: ln(explainCode) })} onClick={() => openExplain(null)}>
                  <span className="font-display font-extrabold text-[19px] leading-none text-amber" style={NATIVE_FONT}>{explainGlyph}</span>
                </Control>
                <Control label={tl('live.hint')} active={hintOn} onClick={() => setHintOn((v) => !v)}><Lightbulb size={20} /></Control>
                <Control label={tl('live.subtitles')} active={subtitles} onClick={() => setSettings({ subtitles: !subtitles })}>{subtitles ? <Captions size={20} /> : <CaptionsOff size={20} />}</Control>
                <Control label={hold ? tl('live.resume') : tl('live.pause')} active={hold} onClick={() => (hold ? resumeCall() : pauseCall())}>{hold ? <Play size={20} /> : <Pause size={20} />}</Control>
                <div className="flex flex-col items-center gap-1.5 w-[58px]">
                  <motion.button whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); end(); }} aria-label={tl('live.endCall')} title={tl('live.endCall')}
                    className="btn-coral w-[54px] h-[54px] -mt-0.5 rounded-full grid place-items-center">
                    <PhoneOff size={22} />
                  </motion.button>
                  <span className="text-[11px] font-bold text-muted">{tl('live.end')}</span>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </div>

      {/* paused: full overlay, the call continues from the same moment */}
      <AnimatePresence>
        {started && hold && !explain && !trouble && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-30 bg-bg/90 backdrop-blur-md flex flex-col items-center justify-center gap-3 px-8 text-center" role="dialog" aria-label={tl('live.pausedAria')}>
            <span className="relative w-24 h-24 rounded-full overflow-hidden bg-surface2 opacity-90 shadow-[var(--card-shadow)]"><Img src={companion.image} className="absolute inset-0 w-full h-full object-cover" /></span>
            <div className="font-display font-extrabold text-[26px] tracking-tight">{tl('live.paused')}</div>
            <p className="text-[15px] text-muted leading-relaxed">{tl('live.pausedBody', { name: companion.name })}</p>
            <button onClick={() => { haptic(); resumeCall(); }} className="btn-mint mt-2 min-h-[56px] px-9 rounded-[18px] font-display font-extrabold text-[16px] inline-flex items-center gap-2">
              <Play size={18} fill="currentColor" />{tl('live.resumeCall')}
            </button>
            <button onClick={() => { haptic(); end(); }} className="min-h-[44px] px-4 text-[14px] font-bold text-rose">{tl('live.endCall')}</button>
          </motion.div>
        )}
      </AnimatePresence>

      <Sheet open={confirmLeave} onClose={() => setConfirmLeave(false)} title={tl('live.leaveTitle')}>
        <div className="flex flex-col gap-3 pt-2">
          <div className="font-display font-extrabold text-[22px] leading-tight">{tl('live.leaveTitle')}</div>
          <p className="text-[14px] text-muted leading-relaxed">{tl('live.leaveBody')}</p>
          <button onClick={() => { haptic(); setConfirmLeave(false); }} className="btn-mint w-full min-h-[56px] rounded-[18px] font-display font-extrabold text-[16px]">{tl('live.keepTalking')}</button>
          <button onClick={() => { haptic(); end(); }} className="w-full min-h-[52px] rounded-[18px] bg-ink/[0.06] font-display font-extrabold text-[16px] text-rose">{tl('live.endSave')}</button>
        </div>
      </Sheet>
      <ExplainSheet open={!!explain} onClose={closeExplain} correction={explain?.correction ?? null} lastTutor={lastTutor} lastUser={lastUser} />
      <CorrectionModeSheet open={modeOpen} onClose={() => setModeOpen(false)} note={tl('live.modeNote')} />
    </Screen>
  );
}

function Control({ label, aria, onClick, active, children }: { label: string; aria?: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 w-[50px]">
      <IconButton label={aria ?? label} onClick={onClick} active={active} size={46} className={active ? '' : '!bg-ink/[0.06]'}>{children}</IconButton>
      <span className={`text-[11px] font-bold truncate max-w-full ${active ? 'text-cyan' : 'text-muted'}`}>{label}</span>
    </div>
  );
}
