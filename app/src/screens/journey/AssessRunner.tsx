// Runs the questions of a checkpoint / stage test / final check / 5-minute check, one at a time (same server contract as the starting-point check:
// the server sends the next item with every answer and never says whether an answer was right). Used by Milestone.tsx. Voice goes through /api/stt
// and only text and counts are sent. No pass or fail anywhere here; the result is shown by the parent in plain words.
import { SkipForward } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Bar, Button } from '@/components/ui';
import { learningApi, type AssessItem, type AssessSubmit } from '@/lib/learning-api';
import { dayProblem, type DayProblem } from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { speak, stopSpeaking } from '@/lib/voice';
import { Note, SpeakPad, type Heard } from './day-parts';
import { ErrorCard, Loading, Option } from './parts';

export function AssessRunner({ aid, items, total, lang, submit, onResult }: {
  aid: number; items: AssessItem[]; total: number; lang: string; submit: () => Promise<AssessSubmit>; onResult: (r: AssessSubmit) => void;
}) {
  const l = useLT();
  const first = items.find((i) => !i.answered) ?? null;
  const [item, setItem] = useState<AssessItem | null>(first);
  const [answered, setAnswered] = useState(items.filter((i) => i.answered).length);
  const [choice, setChoice] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [fail, setFail] = useState<DayProblem | ''>('');
  const [phase, setPhase] = useState<'asking' | 'submitting' | 'error'>(first ? 'asking' : 'submitting');
  const [playing, setPlaying] = useState(false);
  const [noAudio, setNoAudio] = useState(false);
  const shown = useRef(Date.now());
  const alive = useRef(true);
  const seq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSpeaking(); }; }, []);

  const doSubmit = async () => {
    setPhase('submitting'); setFail('');
    try { const r = await submit(); if (alive.current) onResult(r); }
    catch (e) { if (alive.current) { setFail(dayProblem(e)); setPhase('error'); } }
  };
  useEffect(() => { if (!first) void doSubmit(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (body: Record<string, unknown>) => {
    if (!item || sending) return;
    setSending(true); setFail('');
    try {
      const r = await learningApi.answerAssessment(aid, { ...(body as object), code: item.code, ms: Math.min(3600000, Date.now() - shown.current) });
      if (!alive.current) return;
      stopSpeaking(); seq.current++;
      setAnswered((n) => n + 1); setChoice(null); setNoAudio(false); setPlaying(false); shown.current = Date.now();
      if (r.next) setItem(r.next); else { setItem(null); await doSubmit(); }
    } catch (e) { if (alive.current) setFail(dayProblem(e)); } finally { if (alive.current) setSending(false); }
  };

  const play = async () => {
    if (!item?.script?.length || playing) return;
    const my = ++seq.current; setPlaying(true); setNoAudio(false);
    let ok = true;
    for (const line of item.script) { if (my !== seq.current) return; ok = (await speak(line.text, { lang, rate: item.speed === 'slow' ? 0.78 : 1 })) && ok; }
    if (my !== seq.current || !alive.current) return;
    setPlaying(false); if (!ok) setNoAudio(true);
  };

  if (phase === 'submitting') return <div data-state="submitting"><Loading label={l('learning.assess.submitting')} /></div>;
  if (phase === 'error') return <ErrorCard problem={fail === 'daily' ? 'rate' : (fail as 'other')} onRetry={() => void doSubmit()} extra={<p className="text-[14px] text-muted">{l('learning.assess.submitFail')}</p>} />;
  if (!item) return <Loading />;
  const isMcq = item.kind === 'listen_mcq' || item.kind === 'vocab_mcq' || item.kind === 'grammar_gap';
  const tot = total || item.total || answered + 1;
  return (
    <div className="flex flex-col gap-sec pb-4" data-state="asking" data-kind={item.kind} data-code={item.code}>
      <div>
        <div className="text-[13px] font-bold text-muted mb-1.5" data-testid="progress-text">{l('learning.assess.progress', { n: Math.min(answered + 1, tot), total: tot })}</div>
        <Bar value={tot ? (answered / tot) * 100 : 0} color="rgb(var(--amber))" />
      </div>
      {item.kind === 'listen_mcq' && (
        <div className="glass rounded-[22px] p-card flex flex-col items-center gap-2">
          <p className="text-[14px] text-muted text-center">{l('learning.assess.listenHint')}</p>
          <Button onClick={() => void play()} disabled={playing} data-testid="play" className="!w-auto">{playing ? `${l('learning.assess.listen')}…` : item.speed === 'slow' ? l('learning.assess.listenSlow') : l('learning.assess.listen')}</Button>
          {noAudio && item.script && <p className="text-[14px] text-ink/85 text-center mt-1" data-testid="script-fallback">{item.script.map((x) => x.text).join(' ')}</p>}
        </div>
      )}
      {item.prompt && <h2 className="font-display font-extrabold text-[21px] leading-snug [html[lang=hi]_&]:leading-[1.5]" data-testid="prompt">{item.prompt}</h2>}
      {isMcq && (
        <>
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label={l('learning.assess.chooseOne')}>
            {(item.options ?? []).map((o, i) => <Option key={`${item.code}-${i}`} testId={`opt-${i}`} selected={choice === i} onClick={() => { haptic(); setChoice(i); }} title={o} />)}
          </div>
          <Button disabled={choice === null || sending} onClick={() => choice !== null && void send({ choice })} data-testid="answer">{l('learning.common.next')}</Button>
        </>
      )}
      {item.kind === 'read_aloud' && (
        <div className="glass rounded-[22px] p-card" data-testid="read-target">
          <div className="text-[13px] font-bold text-muted mb-1">{l('learning.assess.readAloud')}</div>
          <p className="font-display font-extrabold text-[21px] leading-snug">{item.target}</p>
        </div>
      )}
      {!isMcq && (
        <SpeakPad lang={lang} target={item.kind === 'read_aloud' ? item.target ?? '' : ''} maxMs={item.kind === 'read_aloud' ? 15000 : 45000} busy={sending}
          onUse={(h: Heard) => void send(item.kind === 'read_aloud' ? (h.pron ? { pron: { score: Math.round(h.pron.score), measured: !!h.pron.measured } } : {}) : (h.speech ? { speech: h.speech } : { speech: { words: h.text.split(/\s+/).filter(Boolean).length, speechMs: 0, pauses: 0, durationMs: 0, text: h.text.slice(0, 600) } }))} />
      )}
      {!isMcq && (
        <button onClick={() => void send({})} disabled={sending} className="min-h-[44px] px-3 inline-flex items-center gap-1.5 self-center text-[14px] font-bold text-muted" data-testid="skip-question"><SkipForward size={16} aria-hidden />{l('learning.assess.skipQuestion')}</button>
      )}
      {sending && <p role="status" className="text-[14px] text-muted text-center">{l('learning.assess.sending')}</p>}
      {fail === 'daily' && <Note tone="warn" role="alert">{l('learning.dayx.err.daily')}</Note>}
      {fail && fail !== 'daily' && <Note tone="warn" role="alert" testId="send-fail">{l('learning.assess.sendFail')}</Note>}
    </div>
  );
}
