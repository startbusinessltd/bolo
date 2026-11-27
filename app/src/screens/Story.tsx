import { motion } from 'framer-motion';
import { Check, Lock, Play } from 'lucide-react';
import { useState } from 'react';
import { Bar, Button, Img, PhotoCard, Pill, Screen, item, spring, stagger } from '@/components/ui';
import { HERO, STORY } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { audioCtx, ensureMic } from '@/lib/voice';
import { SectionTitle } from './parts/ExploreParts';
import StoryPlayer from './parts/ExploreStoryPlayer';

export default function Story() {
  const storyProgress = useStore((s) => s.storyProgress);
  const current = Math.min(4, storyProgress); // index of the episode to play next
  const [selected, setSelected] = useState(current);
  const [playing, setPlaying] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);

  const play = async () => {
    if (starting) return;
    setStarting(true);
    audioCtx(); await ensureMic(); // unlock audio + mic inside the tap; the player falls back to choices if the mic is denied
    setStarting(false); setPlaying(selected);
  };

  if (playing !== null) return <StoryPlayer key={playing} index={playing} onExit={() => { setPlaying(null); setSelected(Math.min(4, useStore.getState().storyProgress)); }} />;

  const ep = STORY.episodes[selected];
  const done = Math.min(5, storyProgress);

  return (
    <Screen back title="Story" footer={<Button icon={<Play size={18} />} onClick={play} disabled={starting}>{starting ? 'Opening scene…' : `Play episode ${ep.number}`}</Button>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <motion.div variants={item}>
          <PhotoCard image={HERO.story} side="cover" minH={240}>
            <div><Pill tone="solid">Season 1 · 5 episodes</Pill></div>
            <h1 className="font-display font-extrabold text-[30px] leading-[1.1] tracking-tight mt-3">{STORY.title}</h1>
            <p className="text-[14px] text-muted mt-1.5 leading-snug">{STORY.blurb}</p>
            <div className="flex items-center gap-3 mt-4"><Bar value={(done / 5) * 100} className="flex-1 !h-2.5" /><span className="font-display font-bold text-[14px] tabular-nums">{done}<span className="text-muted font-medium"> / 5</span></span></div>
          </PhotoCard>
        </motion.div>

        <motion.div variants={item}><SectionTitle className="mt-7">Episodes</SectionTitle></motion.div>
        <div className="space-y-3">
          {STORY.episodes.map((e, i) => {
            const locked = i > storyProgress, isCurrent = i === storyProgress, played = i < storyProgress, on = i === selected;
            return (
              <motion.button key={e.id} variants={item} whileTap={locked ? { x: [0, -5, 5, -3, 0] } : { scale: 0.97 }} transition={spring} aria-pressed={on} aria-disabled={locked}
                onClick={() => { haptic(locked ? [8, 40, 8] : 12); if (!locked) setSelected(i); }}
                className={`relative w-full glass rounded-xl3 p-3 flex items-center gap-3.5 text-left ${on ? '!border-cyan/60' : ''} ${locked ? 'opacity-55' : ''}`}>
                <span className={`relative w-14 h-14 rounded-2xl overflow-hidden shrink-0 grid place-items-center ${locked ? 'bg-ink/10 text-muted' : 'grad-btn'}`}>
                  <span className="font-display font-extrabold text-[22px] tabular-nums">{e.number}</span>
                  <Img src={e.image} className="absolute inset-0 w-full h-full object-cover" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-display font-bold text-[16px] leading-tight">{e.title}</span>
                  <span className={`block text-[13px] mt-1 ${isCurrent ? 'text-cyan font-medium' : 'text-muted'}`}>{locked ? `Unlocks after episode ${e.number - 1}` : isCurrent ? 'Up next' : 'Played · tap to replay'}</span>
                </span>
                {locked ? <Lock size={18} className="text-dim shrink-0 mr-1" aria-label="Locked" /> : played ? <span className="w-8 h-8 rounded-full grid place-items-center bg-mint/15 text-mint shrink-0"><Check size={16} /></span> : <span className="w-8 h-8 rounded-full grid place-items-center bg-cyan/15 text-cyan shrink-0"><Play size={14} className="ml-0.5" /></span>}
              </motion.button>
            );
          })}
        </div>
      </motion.div>
    </Screen>
  );
}
