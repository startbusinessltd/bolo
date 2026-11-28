import { motion } from 'framer-motion';
import { Pause, Phone, Play, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button, Card, Chip, PhotoCard, Pill, Screen, Toggle, Wave, item, spring, stagger } from '@/components/ui';
import { GOALS, companionById } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { outLevel, speak, stopSpeaking } from '@/lib/voice';
import { LockBadge, SectionTitle } from './parts/ExploreParts';

export default function CompanionProfile() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const c = companionById(id);
  const goals = useStore((s) => s.goals);
  const plan = useStore((s) => s.plan);
  const mainId = useStore((s) => s.companionId);
  const set = useStore((s) => s.set);
  const [playing, setPlaying] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stopSpeaking(); }; }, []);

  const shared = c.bestFor.filter((g) => goals.includes(g));
  const match = shared.length ? 92 : 74;
  const goalLabel = GOALS.find((g) => g.id === (shared[0] ?? goals[0]))?.label.toLowerCase() ?? 'you';

  const sample = async () => {
    if (playing) { stopSpeaking(); return; }
    setPlaying(true);
    await speak(c.intro, { lang: 'en', voice: c.voice });
    if (mounted.current) setPlaying(false);
  };
  const call = (topic?: string) => { stopSpeaking(); navigate(`/live?companion=${c.id}${topic ? `&topic=${encodeURIComponent(topic)}` : ''}`); };

  const meters = [
    { label: 'Patience', value: c.meters.patience },
    { label: 'Strictness', value: c.meters.strictness },
    { label: 'Humour', value: c.meters.humour },
  ];

  return (
    <Screen back right={c.pro && plan === 'free' ? <LockBadge /> : undefined} footer={<Button icon={<Phone size={18} />} onClick={() => call()}>Call {c.name}</Button>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 space-y-3">
        <motion.div variants={item}>
          <PhotoCard image={c.image} side="cover" minH={300}>
            <div><Pill tone="accent" icon={<Sparkles size={14} />}>{match}% match for {goalLabel}</Pill></div>
            <h1 className="font-display font-extrabold text-[44px] leading-none tracking-tight mt-3">{c.name}</h1>
            <p className="text-muted text-[15px] mt-1.5">{c.role}</p>
          </PhotoCard>
        </motion.div>

        <motion.div variants={item} className="flex flex-wrap gap-2">
          {c.tags.map((t) => <Pill key={t}>{t}</Pill>)}
        </motion.div>

        <motion.div variants={item}>
          <Card className="space-y-4">
            <div className="font-display font-bold text-[16px]">Teaching style</div>
            {meters.map((m) => (
              <div key={m.label}>
                <div className="flex items-baseline justify-between mb-2"><span className="text-[14px] text-muted">{m.label}</span><span className="font-display font-extrabold text-[18px] tabular-nums">{m.value}</span></div>
                <Bar value={m.value} className="!h-2.5" />
              </div>
            ))}
          </Card>
        </motion.div>

        <motion.div variants={item} className="pt-3">
          <SectionTitle>Talks about</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {c.topics.map((t) => <Chip key={t} onClick={() => call(t)}>{t}</Chip>)}
          </div>
        </motion.div>

        <motion.div variants={item} className="pt-3">
          <SectionTitle>Voice sample</SectionTitle>
          <Card glow={playing} className="flex items-center gap-3 !p-3">
            <motion.button type="button" aria-label={playing ? 'Stop sample' : 'Play voice sample'} title={playing ? 'Stop sample' : 'Play voice sample'} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); void sample(); }}
              className="w-12 h-12 rounded-full grid place-items-center shrink-0 bg-cyan/15 text-cyan border border-cyan/60">
              {playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
            </motion.button>
            <div className="flex-1 min-w-0 min-h-[40px] flex items-center">
              {playing ? <div className="w-full"><Wave level={outLevel} bars={24} height={36} /></div> : <p className="text-[14px] text-ink/85 leading-snug">“{c.intro}”</p>}
            </div>
          </Card>
        </motion.div>

        <motion.div variants={item}>
          <Card className="flex items-center gap-3">
            <span className="flex-1 text-[15px] font-medium">Make {c.name} my main companion</span>
            <Toggle on={mainId === c.id} onChange={(v) => { if (v) set({ companionId: c.id }); else if (c.id !== 'kai') set({ companionId: 'kai' }); }} label={`Make ${c.name} my main companion`} />
          </Card>
        </motion.div>
      </motion.div>
    </Screen>
  );
}
