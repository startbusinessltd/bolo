import { motion } from 'framer-motion';
import { DoorOpen, MapPin, User } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card, IconBadge, PhotoCard, Pill, Screen, Segmented, item, stagger } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { companionById, scenarioById } from '@/lib/data';
import { useStore } from '@/lib/store';
import { Caption, LockBadge, NumDot, SectionTitle } from './parts/ExploreParts';

type Difficulty = 'easy' | 'normal' | 'hard';
type Mood = 'friendly' | 'formal' | 'tough';

export default function ScenarioBrief() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const s = scenarioById(id);
  const companion = companionById(s.companionId);
  const plan = useStore((st) => st.plan);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [mood, setMood] = useState<Mood>('friendly');

  const enter = () => navigate(`/live?mode=scenario&scenario=${s.id}&companion=${s.companionId}&difficulty=${difficulty}&mood=${mood}`);

  return (
    <Screen back right={s.pro && plan === 'free' ? <LockBadge /> : undefined} footer={<Button icon={<DoorOpen size={18} />} onClick={enter}>Enter scene</Button>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 space-y-3">
        <motion.div variants={item}>
          <PhotoCard image={s.image} side="cover" minH={220}>
            <div className="flex items-center gap-2"><Pill tone="solid">{s.level}</Pill><Pill>{s.minutes} min</Pill></div>
            <h1 className="font-display font-extrabold text-[32px] leading-[1.05] tracking-tight mt-3">{s.title}</h1>
            <span className="text-[14px] text-muted mt-1.5 flex items-center gap-1.5"><MapPin size={14} className="text-cyan" />{s.place}</span>
          </PhotoCard>
        </motion.div>

        <motion.div variants={item} className="grid grid-cols-2 gap-3">
          <Card className="!p-3.5">
            <div className="flex items-center gap-2.5"><IconBadge tone="soft"><User size={18} /></IconBadge><Caption>You</Caption></div>
            <p className="text-[14px] font-semibold mt-3 leading-snug">{s.you}</p>
          </Card>
          <Card className="!p-3.5">
            <div className="flex items-center gap-2.5"><MiniOrb size={40} image={companion.image}>{companion.name[0]}</MiniOrb><Caption>AI · {companion.name}</Caption></div>
            <p className="text-[14px] font-semibold mt-3 leading-snug">{s.ai}</p>
          </Card>
        </motion.div>

        <motion.div variants={item}>
          <Card className="space-y-3.5">
            <div className="font-display font-bold text-[16px]">Your mission</div>
            {s.missions.map((m, i) => (
              <div key={m} className="flex items-center gap-3"><NumDot n={i + 1} /><span className="text-[15px] leading-snug">{m}</span></div>
            ))}
          </Card>
        </motion.div>

        <motion.div variants={item} className="pt-3">
          <SectionTitle>Difficulty</SectionTitle>
          <Segmented<Difficulty> id="scn-difficulty" value={difficulty} onChange={setDifficulty} options={[{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }]} />
        </motion.div>

        <motion.div variants={item} className="pt-3">
          <SectionTitle>Mood</SectionTitle>
          <Segmented<Mood> id="scn-mood" value={mood} onChange={setMood} options={[{ value: 'friendly', label: 'Friendly' }, { value: 'formal', label: 'Formal' }, { value: 'tough', label: 'Tough' }]} />
        </motion.div>
      </motion.div>
    </Screen>
  );
}
