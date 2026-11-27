// Explain sheet: a grammar/usage explanation in the learner's native language, with audio and a one-line speaking check.
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Mic, RotateCcw, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, IconButton, Sheet, Skeleton, Wave, spring } from '@/components/ui';
import { api, type Explain } from '@/lib/api';
import { companionById, langByCode } from '@/lib/data';
import { haptic, useStore, type Correction } from '@/lib/store';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';

/** Font stack that renders Devanagari and other native scripts cleanly. */
export const NATIVE_FONT = { fontFamily: "'Noto Sans Devanagari', Inter, sans-serif" } as const;

const MITHI_LANGS = ['hi', 'en', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'];

/** Lower-case, strip punctuation, collapse spaces. */
export const normalizeSpeech = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Loose match: transcript contains the target, or most of its words. */
export function looselyMatches(heard: string, target: string): boolean {
  const h = normalizeSpeech(heard), t = normalizeSpeech(target);
  if (!h || !t) return false;
  if (h.includes(t)) return true;
  const words = t.split(' ');
  const have = new Set(h.split(' '));
  return words.filter((w) => have.has(w)).length / words.length >= 0.7;
}

export interface ExplainSheetProps { open: boolean; onClose: () => void; correction?: Correction | null; lastTutor?: string; lastUser?: string; }

type CheckState = 'idle' | 'listening' | 'checking' | 'ok' | 'almost' | 'nomic';

export function ExplainSheet({ open, onClose, correction, lastTutor, lastUser }: ExplainSheetProps) {
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const voice = companionById(useStore((s) => s.companionId)).voice;
  const [data, setData] = useState<Explain | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [check, setCheck] = useState<CheckState>('idle');
  const [heard, setHeard] = useState('');
  const [attempt, setAttempt] = useState(0);
  const req = useRef(0);
  const args = useRef({ correction, lastTutor, lastUser }); args.current = { correction, lastTutor, lastUser };

  useEffect(() => {
    if (!open) return;
    const id = ++req.current;
    const a = args.current;
    setData(null); setFailed(false); setLoading(true); setCheck('idle'); setHeard('');
    api.explain({ correction: a.correction ?? null, lastUser: a.lastUser, lastTutor: a.lastTutor })
      .then((r) => { if (id !== req.current) return; if (r && r.rule) setData({ ...r, examples: Array.isArray(r.examples) ? r.examples.filter(Boolean) : [] }); else throw new Error('empty'); })
      .catch(() => {
        if (id !== req.current) return;
        // Graceful fallback: the correction itself is already a small explanation.
        if (a.correction) setData({ title: 'Quick fix', rule: a.correction.note || `Say: ${a.correction.right}`, examples: [a.correction.right], tryThis: a.correction.right });
        else setFailed(true);
      })
      .finally(() => { if (id === req.current) setLoading(false); });
    return () => { req.current++; };
  }, [open, attempt]);

  // Stop audio if the host screen goes away while the sheet is open.
  const openRef = useRef(open); openRef.current = open;
  useEffect(() => () => { if (openRef.current) { stopSpeaking(); stopListening(false); } }, []);

  const close = () => { req.current++; stopSpeaking(); stopListening(false); onClose(); };

  const playRule = () => { if (data) void speak(data.rule, MITHI_LANGS.includes(explainLang) ? { lang: explainLang, voice: 'vaidehi' } : { lang: explainLang }); };
  const playExample = (t: string) => void speak(t, { lang: learnLang, voice });

  const sayIt = async () => {
    if (!data?.tryThis) return;
    if (check === 'listening') { stopListening(true); return; }
    if (check === 'checking') return;
    stopSpeaking();
    if (!(await ensureMic())) { setCheck('nomic'); return; }
    setCheck('listening'); setHeard('');
    const r = await listenOnce({ noSpeechMs: 6000, maxMs: 12000 });
    if (!openRef.current) return;
    if (!r.blob) { setCheck(r.reason === 'cancel' ? 'idle' : 'almost'); return; }
    setCheck('checking');
    const text = await api.stt(r.blob, learnLang, data.tryThis);
    if (!openRef.current) return;
    setHeard(text);
    if (looselyMatches(text, data.tryThis)) { haptic([12, 40, 12]); setCheck('ok'); } else setCheck('almost');
  };

  return (
    <Sheet open={open} onClose={close} title={`Explained in ${langByCode(explainLang).native}`}>
      {loading && (
        <div className="space-y-3 pb-2" aria-busy="true" aria-label="Loading explanation">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {!loading && failed && (
        <div className="py-6 text-center space-y-4">
          <p className="text-muted">Could not load the explanation right now.</p>
          <Chip icon={<RotateCcw size={16} />} onClick={() => setAttempt((n) => n + 1)}>Try again</Chip>
        </div>
      )}

      {!loading && data && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-4">
          <div className="flex items-start gap-3">
            <h2 className="flex-1 font-display font-extrabold text-[22px] leading-tight tracking-tight" style={NATIVE_FONT}>{data.title}</h2>
            <IconButton label="Listen to the explanation" onClick={playRule}><Volume2 size={20} /></IconButton>
          </div>
          <p className="text-[15px] leading-relaxed text-ink/90" style={NATIVE_FONT}>{data.rule}</p>

          {data.examples.length > 0 && (
            <div className="space-y-2">
              <div className="text-[13px] font-semibold text-muted">Examples</div>
              {data.examples.slice(0, 4).map((ex, i) => (
                <div key={i} className="hairline bg-surface2 rounded-[20px] pl-4 pr-2 py-2 flex items-center gap-3">
                  <span className="flex-1 text-[15px] font-medium" style={NATIVE_FONT}>{ex}</span>
                  <IconButton label={`Play example ${i + 1}`} onClick={() => playExample(ex)}><Volume2 size={18} /></IconButton>
                </div>
              ))}
            </div>
          )}

          {data.tryThis && (
            <div className={`rounded-[24px] p-3 pl-4 flex items-center gap-3 border bg-surface2 transition-colors ${check === 'ok' ? 'border-mint/60' : 'border-cyan/60'}`}>
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-semibold text-cyan">Say it once</div>
                <div className="text-[16px] font-bold mt-0.5" style={NATIVE_FONT}>{data.tryThis}</div>
                <div className="min-h-[20px] mt-1 text-[13px]" aria-live="polite">
                  <AnimatePresence mode="wait">
                    {check === 'listening' && <motion.div key="l" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex justify-start"><Wave bars={16} height={20} color="rgb(var(--mint))" /></motion.div>}
                    {check === 'checking' && <motion.span key="c" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-muted">Checking…</motion.span>}
                    {check === 'ok' && <motion.span key="o" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-mint font-medium">Perfect — you said it.</motion.span>}
                    {check === 'almost' && <motion.span key="a" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-amber">{heard ? `Almost — heard “${heard}”` : 'Almost — try once more'}</motion.span>}
                    {check === 'nomic' && <motion.span key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-amber">Mic is off — listen and repeat aloud.</motion.span>}
                  </AnimatePresence>
                </div>
              </div>
              <motion.button aria-label={check === 'listening' ? 'Stop recording' : 'Say it now'} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); void sayIt(); }}
                className={`w-14 h-14 rounded-full grid place-items-center shrink-0 ${check === 'ok' || check === 'listening' ? 'bg-mint/15 text-mint border border-mint/60' : 'grad-btn'}`}>
                {check === 'ok' ? <Check size={24} strokeWidth={2.6} /> : <Mic size={22} />}
              </motion.button>
            </div>
          )}
        </motion.div>
      )}

      <Button className="mt-5" onClick={close}>Got it — continue</Button>
    </Sheet>
  );
}

export default ExplainSheet;
