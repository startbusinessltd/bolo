import { motion } from 'framer-motion';
import { Pause, Phone, Play, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Chip, Screen, Toggle, Wave, goBack, item, spring, stagger } from '@/components/ui';
import { GOALS, companionById } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { outLevel, speak, stopSpeaking } from '@/lib/voice';
import { HeroPhoto, LockBadge } from './parts/ExploreParts';

export default function CompanionProfile() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const c = companionById(id);
  const goals = useStore((s) => s.goals);
  const plan = useStore((s) => s.plan);
  const mainId = useStore((s) => s.companionId);
  const set = useStore((s) => s.set);
  const sessions = useStore((s) => s.sessions);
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

  const chats = sessions.filter((x) => x.companionId === c.id).length;
  const meters = [
    { label: 'Patience', value: c.meters.patience, tone: 'bg-mint' },
    { label: 'Strictness', value: c.meters.strictness, tone: 'bg-rose' },
    { label: 'Humour', value: c.meters.humour, tone: 'bg-amber' },
  ];
  const stats = [
    { value: `${match}%`, label: `match for ${goalLabel}`, tone: 'text-cyan' },
    { value: String(chats), label: chats === 1 ? 'chat together' : 'chats together', tone: 'text-ink' },
    { value: String(c.topics.length), label: 'topics', tone: 'text-amber' },
  ];

  return (
    <Screen pad={false} footer={
      <motion.button type="button" onClick={() => { haptic(); call(); }} className="btn-mint w-full min-h-[58px] rounded-[20px] flex items-center justify-center gap-2.5 font-display font-extrabold text-[17px] mb-[5px]">
        <Phone size={20} fill="currentColor" strokeWidth={0} />Call {c.name}
      </motion.button>
    }>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <HeroPhoto image={c.image} alt={`${c.name}, ${c.role}`} height={360} onBack={() => goBack(navigate)} imgClass="object-[50%_25%]"
          right={c.pro && plan === 'free' ? <LockBadge /> : undefined}>
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display font-extrabold text-[38px] leading-none tracking-tight">{c.name}</h1>
              <p className="text-[15px] font-semibold text-ink/75 mt-1.5">{c.role.replace(/^The /, '')} · {c.tags.slice(0, 2).join(' & ').toLowerCase()}</p>
            </div>
            <motion.button type="button" aria-label={playing ? 'Stop sample' : `Hear ${c.name}'s voice`} title={playing ? 'Stop sample' : `Hear ${c.name}'s voice`} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); void sample(); }}
              className="w-14 h-14 rounded-full grid place-items-center shrink-0 bg-white text-cyan shadow-[0_4px_0_rgb(var(--cyan)/0.25)]">
              {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
            </motion.button>
          </div>
        </HeroPhoto>

        <div className="px-5 space-y-5 mt-3">
          <motion.div variants={item} className="grid grid-cols-3 gap-2.5">
            {stats.map((st) => (
              <div key={st.label} className="glass rounded-[20px] px-2 py-3 flex flex-col items-center text-center">
                <span className={`font-display font-extrabold text-[20px] leading-none tabular-nums ${st.tone}`}>{st.value}</span>
                <span className="text-[12px] text-muted mt-1.5 leading-tight">{st.label}</span>
              </div>
            ))}
          </motion.div>

          <motion.div variants={item} className="space-y-3" aria-label="Teaching style">
            {meters.map((m) => {
              const on = Math.round(m.value / 20);
              return (
                <div key={m.label} className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3" role="img" aria-label={`${m.label} ${m.value} out of 100`}>
                  <span className="text-[14px] font-semibold text-ink/80">{m.label}</span>
                  <span className="flex gap-1.5">{[0, 1, 2, 3, 4].map((k) => <span key={k} className={`flex-1 h-2 rounded-full ${k < on ? m.tone : 'bg-ink/10'}`} />)}</span>
                </div>
              );
            })}
          </motion.div>

          <motion.div variants={item} className={`rounded-[20px] px-4 py-3 min-h-[56px] flex items-center ${playing ? 'bg-cyan/10 border border-cyan/40' : 'bg-ink/5'}`}>
            {playing ? <div className="w-full"><Wave level={outLevel} bars={24} height={32} /></div> : <p className="text-[14px] text-ink/80 leading-snug italic">“{c.intro}”</p>}
          </motion.div>

          <motion.div variants={item}>
            <div className="eyebrow mb-3">Tap a topic to start</div>
            <div className="flex flex-wrap gap-2">
              {c.topics.map((t) => <Chip key={t} onClick={() => call(t)} className="!border-cyan/30 bg-surface font-semibold">{t}</Chip>)}
            </div>
          </motion.div>

          <motion.div variants={item}>
            <div className="glass rounded-[24px] p-4 flex items-center gap-3">
              <span className="w-10 h-10 rounded-full grid place-items-center bg-cyan/10 text-cyan shrink-0"><Star size={18} /></span>
              <span className="flex-1 text-[15px] font-semibold">Make {c.name} my main companion</span>
              <Toggle on={mainId === c.id} onChange={(v) => { if (v) set({ companionId: c.id }); else if (c.id !== 'kai') set({ companionId: 'kai' }); }} label={`Make ${c.name} my main companion`} />
            </div>
          </motion.div>
        </div>
      </motion.div>
    </Screen>
  );
}
