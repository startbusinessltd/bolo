// Small pieces of the daily-lesson screens (M7-B): the big microphone (record -> speech to text -> "we heard" -> use it, or type), a speaker button,
// a note card, a strength chip. The microphone is recorded in memory only and sent to /api/stt; only the text and a few counts go on to the lesson.
import { Check, Keyboard, Mic, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Wave } from '@/components/ui';
import { api, type PronResult } from '@/lib/api';
import { strengthOf } from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import { ensureMic, listenOnce, micLevel, micProblem, releaseMic, speak, stopListening, stopSpeaking, talkSttLang } from '@/lib/voice';

export interface Heard {
  text: string; pron: PronResult | null;
  speech: { words: number; speechMs: number; pauses: number; durationMs: number; text: string } | null;
  /** the server's proof that it turned this speech into this text (level plans); absent on an older server and for typed text */
  receipt?: string;
}
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Counts the time the voice is on and the pauses between phrases from the live microphone level (numbers only, never audio). */
function trackVoice() {
  let voiced = 0, first = 0, last = 0, pauses = 0, lastTs = 0, quiet = 0, on = false, spoke = false;
  const off = micLevel.on('change', (v: number) => {
    const t = performance.now(); const dt = lastTs ? Math.min(100, t - lastTs) : 0; lastTs = t;
    if (v > 0.14) { if (!first) first = t; if (spoke && quiet >= 450) pauses++; voiced += dt; last = t; quiet = 0; on = true; spoke = true; }
    else if (on) quiet += dt;
  });
  return () => { off(); return { voicedMs: Math.round(voiced), spanMs: first ? Math.round(last - first) : 0, pauses }; };
}

/** The pron body the lesson routes accept: score, measured and the per-word list (w, p, s). */
export const pronBody = (p: PronResult | null) => (p ? { score: Math.round(p.score), measured: !!p.measured, words: p.words.slice(0, 40).map((w) => ({ w: w.w, p: w.p, s: w.s })) } : undefined);

