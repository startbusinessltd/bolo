// /journey/assessment: the starting-point check (initial assessment). One task per screen, adaptive staircase on the server: the server sends
// the next item with every answer and never says whether an answer was right. No pass or fail anywhere: only an estimated level at the end.
// Voice is recorded in memory only, turned into text by /api/stt, and only the text and a few counts go to the server (it is never stored).
import { motion } from 'framer-motion';
import { Check, Keyboard, Mic, RotateCcw, SkipForward, Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Button, Sheet, Wave } from '@/components/ui';
import { api } from '@/lib/api';
import {
  LearningError, SKILLS, learningApi, newRequestId, problemOf, type AnswerBody, type AssessItem, type AssessStart, type AssessSubmit, type Problem,
} from '@/lib/learning-api';
import { useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { ensureMic, listenOnce, micLevel, micProblem, releaseMic, speak, stopListening, stopSpeaking, talkSttLang } from '@/lib/voice';
import { ErrorCard, Frame, Loading, Option, draft } from './parts';

type Phase = 'starting' | 'asking' | 'submitting' | 'result' | 'error' | 'open';
type SpeakState = 'idle' | 'listening' | 'checking' | 'heard';
interface Heard { text: string; pron: { score: number; measured: boolean } | null; speech: { words: number; speechMs: number; pauses: number; durationMs: number; text: string } | null }

/** Counts the time the learner's voice is on and the pauses between phrases, from the live microphone level (numbers only, never audio). */
function trackVoice() {
  let voiced = 0, first = 0, last = 0, pauses = 0, lastTs = 0, quiet = 0, on = false, spoke = false;
  const off = micLevel.on('change', (v: number) => {
    const t = performance.now(); const dt = lastTs ? Math.min(100, t - lastTs) : 0; lastTs = t;
    if (v > 0.14) {
      if (!first) first = t;
      if (spoke && quiet >= 450) pauses++;
      voiced += dt; last = t; quiet = 0; on = true; spoke = true;
    } else if (on) quiet += dt;
  });
  return () => { off(); return { voicedMs: Math.round(voiced), spanMs: first ? Math.round(last - first) : 0, pauses }; };
}
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export default function InitialAssessment() {
  const l = useLT();
  const navigate = useNavigate();
  const d0 = useRef(draft.get()).current;
  const lang = d0?.lang || 'en';
  const [phase, setPhase] = useState<Phase>('starting');
  const [problem, setProblem] = useState<Problem>('other');
  const [openId, setOpenId] = useState<number | null>(null);
  const [aid, setAid] = useState<number | null>(null);
  const [item, setItem] = useState<AssessItem | null>(null);
  const [total, setTotal] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [speakState, setSpeakState] = useState<SpeakState>('idle');
  const [heard, setHeard] = useState<Heard | null>(null);
  const [voiceMsg, setVoiceMsg] = useState<'' | 'noisy' | 'nothing' | 'stt' | 'denied' | 'nomic'>('');
  const [playing, setPlaying] = useState(false);
  const [noAudio, setNoAudio] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendFail, setSendFail] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [result, setResult] = useState<AssessSubmit | null>(null);
  const [submitFail, setSubmitFail] = useState(false);
  const shownAt = useRef(Date.now());
  const submitId = useRef(newRequestId());
  const alive = useRef(true);
  const playSeq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSpeaking(); stopListening(false); releaseMic(); }; }, []);

  // ---- show an item (resets the per-item state)
  const show = useCallback((it: AssessItem | null, tot: number, doneN: number) => {
    stopSpeaking(); playSeq.current++;
    setItem(it); setTotal(tot); setAnswered(doneN); setChoice(null); setTyping(false); setTyped(''); setSpeakState('idle'); setHeard(null); setVoiceMsg(''); setNoAudio(false); setPlaying(false); setSendFail(false);
    shownAt.current = Date.now();
  }, []);

  const submit = useCallback(async (id: number) => {
    setPhase('submitting'); setSubmitFail(false);
    try {
      const r = await learningApi.submitAssessment(id, submitId.current);
      if (!alive.current) return;
      setResult(r); draft.patch({ assessmentId: id, assessmentStatus: r.status }); setPhase('result');
    } catch (e) { if (alive.current) { setSubmitFail(true); setProblem(problemOf(e)); setPhase('result'); } }
  }, []);

  const begin = useCallback(async () => {
    setPhase('starting');
    try {
      const s: AssessStart = await learningApi.startAssessment(lang, 'initial');
      if (!alive.current) return;
      setAid(s.assessmentId); setResumed(!!s.resumed);
      const done = s.items.filter((i) => i.answered).length;
      const next = s.items.find((i) => !i.answered) ?? null;
      const tot = s.total ?? s.items[0]?.total ?? s.items.length;
      if (!next) { show(null, tot, done); await submit(s.assessmentId); return; }
      show(next, tot, done); setPhase('asking');
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof LearningError && e.status === 409 && e.code === 'ASSESSMENT_OPEN') { setOpenId(Number(e.extra.assessmentId) || null); setPhase('open'); return; }
      setProblem(problemOf(e)); setPhase('error');
    }
  }, [lang, show, submit]);
  useEffect(() => { void begin(); }, [begin]);

  // ---- send one answer and move on
  const send = async (body: Omit<AnswerBody, 'code' | 'ms'>) => {
    if (!item || aid === null || sending) return;
    setSending(true); setSendFail(false);
    try {
      const r = await learningApi.answerAssessment(aid, { ...body, code: item.code, ms: Math.min(3600000, Date.now() - shownAt.current) });
      if (!alive.current) return;
      const doneN = answered + 1;
      if (r.next) show(r.next, r.next.total ?? total, doneN);
      else { show(null, total, doneN); await submit(aid); }
    } catch (e) { if (alive.current) { setSendFail(true); setProblem(problemOf(e)); } } finally { if (alive.current) setSending(false); }
  };

  // ---- listening items: play the script (text to speech); a phone with no voice shows the text instead
  const play = async () => {
    if (!item?.script?.length || playing) return;
    const seq = ++playSeq.current; setPlaying(true); setNoAudio(false);
    let ok = true;
    for (const line of item.script) {
      if (seq !== playSeq.current) return;
      ok = (await speak(line.text, { lang, rate: item.speed === 'slow' ? 0.78 : 1 })) && ok;
    }
    if (seq !== playSeq.current || !alive.current) return;
    setPlaying(false); if (!ok) setNoAudio(true);
  };

  // ---- speaking items: record, turn into text, let the learner confirm (or say it again / type)
  const record = async () => {
    if (!item || speakState === 'listening' || speakState === 'checking') return;
    setVoiceMsg(''); setHeard(null);
    if (!(await ensureMic())) { setVoiceMsg(micProblem() === 'denied' ? 'denied' : 'nomic'); return; }
    setSpeakState('listening');
    const stopTrack = trackVoice();
    const r = await listenOnce({ noSpeechMs: 9000, endSilenceMs: 2000, maxMs: item.kind === 'read_aloud' ? 15000 : 45000 });
    const m = stopTrack();
    if (!alive.current) return;
    if (!r.blob) { setSpeakState('idle'); setVoiceMsg(r.reason === 'silence' ? 'nothing' : 'noisy'); return; }
    setSpeakState('checking');
    try {
      const s = await api.sttScored(r.blob, talkSttLang(lang), item.kind === 'read_aloud' ? item.target ?? '' : '');
      if (!alive.current) return;
      const text = s.text.trim();
      if (!text) { setSpeakState('idle'); setVoiceMsg('noisy'); return; }
      const speech = m.voicedMs > 0 && m.spanMs >= m.voicedMs
        ? { words: wordCount(text), speechMs: Math.min(m.voicedMs, m.spanMs), pauses: Math.min(m.pauses, wordCount(text)), durationMs: m.spanMs, text: text.slice(0, 600) } : null;
      setHeard({ text, pron: s.pron ? { score: Math.round(s.pron.score), measured: !!s.pron.measured } : null, speech });
      setSpeakState('heard');
    } catch { if (alive.current) { setSpeakState('idle'); setVoiceMsg('stt'); } }
  };
  const stopRecording = () => stopListening(true);

  const confirmSpoken = () => {
    if (!heard || !item) return;
    if (item.kind === 'read_aloud') void send(heard.pron ? { pron: heard.pron } : {});
    else void send(heard.speech ? { speech: heard.speech } : {});
  };

  // ---- skip the whole check (the consequence is stated first)
  const doSkip = async (id: number | null) => {
    setSkipOpen(false);
    if (id !== null) { try { await learningApi.skipAssessment(id); } catch { /* already closed: fine */ } }
    draft.patch({ assessmentId: null, assessmentStatus: 'skipped' });
    if (alive.current) navigate('/journey/choose', { replace: true });
  };

  const goOn = () => navigate('/journey/choose', { replace: true });

  // ------------------------------------------------------------------ screens
  const right = phase === 'asking' ? <button onClick={() => setSkipOpen(true)} data-testid="skip-all" className="min-h-[44px] px-2 text-[13px] font-display font-extrabold text-muted">{l('learning.assess.skipAll')}</button> : undefined;
  let body;
  if (phase === 'starting') body = <Loading label={l('learning.assess.starting')} />;
  else if (phase === 'error') body = <ErrorCard problem={problem} onRetry={() => void begin()} />;
  else if (phase === 'open') {
    body = (
      <div role="alert" data-state="open" className="flex flex-col gap-3 py-4 text-center items-center">
        <p className="text-[15px] max-w-[300px]">{l('learning.assess.openOther')}</p>
        <Button variant="soft" className="!w-auto" onClick={() => { void doSkip(openId).then(() => undefined); }}>{l('learning.assess.skipAll')}</Button>
        <Button variant="ghost" className="!w-auto" onClick={() => navigate('/journey', { replace: true })}>{l('learning.common.back')}</Button>
      </div>
    );
  } else if (phase === 'submitting') {
    body = <div role="status" className="py-16 text-center"><Loading label={l('learning.assess.submitting')} /><p className="text-muted mt-4">{l('learning.assess.submitting')}</p></div>;
  } else if (phase === 'result') {
    body = submitFail || !result ? (
      <ErrorCard problem={problem} onRetry={() => aid !== null && void submit(aid)} extra={<p className="text-[14px] text-muted">{l('learning.assess.submitFail')}</p>} />
    ) : (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-sec pb-4" data-state="result" data-status={result.status}>
        <h1 className="font-display font-extrabold text-[24px] leading-tight">{l('learning.assess.resultTitle')}</h1>
        {result.status === 'partial' && (
          <div role="status" className="rounded-[20px] p-card bg-amber/10 border border-amber/40" data-testid="partial">
            <div className="font-display font-extrabold text-amber">{l('learning.assess.partialTitle')}</div>
            <p className="text-[14px] text-ink/85 mt-1 leading-snug">{l('learning.assess.partialBody')}</p>
            <Button variant="soft" className="mt-3" icon={<RotateCcw size={18} />} onClick={() => aid !== null && void submit(aid)}>{l('learning.assess.retryMark')}</Button>
          </div>
        )}
        <div className="glass rounded-[22px] p-card">
          <div className="text-[13px] font-bold text-muted">{l('learning.common.estimated')}</div>
          <div className="font-display font-extrabold text-[34px] leading-tight" data-testid="band">{result.band ?? '–'}</div>
          <p className="text-[14px] text-muted mt-1 leading-snug">{result.band ? l('learning.assess.resultBand', { band: result.band }) : l('learning.assess.resultNoBand')}</p>
        </div>
        <div className="glass rounded-[22px] p-card flex flex-col gap-3">
          <div className="font-display font-extrabold text-[15px]">{l('learning.assess.skillsTitle')}</div>
          {SKILLS.map((s) => {
            const v = result.scores?.[s];
            return (
              <div key={s} className="flex items-center gap-3">
                <span className="w-[112px] shrink-0 text-[13px] font-semibold">{l(`learning.skill.${s}` as 'learning.skill.speaking')}</span>
                {typeof v === 'number' ? <><Bar value={v} className="flex-1" /><span className="w-9 text-right text-[13px] font-bold tabular-nums">{Math.round(v)}</span></> : <span className="flex-1 text-[13px] text-dim">{l('learning.assess.notMeasured')}</span>}
              </div>
            );
          })}
        </div>
        <p className="text-[13px] text-muted leading-snug">{l('learning.assess.resultNote')}</p>
        <Button onClick={goOn} data-testid="choose-path">{l('learning.assess.goOn')}</Button>
      </motion.div>
    );
  } else if (item) {
    const isMcq = item.kind === 'listen_mcq' || item.kind === 'vocab_mcq' || item.kind === 'grammar_gap';
    const speaking = item.kind === 'read_aloud' || item.kind === 'speak_open' || item.kind === 'speak_scene';
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="asking" data-kind={item.kind} data-code={item.code}>
        <div>
          <div className="flex items-center justify-between text-[13px] font-bold text-muted mb-1.5">
            <span data-testid="progress-text">{l('learning.assess.progress', { n: Math.min(answered + 1, total || answered + 1), total: total || answered + 1 })}</span>
          </div>
          <Bar value={total ? (answered / total) * 100 : 0} color="rgb(var(--amber))" />
        </div>
        {resumed && answered > 0 && <p className="text-[13px] text-muted" role="status">{l('learning.assess.resumed')}</p>}

        {item.kind === 'listen_mcq' && (
          <div className="glass rounded-[22px] p-card flex flex-col items-center gap-2">
            <p className="text-[14px] text-muted text-center">{l('learning.assess.listenHint')}</p>
            <Button icon={<Volume2 size={20} />} onClick={() => void play()} disabled={playing} data-testid="play" className="!w-auto">{playing ? l('learning.assess.listen') + '…' : item.speed === 'slow' ? l('learning.assess.listenSlow') : l('learning.assess.listen')}</Button>
            {noAudio && item.script && <p className="text-[14px] text-ink/85 text-center mt-1" data-testid="script-fallback">{item.script.map((x) => x.text).join(' ')}</p>}
          </div>
        )}
        {item.prompt && <h1 className="font-display font-extrabold text-[21px] leading-snug [html[lang=hi]_&]:leading-[1.5]" data-testid="prompt">{item.prompt}</h1>}
        {isMcq && (
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label={l('learning.assess.chooseOne')}>
            {(item.options ?? []).map((o, i) => <Option key={`${item.code}-${i}`} testId={`opt-${i}`} selected={choice === i} onClick={() => { haptic(); setChoice(i); }} title={o} />)}
          </div>
        )}
        {item.kind === 'read_aloud' && (
          <div className="glass rounded-[22px] p-card" data-testid="read-target">
            <div className="text-[13px] font-bold text-muted mb-1">{l('learning.assess.readAloud')}</div>
            <p className="font-display font-extrabold text-[21px] leading-snug">{item.target}</p>
          </div>
        )}

        {speaking && !typing && (
          <div className="flex flex-col items-center gap-3">
            {speakState === 'listening' && <Wave bars={24} height={40} />}
            {speakState === 'idle' && (
              <button onClick={() => void record()} aria-label={l('learning.assess.tapToSpeak')} data-testid="mic"
                className="w-[80px] h-[80px] rounded-full grad-btn grid place-items-center shadow-[var(--card-shadow)]"><Mic size={38} aria-hidden /></button>
            )}
            {speakState === 'listening' && (
              <button onClick={stopRecording} aria-label={l('learning.assess.listening')} data-testid="mic-stop"
                className="w-[80px] h-[80px] rounded-full bg-rose text-white grid place-items-center"><Square size={32} fill="currentColor" aria-hidden /></button>
            )}
            <p className="text-[14px] text-muted text-center" role="status" aria-live="polite">
              {speakState === 'listening' ? l('learning.assess.listening') : speakState === 'checking' ? l('learning.assess.checking') : speakState === 'idle' ? l('learning.assess.tapToSpeak') : ''}
            </p>
            {voiceMsg && (
              <p role="alert" data-voice={voiceMsg} className="text-[14px] text-amber text-center">
                {l(voiceMsg === 'noisy' ? 'learning.assess.noisy' : voiceMsg === 'nothing' ? 'learning.assess.nothingHeard' : voiceMsg === 'stt' ? 'learning.assess.sttFail' : voiceMsg === 'denied' ? 'learning.assess.micDenied' : 'learning.assess.noMic')}
              </p>
            )}
            {speakState === 'heard' && heard && (
              <div className="w-full glass rounded-[20px] p-card flex flex-col gap-3" data-testid="heard">
                <p className="text-[15px]">{l('learning.assess.heard', { text: heard.text })}</p>
                <div className="flex gap-2">
                  <Button variant="ghost" className="flex-1 !px-3" icon={<RotateCcw size={18} />} onClick={() => { setSpeakState('idle'); setHeard(null); }}>{l('learning.assess.tryAgain')}</Button>
                  <Button className="flex-1 !px-3" icon={<Check size={18} />} disabled={sending} onClick={confirmSpoken} data-testid="use-answer">{l('learning.assess.useThis')}</Button>
                </div>
              </div>
            )}
          </div>
        )}
        {speaking && typing && item.kind !== 'read_aloud' && (
          <div className="flex flex-col gap-3">
            <textarea value={typed} onChange={(ev) => setTyped(ev.target.value.slice(0, 600))} placeholder={l('learning.assess.typePlaceholder')} rows={4} data-testid="typed"
              className="w-full rounded-[18px] bg-surface2 p-3 text-[16px] text-ink min-h-[88px]" aria-label={l('learning.assess.typePlaceholder')} />
            <Button disabled={sending || !typed.trim()} onClick={() => void send({})}>{l('learning.common.next')}</Button>
          </div>
        )}
        {speaking && (
          <div className="flex flex-col items-center">
            {item.kind !== 'read_aloud' && speakState !== 'listening' && speakState !== 'checking' && (
              <button onClick={() => { setTyping((v) => !v); stopListening(false); setSpeakState('idle'); }} className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan" data-testid="type-toggle"><Keyboard size={16} aria-hidden />{l('learning.assess.typeInstead')}</button>
            )}
            {speakState !== 'listening' && speakState !== 'checking' && (
              <button onClick={() => void send({})} disabled={sending} className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-[14px] font-bold text-muted" data-testid="skip-question"><SkipForward size={16} aria-hidden />{l('learning.assess.skipQuestion')}</button>
            )}
          </div>
        )}
        {sending && <p role="status" className="text-[14px] text-muted text-center">{l('learning.assess.sending')}</p>}
        {sendFail && (
          <div role="alert" className="rounded-[18px] p-3 bg-amber/10 border border-amber/40 text-[14px]" data-testid="send-fail">
            {l('learning.assess.sendFail')}
            <Button variant="soft" className="mt-2" onClick={() => (isMcq ? void send({ choice: choice ?? 0 }) : speakState === 'heard' ? confirmSpoken() : void send({}))}>{l('learning.common.retry')}</Button>
          </div>
        )}
        {isMcq && <Button disabled={choice === null || sending} onClick={() => choice !== null && void send({ choice })} data-testid="answer">{l('learning.common.next')}</Button>}
      </div>
    );
  } else body = <Loading />;

  return (
    <Frame title={l('learning.assess.title')} back={() => navigate('/journey', { replace: true })} right={right}>
      {phase === 'asking' && answered === 0 && !resumed && <p className="text-[14px] text-muted mb-3">{l('learning.assess.intro')}</p>}
      {body}
      <Sheet open={skipOpen} onClose={() => setSkipOpen(false)} title={l('learning.assess.skipAllTitle')}>
        <p className="text-[15px] leading-snug mb-4" data-testid="skip-consequence">{l('learning.assess.skipAllBody')}</p>
        <div className="flex flex-col gap-2 pb-2">
          <Button variant="ghost" onClick={() => void doSkip(aid)} data-testid="skip-confirm">{l('learning.assess.skipAllYes')}</Button>
          <Button onClick={() => setSkipOpen(false)}>{l('learning.assess.skipAllNo')}</Button>
        </div>
      </Sheet>
    </Frame>
  );
}
