import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AudioLines, Brain, Lock, Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Img, Screen, item, stagger } from '@/components/ui';
import { HERO } from '@/lib/data';
import { haptic } from '@/lib/store';
import { ensureMic } from '@/lib/voice';
import { MIC_BLOCKED_HELP } from '@/native';
import { Heading, StepBar } from './parts/OnboardParts';

const PROMISES = [
  { Icon: AudioLines, title: 'Noise filtered on your phone', sub: 'Background sound is cleaned up before anything is sent', tile: 'bg-cyan/10 text-cyan' },
  { Icon: Lock, title: 'Audio is not stored', sub: 'Processed live, then discarded', tile: 'bg-mint/15 text-mint' },
  { Icon: Brain, title: 'You control the memory', sub: 'See, edit or delete what Bolo remembers', tile: 'bg-amber/15 text-amber' },
];

/** Three small bars that bob like a voice level (still when reduced motion is on). */
function TalkBars() {
  const reduce = useReducedMotion();
  return (
    <span className="flex items-center gap-[3px] h-[22px]" aria-hidden>
      {[12, 22, 16].map((h, i) => (
        <motion.span key={i} className="w-1 rounded-full bg-mint" style={{ height: h, originY: 0.5 }}
          animate={reduce ? undefined : { scaleY: [0.35, 1, 0.35] }} transition={{ duration: 1, repeat: Infinity, ease: 'easeInOut', delay: i * 0.15 }} />
      ))}
    </span>
  );
}

export default function Permission() {
  const navigate = useNavigate();
  const [state, setState] = useState<'idle' | 'asking' | 'denied'>('idle');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const enable = async () => {
    if (state === 'asking') return;
    setState('asking');
    const ok = await ensureMic();
    if (!alive.current) return;
    if (ok) { haptic(20); navigate('/assessment'); } else setState('denied');
  };

  return (
    <Screen back
      footer={
        <div className="flex flex-col gap-1">
          <Button disabled={state === 'asking'} icon={state === 'denied' ? <MicOff size={20} /> : <Mic size={20} />} onClick={() => void enable()}>{state === 'asking' ? 'Waiting for permission…' : state === 'denied' ? 'Try again' : 'Turn on microphone'}</Button>
          <button onClick={() => { haptic(); navigate('/assessment'); }} className="min-h-[48px] text-[15px] font-display font-bold text-cyan">
            {state === 'denied' ? 'Continue in tap mode' : 'Not now — use tap mode'}
          </button>
        </div>
      }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar step={3} />

        <motion.div variants={item} className="relative h-[250px] rounded-xl3 overflow-hidden bg-surface2 shadow-[var(--card-shadow)]">
          <Img src={HERO.mic} alt="A person with earbuds speaking on a call" className="absolute inset-0 w-full h-full object-cover" />
          <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgb(8 14 32 / 0) 45%, rgb(8 14 32 / 0.8) 100%)' }} />
          <div className="absolute left-3.5 right-3.5 bottom-3.5 flex items-center gap-3 px-3 py-2.5 rounded-[18px] bg-black/55 backdrop-blur-sm text-white">
            <span className={`shrink-0 w-10 h-10 rounded-full grid place-items-center ${state === 'denied' ? 'bg-rose' : 'grad-btn'}`}>{state === 'denied' ? <MicOff size={20} /> : <Mic size={20} strokeWidth={2.4} />}</span>
            <span className="flex-1 min-w-0 text-[14px] font-bold">“I want to sound confident at work.”</span>
            <TalkBars />
          </div>
        </motion.div>

        <Heading lead="Before we ask for the mic, our promise:" className="mt-5 mb-4">Your <em>voice</em> is how you learn</Heading>

        <motion.div variants={item} className="flex flex-col gap-2">
          {PROMISES.map(({ Icon, title, sub, tile }) => (
            <div key={title} className="glass rounded-[20px] flex items-center gap-3.5 px-3.5 py-3">
              <span className={`shrink-0 w-10 h-10 rounded-[13px] grid place-items-center ${tile}`}><Icon size={20} strokeWidth={2.3} /></span>
              <div className="min-w-0">
                <div className="font-display font-extrabold text-[15px] text-ink">{title}</div>
                <div className="text-[13px] leading-snug text-muted">{sub}</div>
              </div>
            </div>
          ))}
        </motion.div>

        <AnimatePresence>
          {state === 'denied' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="alert" className="mt-3 rounded-[20px] p-4 bg-rose/10 border border-rose/40">
              <div className="flex items-center gap-2 font-display font-bold text-rose"><MicOff size={18} />Microphone is blocked</div>
              <p className="text-[14px] text-ink/85 mt-2">{MIC_BLOCKED_HELP} You can also continue in tap mode.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </Screen>
  );
}
