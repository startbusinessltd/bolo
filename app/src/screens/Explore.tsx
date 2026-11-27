import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Lock, Mic, MicOff, Square, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, Chip, EmptyState, IconBadge, IconButton, PhotoCard, Pill, Screen, Title, Wave, item, spring, stagger } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { COMPANIONS, GAMES, GOALS, HERO, SCENARIOS, STORY, type Scenario } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { ensureMic, listenOnce, stopListening } from '@/lib/voice';
import { LockBadge, SectionTitle, iconFor } from './parts/ExploreParts';

type Filter = 'foryou' | 'scenarios' | 'games' | 'stories' | 'companions';
const FILTERS: { id: Filter; label: string }[] = [{ id: 'foryou', label: 'For you' }, { id: 'scenarios', label: 'Scenarios' }, { id: 'games', label: 'Games' }, { id: 'stories', label: 'Stories' }, { id: 'companions', label: 'Companions' }];
const STOP = new Set(['the', 'and', 'for', 'show', 'find', 'want', 'with', 'about', 'some', 'please', 'play', 'open', 'something', 'me', 'to', 'an', 'my', 'of', 'in', 'on', 'at', 'is', 'it']);

export default function Explore() {
  const navigate = useNavigate();
  const goals = useStore((s) => s.goals);
  const plan = useStore((s) => s.plan);
  const storyProgress = useStore((s) => s.storyProgress);
  const [filter, setFilter] = useState<Filter>('foryou');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<'idle' | 'listening' | 'thinking'>('idle');
  const [note, setNote] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stopListening(false); }; }, []);

  const voiceSearch = async () => {
    if (search === 'listening') return stopListening(true);
    if (search !== 'idle') return;
    setNote('');
    if (!(await ensureMic())) { setNote('Allow the microphone to search by voice.'); return; }
    setSearch('listening');
    const r = await listenOnce({ noSpeechMs: 6000, endSilenceMs: 900, maxMs: 12000 });
    if (!mounted.current) return;
    if (!r.blob) { setSearch('idle'); if (r.reason !== 'cancel') setNote('Did not catch that. Tap the mic and try again.'); return; }
    setSearch('thinking');
    const text = (await api.stt(r.blob, 'auto')).trim();
    if (!mounted.current) return;
    setSearch('idle');
    if (text.length < 2) { setNote('Did not catch that. Tap the mic and try again.'); return; }
    setQuery(text.replace(/[.?!]+$/, '')); setFilter('foryou');
  };

  const words = useMemo(() => query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w)), [query]);
  const hit = (...fields: string[]) => { if (!words.length) return true; const hay = fields.join(' ').toLowerCase(); return words.some((w) => hay.includes(w)); };

  const scenarios = SCENARIOS.filter((s) => hit(s.title, s.place, s.you, s.ai, s.goal, s.level, 'scenario scene roleplay', ...s.missions));
  const games = GAMES.filter((g) => hit(g.title, g.blurb, 'game games voice'));
  const companions = COMPANIONS.filter((c) => hit(c.name, c.role, 'companion tutor', ...c.tags, ...c.topics));
  const storyOn = hit(STORY.title, STORY.blurb, 'story stories drama episode', ...STORY.episodes.map((e) => e.title));

  const goalMatches = SCENARIOS.filter((s) => goals.includes(s.goal));
  const best = (goalMatches.length ? goalMatches : SCENARIOS)[0];
  const goalLabel = GOALS.find((g) => g.id === goalMatches[0]?.goal)?.label;
  const show = (f: Filter) => filter === 'foryou' || filter === f;
  const searching = words.length > 0;
  const nothing = searching && !scenarios.length && !games.length && !companions.length && !storyOn;
  const episode = Math.min(5, storyProgress + 1);
  const ep = STORY.episodes[Math.min(4, episode - 1)];
  const locked = (s: Scenario) => !!s.pro && plan === 'free';

  return (
    <Screen nav>
      <Aurora />
      <div className="flex items-start justify-between gap-3 pt-3 pb-5">
        <Title lead="Tap what you want to practise">Explore <em>more</em></Title>
        <IconButton label={search === 'listening' ? 'Stop listening' : 'Search by voice'} active={search !== 'idle'} onClick={voiceSearch} size={48}>{search === 'listening' ? <Square size={16} /> : <Mic size={20} />}</IconButton>
      </div>

      <AnimatePresence initial={false}>
        {search !== 'idle' && (
          <motion.div key="listen" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="glass rounded-xl2 !border-cyan/60 px-4 py-2 mb-3 flex items-center gap-3">
            <span className="text-[14px] text-cyan font-semibold shrink-0">{search === 'listening' ? 'Listening…' : 'Finding…'}</span>
            <div className="flex-1 overflow-hidden"><Wave bars={22} height={32} /></div>
          </motion.div>
        )}
        {query && search === 'idle' && (
          <motion.div key="query" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="mb-3">
            <Chip active onClick={() => setQuery('')} icon={<Mic size={14} className="shrink-0" />} className="max-w-full"><span className="truncate">“{query}”</span><X size={16} className="shrink-0" aria-label="Clear search" /></Chip>
          </motion.div>
        )}
        {note && search === 'idle' && (
          <motion.p key="note" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mb-3 text-[13px] text-amber flex items-center gap-2"><MicOff size={14} />{note}</motion.p>
        )}
      </AnimatePresence>

      <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {FILTERS.map((f) => <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)} className="shrink-0">{f.label}</Chip>)}
      </div>

      {nothing ? (
        <EmptyState icon={<Mic size={26} />} title={`Nothing matches “${query}”. Try another word.`} action="Clear search" onAction={() => setQuery('')} />
      ) : (
        <motion.div key={filter + '|' + query} variants={stagger} initial="hidden" animate="show" className="pt-6 pb-8 space-y-7">
          {filter === 'foryou' && !searching && (
            <motion.section variants={item}>
              <SectionTitle aside={goalLabel}>{goalLabel ? 'For your goal' : 'Picked for you'}</SectionTitle>
              <PhotoCard image={best.image} side="cover" minH={220} onClick={() => navigate(`/scenario/${best.id}`)} className="!border-cyan/60">
                <div className="flex items-center gap-2">
                  <Pill tone="solid">{best.level} · {best.minutes} min</Pill>
                  {locked(best) && <LockBadge />}
                </div>
                <div className="flex items-end gap-3 mt-3">
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-[24px] leading-tight">{best.title}</div>
                    <div className="text-[14px] text-muted mt-1 truncate">{best.missions[0]}</div>
                  </div>
                  <span aria-hidden className="w-9 h-9 rounded-full grid place-items-center text-cyan border border-cyan/60 shrink-0"><ArrowRight size={18} /></span>
                </div>
              </PhotoCard>
            </motion.section>
          )}

          {show('scenarios') && scenarios.length > 0 && (
            <motion.section variants={item}>
              <SectionTitle aside={`${scenarios.length} ${scenarios.length === 1 ? 'scene' : 'scenes'}`}>Scenarios</SectionTitle>
              <motion.div variants={stagger} className="grid grid-cols-2 gap-3">
                {scenarios.map((s) => (
                  <motion.div key={s.id} variants={item}>
                    <PhotoCard image={s.image} side="cover" minH={150} onClick={() => navigate(`/scenario/${s.id}`)}>
                      {locked(s) && <span className="absolute top-3 right-3" role="img" aria-label="Pro"><Pill tone="amber" icon={<Lock size={13} />}>Pro</Pill></span>}
                      <div className="font-display font-bold text-[15px] leading-tight">{s.title}</div>
                      <div className="text-[12px] text-muted mt-1">{s.level} · {s.minutes} min</div>
                    </PhotoCard>
                  </motion.div>
                ))}
              </motion.div>
            </motion.section>
          )}

          {show('games') && games.length > 0 && (
            <motion.section variants={item}>
              <SectionTitle>Voice games</SectionTitle>
              <div className="grid grid-cols-4 gap-2">
                {games.map((g) => {
                  const Icon = iconFor(g.icon);
                  return (
                    <motion.button key={g.id} type="button" whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); navigate(`/game/${g.id}`); }}
                      className="glass rounded-xl2 min-h-[112px] px-1 py-3.5 flex flex-col items-center gap-2.5 text-center">
                      <IconBadge size={44}><Icon size={20} strokeWidth={2.2} /></IconBadge>
                      <span className="font-display font-bold text-[12px] leading-tight">{g.title}</span>
                    </motion.button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {show('stories') && storyOn && (
            <motion.section variants={item}>
              <SectionTitle>Story</SectionTitle>
              <PhotoCard image={ep?.image ?? HERO.story} side="right" minH={170} onClick={() => navigate('/story')}>
                <div className="max-w-[68%]">
                  <div className="text-[13px] text-muted">Episode {episode} of 5</div>
                  <div className="font-display font-extrabold text-[22px] leading-tight mt-1">{STORY.title}</div>
                  <Bar value={(Math.min(5, storyProgress) / 5) * 100} className="mt-4 !h-2.5" />
                </div>
              </PhotoCard>
            </motion.section>
          )}

          {show('companions') && companions.length > 0 && (
            <motion.section variants={item}>
              <SectionTitle>Companions</SectionTitle>
              <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar">
                {companions.map((c) => (
                  <motion.button key={c.id} whileTap={{ scale: 0.94 }} transition={spring} onClick={() => navigate(`/companion/${c.id}`)} className="shrink-0 w-[80px] py-2 flex flex-col items-center gap-2 rounded-2xl">
                    <MiniOrb size={56} image={c.image}>{c.name[0]}</MiniOrb>
                    <span className="text-[13px] font-semibold">{c.name}</span>
                    {c.pro && plan === 'free' ? <span className="text-[12px] text-amber flex items-center gap-1 -mt-1.5"><Lock size={11} />Pro</span> : <span className="text-[12px] text-dim -mt-1.5 truncate max-w-full">{c.tags[0]}</span>}
                  </motion.button>
                ))}
              </div>
            </motion.section>
          )}
        </motion.div>
      )}
    </Screen>
  );
}
