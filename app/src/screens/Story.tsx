import { motion } from 'framer-motion';
import { Check, Lock, Play } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Img, Screen, goBack, item, spring, stagger } from '@/components/ui';
import { HERO, STORY } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { useTd } from '@/lib/dataText';
import { audioCtx, ensureMic } from '@/lib/voice';
import { HeroPhoto, SectionTitle } from './parts/ExploreParts';
import StoryPlayer from './parts/ExploreStoryPlayer';

export default function Story() {
  const navigate = useNavigate();
  const t = useT();
  const td = useTd();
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
    <Screen pad={false} footer={<Button icon={<Play size={18} />} onClick={play} disabled={starting}>{starting ? t('story.opening') : t('story.playEpisode', { n: ep.number })}</Button>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <div className="relative">
        <HeroPhoto image={HERO.story} alt="" height={330} onBack={() => goBack(navigate)}>
          <div className="inline-flex items-center h-6 px-2.5 rounded-full bg-amber text-black/85 text-[11px] font-extrabold tracking-[0.08em] uppercase">{t('story.seasonBadge')}</div>
          <h1 className="font-display font-extrabold text-[34px] leading-[1.05] tracking-tight mt-1.5">{td(STORY.title)}</h1>
          <p className="text-[14px] text-ink/75 mt-1.5 leading-snug">{td(STORY.blurb)}</p>
        </HeroPhoto>
        {/* covers the anti-aliased seam where the photo fade meets the page */}
        <span aria-hidden className="absolute inset-x-0 -bottom-px h-[3px] bg-bg pointer-events-none" />
        </div>

        <div className="px-5">
          <motion.div variants={item} className="mt-4 mb-6">
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-[14px] font-semibold text-ink/80">{t('story.season1')}</span>
              <span className="font-display font-bold text-[14px] tabular-nums">{done}<span className="text-muted font-medium"> / 5</span></span>
            </div>
            <div className="h-2.5 rounded-full bg-ink/10 overflow-hidden" role="img" aria-label={t('story.episodesPlayed', { n: done })}>
              <div className="h-full rounded-full bg-amber transition-[width]" style={{ width: `${(done / 5) * 100}%` }} />
            </div>
          </motion.div>

          <motion.div variants={item}><SectionTitle>{t('story.episodes')}</SectionTitle></motion.div>
          <div className="space-y-3">
            {STORY.episodes.map((e, i) => {
              const locked = i > storyProgress, isCurrent = i === storyProgress, played = i < storyProgress, on = i === selected;
              return (
                <motion.button key={e.id} variants={item} whileTap={locked ? { x: [0, -5, 5, -3, 0] } : { scale: 0.97 }} transition={spring} aria-pressed={on} aria-disabled={locked}
                  onClick={() => { haptic(locked ? [8, 40, 8] : 12); if (!locked) setSelected(i); }}
                  className={`relative w-full glass rounded-[24px] p-2.5 pr-4 flex items-center gap-3.5 text-left ${on ? '!border-cyan/60 ring-2 ring-cyan/20' : ''} ${locked ? 'opacity-55' : ''}`}>
                  <span className={`relative w-[60px] h-[60px] rounded-[18px] overflow-hidden shrink-0 grid place-items-center ${locked ? 'bg-ink/10 text-muted' : 'grad-btn'}`}>
                    <span className="font-display font-extrabold text-[22px] tabular-nums">{e.number}</span>
                    <Img src={e.image} className="absolute inset-0 w-full h-full object-cover" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[11px] font-bold tracking-[0.06em] uppercase text-muted">{t('story.episodeN', { n: e.number })}</span>
                    <span className="block font-display font-bold text-[16px] leading-tight mt-0.5">{td(e.title)}</span>
                    <span className={`block text-[13px] mt-1 ${isCurrent ? 'text-cyan font-semibold' : 'text-muted'}`}>{locked ? t('story.unlocksAfter', { n: e.number - 1 }) : isCurrent ? t('story.upNext') : t('story.played')}</span>
                  </span>
                  {locked ? <Lock size={18} className="text-dim shrink-0" aria-label={t('path.stLocked')} /> : played ? <span className="w-9 h-9 rounded-full grid place-items-center bg-mint/15 text-mint shrink-0"><Check size={16} strokeWidth={3} /></span> : <span className="w-9 h-9 rounded-full grid place-items-center grad-btn shrink-0"><Play size={14} fill="currentColor" className="ml-0.5" /></span>}
                </motion.button>
              );
            })}
          </div>
        </div>
      </motion.div>
    </Screen>
  );
}
