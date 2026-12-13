// Questions about the selected object of the photo on screen: by voice or typing. The conversation lives only in the result screen; the server
// gets the photo, the last turns and the question each time and keeps none of it.
import { Loader2, Mic, Send, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, Sheet } from '@/components/ui';
import { api } from '@/lib/api';
import { ensureMic, listenOnce, speak, stopListening } from '@/lib/voice';
import { askPhoto, askProblemOf, type AskTurn, type Pause, type Refusal, type VisionObject } from '@/lib/vision/api';
import { useVT } from '@/lib/vision/text';
import type { VisionKey } from '@/locales/vision';

interface Props {
  open: boolean; onClose: () => void; object: VisionObject; jpeg: Blob; learn: string; explain: string;
  turns: AskTurn[]; onTurns: (turns: AskTurn[]) => void; left: number | null; onLeft: (n: number) => void; onBlocked: (why: Refusal, paused?: Pause) => void;
}

export default function AskSheet({ open, onClose, object, jpeg, learn, explain, turns, onTurns, left, onLeft, onBlocked }: Props) {
  const v = useVT();
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState('');
  const [error, setError] = useState<VisionKey | ''>('');
  const [mic, setMic] = useState<'idle' | 'listening' | 'thinking'>('idle');
  const [next, setNext] = useState<string[]>([]);
  const busy = useRef(false);
  const alive = useRef(true);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); }; }, []);
  useEffect(() => { if (!open) stopListening(false); }, [open]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [turns.length, waiting, error]);

  const ask = async (question: string) => {
    const q = question.trim().slice(0, 300);
    if (!q || busy.current) return;
    busy.current = true; setError(''); setText(''); setNext([]); setWaiting(q);
    try {
      const r = await askPhoto(jpeg, { object: object.name, question: q, history: turns, lang: learn, explain });
      if (!alive.current) return;
      if (r.refused) { onBlocked(r.refused, r.paused); return; }
      onTurns([...turns, { role: 'you', text: q }, { role: 'bolo', text: r.reply || '', explainLine: r.explainLine, say: r.say }]);
      setNext(r.suggestions || []);
      if (typeof r.left === 'number') onLeft(r.left);
    } catch (e) {
      if (!alive.current) return;
      setText(q);                                              // not lost: the learner can send it again
      setError(`vision.ask.err.${askProblemOf(e)}` as VisionKey);
    } finally { busy.current = false; if (alive.current) setWaiting(''); }
  };

  const talk = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic !== 'idle' || busy.current) return;
    setError('');
    if (!(await ensureMic())) { setError('vision.describe.noMic'); return; }
    setMic('listening');
    const r = await listenOnce({ noSpeechMs: 6000, endSilenceMs: 1200, maxMs: 20000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('idle'); if (r.reason !== 'cancel') setError('vision.describe.noCatch'); return; }
    setMic('thinking');
    const heard = (await api.stt(r.blob, 'auto')).trim();       // the question may be in either language
    if (!alive.current) return;
    setMic('idle');
    if (heard.length < 2) { setError('vision.describe.noCatch'); return; }
    void ask(heard);
  };

  const chips = turns.length ? next : [v('vision.ask.q1'), v('vision.ask.q2'), v('vision.ask.q3')];
  const none = left === 0;
  return (
    <Sheet open={open} onClose={onClose} title={v('vision.ask.title', { word: object.name })}>
      <div className="space-y-3 pb-1" data-vision="ask">
        <div className="space-y-2" aria-live="polite">
          {turns.map((t, i) => t.role === 'you'
            ? <p key={i} className="ml-8 rounded-2xl bg-cyan/15 px-3.5 py-2.5 text-[14.5px]">{t.text}</p>
            : (
              <div key={i} className="mr-6 rounded-2xl bg-ink/5 hairline px-3.5 py-2.5 space-y-1.5" data-vision="reply">
                <div className="flex items-start gap-2">
                  <p className="flex-1 text-[15px] leading-snug">{t.text}</p>
                  <button type="button" aria-label={v('vision.ask.hear')} onClick={() => void speak(t.text, { lang: learn })} className="w-11 h-11 rounded-full grid place-items-center bg-cyan/10 text-cyan shrink-0"><Volume2 size={18} /></button>
                </div>
                {t.explainLine && <p className="text-[13px] text-muted">{t.explainLine}</p>}
                {t.say && <button type="button" onClick={() => void speak(t.say || '', { lang: learn })} className="min-h-[44px] w-full text-left text-[13.5px] flex items-center gap-2"><Volume2 size={15} className="text-cyan shrink-0" /><span><span className="text-muted font-semibold">{v('vision.ask.say')}: </span>{t.say}</span></button>}
              </div>
            ))}
          {waiting && <><p className="ml-8 rounded-2xl bg-cyan/15 px-3.5 py-2.5 text-[14.5px]">{waiting}</p><p className="flex items-center gap-2 text-[13px] text-muted" role="status"><Loader2 size={16} className="animate-spin" />{v('vision.ask.thinking')}</p></>}
        </div>
        {error && <p className="text-[13.5px] text-amber" role="alert">{v(error)}</p>}
        {!waiting && !none && !!chips.length && <div className="flex flex-wrap gap-2">{chips.map((c) => <Chip key={c} onClick={() => void ask(c)}>{c}</Chip>)}</div>}
        <Button icon={mic === 'listening' ? <Square size={18} /> : <Mic size={18} />} disabled={mic === 'thinking' || !!waiting || none} onClick={() => void talk()} data-vision="ask-mic">{mic === 'listening' ? v('vision.describe.stop') : v('vision.ask.mic')}</Button>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
          <input value={text} onChange={(e) => setText(e.target.value.slice(0, 300))} placeholder={v('vision.ask.placeholder')} aria-label={v('vision.ask.placeholder')} data-vision="ask-input"
            className="flex-1 min-w-0 min-h-[48px] rounded-2xl bg-ink/5 hairline px-3.5 text-[15px] outline-none focus:border-cyan/60" />
          <button type="submit" aria-label={v('vision.ask.send')} disabled={!text.trim() || !!waiting || none} data-vision="ask-send" className="w-12 h-12 rounded-2xl grid place-items-center bg-cyan/15 text-cyan disabled:opacity-40"><Send size={18} /></button>
        </form>
        {left !== null && <p className="text-[12px] text-muted text-center" data-vision="ask-left">{none ? v('vision.ask.err.limit') : v('vision.ask.left', { n: left })}</p>}
        <div ref={end} />
      </div>
    </Sheet>
  );
}
