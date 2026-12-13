// Explain sheet: a grammar/usage explanation in the learner's native language, with audio and a one-line speaking check.
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Mic, Play, RotateCcw, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, IconButton, Sheet, Skeleton, Wave, spring } from '@/components/ui';
import { api, type Explain } from '@/lib/api';
import { companionById } from '@/lib/data';
import { useLangName } from '@/lib/dataText';
import { haptic, useStore, type Correction } from '@/lib/store';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { t as tNow, useT } from '@/lib/i18n';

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
  const tl = useT();
  const ln = useLangName();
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
        if (a.correction) setData({ title: tNow('explain.quickFix'), rule: a.correction.note || tNow('explain.say', { text: a.correction.right }), examples: [a.correction.right], tryThis: a.correction.right });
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
    <Sheet open={open} onClose={close} title={tl('explain.title', { lang: ln(explainLang) })}>
      {/* the fix being explained, big and clear */}
      {correction && correction.right && (
        <div className="grad-btn rounded-[22px] px-4 py-4 mb-4 flex items-center justify-center gap-3 flex-wrap text-center" style={NATIVE_FONT}>
          {correction.wrong && <span className="font-display font-extrabold text-[26px] leading-tight line-through decoration-2 text-white/60">{correction.wrong}</span>}
          {correction.wrong && <ArrowRight size={26} strokeWidth={2.4} className="text-white/70 shrink-0" aria-hidden />}
          <span className="font-display font-extrabold text-[26px] leading-tight text-white">{correction.right}</span>
        </div>
      )}

      {loading && (
        <div className="space-y-3 pb-2" aria-busy="true" aria-label={tl('explain.loading')}>
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-14 w-full !rounded-[18px]" />
          <Skeleton className="h-14 w-full !rounded-[18px]" />
        </div>
      )}

      {!loading && failed && (
        <div className="py-6 text-center space-y-4">
          <p className="text-muted">{tl('explain.failed')}</p>
          <Chip icon={<RotateCcw size={16} />} onClick={() => setAttempt((n) => n + 1)}>{tl('explain.tryAgain')}</Chip>
        </div>
      )}

      {!loading && data && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-3.5">
          <div className="flex items-start gap-3">
            <h2 className="flex-1 font-display font-extrabold text-[22px] leading-tight tracking-tight" style={NATIVE_FONT}>{data.title}</h2>
            <IconButton label={tl('explain.listen')} onClick={playRule} className="!bg-cyan/10 !text-cyan !border-transparent"><Volume2 size={20} /></IconButton>
          </div>
          <p className="text-[16px] leading-[1.7] text-ink/90" style={NATIVE_FONT}>{data.rule}</p>

          {data.examples.length > 0 && (
            <div className="space-y-2">
              {data.examples.slice(0, 4).map((ex, i) => (
                <div key={i} className="bg-violet/10 rounded-[18px] pl-2.5 pr-3 py-2.5 flex items-center gap-3">
                  <motion.button whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); playExample(ex); }} aria-label={tl('explain.playExample', { n: i + 1 })} title={tl('explain.playExample', { n: i + 1 })}
                    className="btn-mango !shadow-none w-11 h-11 rounded-full grid place-items-center shrink-0"><Play size={15} fill="currentColor" /></motion.button>
                  <span className="flex-1 text-[15px] font-bold leading-snug" style={NATIVE_FONT}>{ex}</span>
                </div>
              ))}
            </div>
          )}

          {data.tryThis && (
            <div className={`rounded-[20px] p-3 flex items-center gap-3.5 border-[1.5px] border-dashed transition-colors ${check === 'ok' ? 'border-mint/60 bg-mint/10' : 'border-cyan/50 bg-cyan/5'}`}>
              <motion.button aria-label={check === 'listening' ? tl('explain.stop') : tl('explain.sayNow')} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); void sayIt(); }}
                className={`w-12 h-12 rounded-full grid place-items-center shrink-0 ${check === 'ok' || check === 'listening' ? 'bg-mint/15 text-mint border border-mint/60' : 'grad-btn'}`}>
                {check === 'ok' ? <Check size={22} strokeWidth={2.6} /> : <Mic size={21} />}
              </motion.button>
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[15px]">{tl('explain.lockIn')}</div>
                <div className="text-[13px] text-muted mt-0.5" style={NATIVE_FONT}>“{data.tryThis}”</div>
                <div className="min-h-[20px] mt-1 text-[13px]" aria-live="polite">
                  <AnimatePresence mode="wait">
                    {check === 'listening' && <motion.div key="l" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex justify-start"><Wave bars={16} height={20} color="rgb(var(--mint))" /></motion.div>}
                    {check === 'checking' && <motion.span key="c" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-muted">{tl('explain.checking')}</motion.span>}
                    {check === 'ok' && <motion.span key="o" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-mint font-medium">{tl('explain.ok')}</motion.span>}
                    {check === 'almost' && <motion.span key="a" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-amber">{heard ? tl('explain.almostHeard', { text: heard }) : tl('explain.almost')}</motion.span>}
                    {check === 'nomic' && <motion.span key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-amber">{tl('explain.noMic')}</motion.span>}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}

      <Button className="mt-5" onClick={close}>{tl('explain.back')}</Button>
    </Sheet>
  );
}

export default ExplainSheet;
