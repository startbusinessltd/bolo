import { AnimatePresence, motion } from 'framer-motion';
import { Brain, Mic, MicOff, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Card, IconBadge, PhotoCard, Screen, item, stagger } from '@/components/ui';
import { HERO } from '@/lib/data';
import { haptic } from '@/lib/store';
import { ensureMic } from '@/lib/voice';
import { Heading, StepBar } from './parts/OnboardParts';

const PROMISES = [
  { Icon: ShieldCheck, text: 'Noise is filtered on your phone' },
  { Icon: Trash2, text: 'Audio is not stored' },
  { Icon: Brain, text: 'You control what Bolo remembers' },
];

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
          <Button disabled={state === 'asking'} icon={<Mic size={20} />} onClick={() => void enable()}>{state === 'asking' ? 'Waiting for permission…' : state === 'denied' ? 'Try again' : 'Enable microphone'}</Button>
          {state === 'denied' && (
            <motion.button initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => { haptic(); navigate('/assessment'); }} className="min-h-[48px] text-[14px] text-muted underline underline-offset-4 decoration-ink/20">
              Continue in tap mode
            </motion.button>
          )}
        </div>
      }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar value={75} step={3} />
        <Heading lead="Bolo listens only while you talk">Your <em>voice</em></Heading>

        <motion.div variants={item}>
          <PhotoCard image={HERO.mic} side="cover" minH={220}>
            <IconBadge size={48}>{state === 'denied' ? <MicOff size={22} /> : <Mic size={22} />}</IconBadge>
            <h2 className="font-display font-extrabold text-[22px] leading-tight tracking-tight text-ink mt-3">Your voice stays yours</h2>
            <p className="text-muted text-[14px] mt-1">Turn on the microphone to start talking.</p>
          </PhotoCard>
        </motion.div>

        <Card variants={item} className="flex flex-col gap-4 mt-3">
          {PROMISES.map(({ Icon, text }) => (
            <div key={text} className="flex items-center gap-3">
              <IconBadge tone="soft"><Icon size={18} /></IconBadge>
              <span className="text-[15px] text-ink">{text}</span>
            </div>
          ))}
        </Card>

        <AnimatePresence>
          {state === 'denied' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="alert" className="mt-3 rounded-xl3 p-4 bg-rose/10 border border-rose/40">
              <div className="flex items-center gap-2 font-display font-bold text-rose"><MicOff size={18} />Microphone is blocked</div>
              <p className="text-[14px] text-ink/85 mt-2">Tap the lock icon in your browser’s address bar, set Microphone to Allow, then try again.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </Screen>
  );
}
