// Say a study sentence (or the word) aloud and see what was heard: with the speech service's word sureness, each word is marked clear,
// unclear or missed (the same marks as the Quiz). Nothing is graded from the photo; the audio is handled like any other speech in Bolo.
import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PronWords } from '@/components/PronWords';
import { Button } from '@/components/ui';
import { ApiError, api, type PronResult } from '@/lib/api';
import { ensureMic, listenOnce, speak, stopListening } from '@/lib/voice';
import { useVT } from '@/lib/vision/text';
import type { VisionKey } from '@/locales/vision';

export default function SayIt({ target, learn }: { target: string; learn: string }) {
  const v = useVT();
  const [mic, setMic] = useState<'idle' | 'listening' | 'thinking'>('idle');
  const [heard, setHeard] = useState('');
  const [pron, setPron] = useState<PronResult | null>(null);
  const [problem, setProblem] = useState<VisionKey | ''>('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); }; }, []);

  const talk = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic !== 'idle') return;
    setProblem(''); setHeard(''); setPron(null);
    if (!(await ensureMic())) { setProblem('vision.describe.noMic'); return; }
    setMic('listening');
    const r = await listenOnce({ noSpeechMs: 6000, endSilenceMs: 1200, maxMs: 15000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('idle'); if (r.reason !== 'cancel') setProblem('vision.describe.noCatch'); return; }
    setMic('thinking');
    try {
      const s = await api.sttScored(r.blob, learn, target);
      if (!alive.current) return;
      if (!s.text.trim()) setProblem('vision.describe.noCatch');
      else { setHeard(s.text.trim()); setPron(s.pron?.measured && s.pron.words.length ? s.pron : null); }
    } catch (e) {
      if (alive.current) setProblem(e instanceof ApiError && e.status === 429 ? 'vision.say.limit' : 'vision.say.failed');
    } finally { if (alive.current) setMic('idle'); }
  };

  return (
    <div className="space-y-2.5" data-vision="say">
      <Button variant="soft" className="!min-h-[48px] !text-[14px]" icon={mic === 'listening' ? <Square size={16} /> : <Mic size={16} />} disabled={mic === 'thinking'} onClick={() => void talk()} data-vision="say-mic">
        {mic === 'listening' ? v('vision.describe.stop') : mic === 'thinking' ? v('vision.say.checking') : heard ? v('vision.say.again') : v('vision.say.start')}
      </Button>
      {pron && <PronWords words={pron.words} labels={{ clear: v('vision.say.clear'), unclear: v('vision.say.unclear'), missed: v('vision.say.missed') }} onPlay={(w) => void speak(w, { lang: learn, rate: 0.85 })} />}
      {heard && <p className="text-[13.5px] text-muted" role="status" data-vision="say-heard">{v('vision.describe.heard', { text: heard })}</p>}
      {problem && <p className="text-[13.5px] text-amber" role="alert">{v(problem)}</p>}
    </div>
  );
}