type Voice = '' | 'noisy' | 'nothing' | 'stt' | 'denied' | 'nomic';
/** Big mic + "type instead". `onUse` gets what the learner said (or typed). The screen decides what to do with it. */
export function SpeakPad({ lang, target = '', maxMs = 45000, busy = false, onUse, allowType = true, testId = 'mic', children }: {
  lang: string; target?: string; maxMs?: number; busy?: boolean; onUse: (h: Heard) => void; allowType?: boolean; testId?: string; children?: ReactNode;
}) {
  const l = useLT();
  const [state, setState] = useState<'idle' | 'listening' | 'checking' | 'heard'>('idle');
  const [heard, setHeard] = useState<Heard | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [msg, setMsg] = useState<Voice>('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); releaseMic(); }; }, []);

  const record = async () => {
    if (state === 'listening' || state === 'checking' || busy) return;
    setMsg(''); setHeard(null); stopSpeaking();
    if (!(await ensureMic())) { setMsg(micProblem() === 'denied' ? 'denied' : 'nomic'); return; }
    setState('listening');
    const stopTrack = trackVoice();
    const r = await listenOnce({ noSpeechMs: 9000, endSilenceMs: 2000, maxMs });
    const m = stopTrack();
    if (!alive.current) return;
    if (!r.blob) { setState('idle'); setMsg(r.reason === 'silence' ? 'nothing' : 'noisy'); return; }
    setState('checking');
    try {
      const s = await api.sttScored(r.blob, talkSttLang(lang), target);
      if (!alive.current) return;
      const text = s.text.trim();
      if (!text) { setState('idle'); setMsg('noisy'); return; }
      const n = wordCount(text);
      const speech = m.voicedMs > 0 && m.spanMs >= m.voicedMs ? { words: n, speechMs: Math.min(m.voicedMs, m.spanMs), pauses: Math.min(m.pauses, n), durationMs: m.spanMs, text: text.slice(0, 600) } : null;
      setHeard({ text, pron: s.pron, speech, ...(s.receipt ? { receipt: s.receipt } : {}) }); setState('heard');
    } catch { if (alive.current) { setState('idle'); setMsg('stt'); } }
  };

  const typedOk = typed.trim().length > 0;
  return (
    <div className="flex flex-col items-center gap-3" data-speakpad={typing ? 'typing' : state}>
      {!typing && state === 'listening' && <Wave bars={24} height={40} />}
      {!typing && state === 'idle' && (
        <button onClick={() => void record()} disabled={busy} aria-label={l('learning.assess.tapToSpeak')} data-testid={testId}
          className="w-[80px] h-[80px] rounded-full grad-btn grid place-items-center shadow-[var(--card-shadow)] disabled:opacity-50"><Mic size={38} aria-hidden /></button>
      )}
      {!typing && state === 'listening' && (
        <button onClick={() => stopListening(true)} aria-label={l('learning.assess.listening')} data-testid={`${testId}-stop`}
          className="w-[80px] h-[80px] rounded-full bg-rose text-white grid place-items-center"><Square size={32} fill="currentColor" aria-hidden /></button>
      )}
      {!typing && (
        <p className="text-[14px] text-muted text-center" role="status" aria-live="polite">
          {state === 'listening' ? l('learning.assess.listening') : state === 'checking' ? l('learning.assess.checking') : state === 'idle' ? l('learning.assess.tapToSpeak') : ''}
        </p>
      )}
      {msg && (
        <div role="alert" data-voice={msg} className="text-[14px] text-amber text-center leading-snug">
          {l(msg === 'noisy' ? 'learning.assess.noisy' : msg === 'nothing' ? 'learning.assess.nothingHeard' : msg === 'stt' ? 'learning.assess.sttFail' : msg === 'denied' ? 'learning.assess.micDenied' : 'learning.assess.noMic')}
        </div>
      )}
      {!typing && state === 'heard' && heard && (
        <div className="w-full glass rounded-[20px] p-card flex flex-col gap-3" data-testid="heard">
          <p className="text-[15px]">{l('learning.assess.heard', { text: heard.text })}</p>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1 !px-3" icon={<RotateCcw size={18} />} onClick={() => { setState('idle'); setHeard(null); }}>{l('learning.assess.tryAgain')}</Button>
            <Button className="flex-1 !px-3" icon={<Check size={18} />} disabled={busy} onClick={() => { onUse(heard); setState('idle'); setHeard(null); }} data-testid="use-answer">{l('learning.assess.useThis')}</Button>
          </div>
        </div>
      )}
      {typing && (
        <div className="w-full flex flex-col gap-3">
          <textarea value={typed} onChange={(ev) => setTyped(ev.target.value.slice(0, 600))} placeholder={l('learning.assess.typePlaceholder')} rows={3} data-testid="typed"
            className="w-full rounded-[18px] bg-surface2 p-3 text-[16px] text-ink min-h-[88px]" aria-label={l('learning.assess.typePlaceholder')} />
          <Button disabled={busy || !typedOk} onClick={() => { onUse({ text: typed.trim(), pron: null, speech: null }); setTyped(''); }} data-testid="typed-send">{l('learning.common.next')}</Button>
        </div>
      )}
      {allowType && state !== 'listening' && state !== 'checking' && (
        <button onClick={() => { setTyping((v) => !v); stopListening(false); setState('idle'); setHeard(null); }} className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan" data-testid="type-toggle">
          <Keyboard size={16} aria-hidden />{typing ? l('learning.block.mic') : l('learning.assess.typeInstead')}
        </button>
      )}
      {children}
    </div>
  );
}

/** A round speaker button: plays `text` with the phone's voice (the server voice when the app has it). Shows a text fallback hint when it cannot play. */
export function SpeakerButton({ text, lang, rate = 1, label, onPlayed, testId = 'speak' }: { text: string; lang: string; rate?: number; label?: string; onPlayed?: () => void; testId?: string }) {
  const l = useLT();
  const [playing, setPlaying] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return (
    <button onClick={async () => { if (playing) return; setPlaying(true); onPlayed?.(); await speak(text, { lang, rate }); if (alive.current) setPlaying(false); }}
      aria-label={label ?? l('learning.assess.listen')} data-testid={testId} disabled={!text}
      className={`w-11 h-11 shrink-0 rounded-full grid place-items-center ${playing ? 'bg-cyan text-white' : 'bg-cyan/10 text-cyan'}`}><Volume2 size={20} aria-hidden /></button>
  );
}

/** A soft note (info, warning, kind). Used for honest states: AI resting, daily limit, mic off. */
export function Note({ tone = 'info', title, children, testId, role = 'status' }: { tone?: 'info' | 'warn' | 'good'; title?: string; children?: ReactNode; testId?: string; role?: 'status' | 'alert' }) {
  const c = tone === 'warn' ? 'bg-amber/10 border-amber/40' : tone === 'good' ? 'bg-mint/10 border-mint/40' : 'bg-cyan/10 border-cyan/30';
  const t = tone === 'warn' ? 'text-amber' : tone === 'good' ? 'text-mint' : 'text-cyan';
  return (
    <div role={role} data-testid={testId} className={`rounded-[20px] p-card border ${c}`}>
      {title && <div className={`font-display font-extrabold text-[15px] ${t}`}>{title}</div>}
      {children && <div className="text-[14px] text-ink/85 mt-1 leading-snug">{children}</div>}
    </div>
  );
}

/** "Strong / OK / Needs work" as a small chip (never pass or fail). */
export function StrengthChip({ value }: { value: number | null | undefined }) {
  const l = useLT();
  const s = strengthOf(value);
  if (!s) return <span className="text-[13px] text-dim">{l('learning.assess.notMeasured')}</span>;
  const tone = s === 'strong' ? 'bg-mint/15 text-mint' : s === 'ok' ? 'bg-cyan/15 text-cyan' : 'bg-amber/15 text-amber';
  return <span data-strength={s} className={`inline-flex items-center min-h-[26px] px-2.5 rounded-full text-[12.5px] font-extrabold ${tone}`}>{l(`learning.dayx.strength.${s}` as 'learning.dayx.strength.ok')}</span>;
}
