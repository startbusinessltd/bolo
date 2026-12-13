import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AudioLines, Brain, Lock, Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '@/lib/store';
import { Aurora, Button, Img, Screen, item, stagger } from '@/components/ui';
import { HERO } from '@/lib/data';
import { haptic } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';
import { ensureMic } from '@/lib/voice';
import { IS_APP } from '@/native';
import { Heading, StepBar } from './parts/OnboardParts';

const PROMISES: { Icon: typeof AudioLines; title: Key; sub: Key; tile: string }[] = [
  { Icon: AudioLines, title: 'permission.p1.title', sub: 'permission.p1.sub', tile: 'bg-cyan/10 text-cyan' },
  { Icon: Lock, title: 'permission.p2.title', sub: 'permission.p2.sub', tile: 'bg-mint/15 text-mint' },
  { Icon: Brain, title: 'permission.p3.title', sub: 'permission.p3.sub', tile: 'bg-amber/15 text-amber' },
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
  const t = useT();
  const [state, setState] = useState<'idle' | 'asking' | 'denied'>('idle');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Phase 2: the microphone is the last setup question. The learner is set up now and goes straight into a first talk
  // with Kai; Home comes after it. Everything else is asked later, when it is first needed.
  const finish = () => { useStore.getState().set({ onboarded: true }); navigate('/live', { replace: true }); };
  const enable = async () => {
    if (state === 'asking') return;
    setState('asking');
    const ok = await ensureMic();
    if (!alive.current) return;
    if (ok) { haptic(20); finish(); } else setState('denied');
  };

  return (
    <Screen back
      footer={
        <div className="flex flex-col gap-1">
          <Button disabled={state === 'asking'} icon={state === 'denied' ? <MicOff size={20} /> : <Mic size={20} />} onClick={() => void enable()}>{state === 'asking' ? t('permission.waiting') : state === 'denied' ? t('permission.retry') : t('permission.turnOn')}</Button>
          <button onClick={() => { haptic(); finish(); }} className="min-h-[48px] text-[15px] font-display font-bold text-cyan">
            {state === 'denied' ? t('permission.tapModeDenied') : t('permission.tapMode')}
          </button>
        </div>
      }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar step={3} />

        <motion.div variants={item} className="relative h-[250px] rounded-xl3 overflow-hidden bg-surface2 shadow-[var(--card-shadow)]">
          <Img src={HERO.mic} alt={t('permission.alt')} className="absolute inset-0 w-full h-full object-cover" />
          <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgb(8 14 32 / 0) 45%, rgb(8 14 32 / 0.8) 100%)' }} />
          <div className="absolute left-3.5 right-3.5 bottom-3.5 flex items-center gap-3 px-3 py-2.5 rounded-[18px] bg-black/55 backdrop-blur-sm text-white">
            <span className={`shrink-0 w-10 h-10 rounded-full grid place-items-center ${state === 'denied' ? 'bg-rose' : 'grad-btn'}`}>{state === 'denied' ? <MicOff size={20} /> : <Mic size={20} strokeWidth={2.4} />}</span>
            <span className="flex-1 min-w-0 text-[14px] font-bold">“I want to sound confident at work.”</span>{/* i18n-ok: sample sentence in the language being learned */}
            <TalkBars />
          </div>
        </motion.div>

        <Heading lead={t('permission.lead')} className="mt-5 mb-4">{t.rich('permission.title')}</Heading>

        <motion.div variants={item} className="flex flex-col gap-2">
          {PROMISES.map(({ Icon, title, sub, tile }) => (
            <div key={title} className="glass rounded-[20px] flex items-center gap-3.5 px-3.5 py-3">
              <span className={`shrink-0 w-10 h-10 rounded-[13px] grid place-items-center ${tile}`}><Icon size={20} strokeWidth={2.3} /></span>
              <div className="min-w-0">
                <div className="font-display font-extrabold text-[15px] text-ink [html[lang=hi]_&]:leading-snug">{t(title)}</div>
                <div className="text-[13px] leading-snug text-muted [html[lang=hi]_&]:leading-normal">{t(sub)}</div>
              </div>
            </div>
          ))}
        </motion.div>

        <AnimatePresence>
          {state === 'denied' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="alert" className="mt-3 rounded-[20px] p-4 bg-rose/10 border border-rose/40">
              <div className="flex items-center gap-2 font-display font-bold text-rose"><MicOff size={18} />{t('permission.blocked')}</div>
              <p className="text-[14px] text-ink/85 mt-2">{t(IS_APP ? 'permission.helpApp' : 'permission.helpWeb')} {t('permission.alsoTap')}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </Screen>
  );
}
