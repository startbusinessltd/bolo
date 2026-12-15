import { AnimatePresence, motion } from 'framer-motion';
import { Camera, ChevronDown, Clock, Mic, MicOff, Square, Users, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Chip, EmptyState, Img, Screen, Wave, item, spring, stagger } from '@/components/ui';
import { useOldServer } from '@/components/Safety';
import { COMPANIONS, GAMES, GOALS, HERO, SCENARIOS, STORY, scenariosFor, type Scenario } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { ensureMic, listenOnce, stopListening } from '@/lib/voice';
import { useT, type Key } from '@/lib/i18n';
import { useTd } from '@/lib/dataText';
import { LessonCard, PhotoTile, ProBadge, SectionTitle, TagChip, iconFor } from './parts/ExploreParts';
import { GrowthExplore } from './growth/GrowthCards';
import { useVisionFlag } from '@/lib/vision/api';
import { useVT } from '@/lib/vision/text';

type Filter = 'foryou' | 'scenarios' | 'games' | 'stories' | 'companions';
const FILTERS: { id: Filter; label: Key }[] = [{ id: 'foryou', label: 'explore.filter.forYou' }, { id: 'scenarios', label: 'explore.filter.scenarios' }, { id: 'games', label: 'explore.filter.games' }, { id: 'stories', label: 'explore.filter.stories' }, { id: 'companions', label: 'explore.filter.companions' }];
const STOP = new Set(['the', 'and', 'for', 'show', 'find', 'want', 'with', 'about', 'some', 'please', 'play', 'open', 'something', 'me', 'to', 'an', 'my', 'of', 'in', 'on', 'at', 'is', 'it']);

export default function Explore() {
  const navigate = useNavigate();
  const t = useT();
  const td = useTd();
  const goals = useStore((s) => s.goals);
  const plan = useStore((s) => s.plan);
  const storyProgress = useStore((s) => s.storyProgress);
  const [filter, setFilter] = useState<Filter>('foryou');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<'idle' | 'listening' | 'thinking'>('idle');
  const [note, setNote] = useState('');
  const [level, setLevel] = useState('');
  const oldServer = useOldServer();
  const vt = useVT();
  const visionOn = useVisionFlag((s) => s.on);
  useEffect(() => { void useVisionFlag.getState().load(); }, []);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stopListening(false); }; }, []);

  const voiceSearch = async () => {
    if (search === 'listening') return stopListening(true);
    if (search !== 'idle') return;
    setNote('');
    if (!(await ensureMic())) { setNote(t('explore.micNeeded')); return; }
    setSearch('listening');
    const r = await listenOnce({ noSpeechMs: 6000, endSilenceMs: 900, maxMs: 12000 });
    if (!mounted.current) return;
    if (!r.blob) { setSearch('idle'); if (r.reason !== 'cancel') setNote(t('explore.didNotCatch')); return; }
    setSearch('thinking');
    const text = (await api.stt(r.blob, 'auto')).trim();
    if (!mounted.current) return;
    setSearch('idle');
    if (text.length < 2) { setNote(t('explore.didNotCatch')); return; }
    setQuery(text.replace(/[.?!]+$/, '')); setFilter('foryou');
  };

  const words = useMemo(() => query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w)), [query]);
  const hit = (...fields: string[]) => { if (!words.length) return true; const hay = fields.join(' ').toLowerCase(); return words.some((w) => hay.includes(w)); };

  const scenarios = SCENARIOS.filter((s) => hit(s.title, td(s.title), s.place, td(s.place), s.you, s.ai, s.goal, s.level, 'scenario scene roleplay', ...s.missions));
  const games = GAMES.filter((g) => hit(g.title, td(g.title), g.blurb, td(g.blurb), 'game games voice'));
  const companions = COMPANIONS.filter((c) => hit(c.name, c.role, 'companion tutor', ...c.tags, ...c.topics));
  const storyOn = hit(STORY.title, STORY.blurb, 'story stories drama episode', ...STORY.episodes.map((e) => e.title));

  const best = scenariosFor(goals)[0];
  const goalMatches = SCENARIOS.filter((s) => goals.includes(s.goal));
  const goalLabel = GOALS.find((g) => goals.includes(g.id))?.label;
  // For you: the best match first (unless searching), then the other scenarios
  const searching = words.length > 0;
  const ordered = searching ? scenarios : [best, ...scenarios.filter((s) => s.id !== best.id)];
  const nothing = searching && !scenarios.length && !games.length && !companions.length && !storyOn;
  const episode = Math.min(5, storyProgress + 1);
  const ep = STORY.episodes[Math.min(4, episode - 1)];
  const locked = (s: Scenario) => !!s.pro && plan === 'free';
  const levels = [...new Set(scenarios.map((s) => s.level))].sort();
  const levelOn = levels.includes(level) ? level : '';
  const shown = levelOn ? scenarios.filter((s) => s.level === levelOn) : scenarios;

  return (
    <Screen nav>
      <Aurora />
      <div className="flex items-center justify-between gap-3 pt-2 pb-4">
        <h1 className="font-display font-extrabold text-[30px] leading-none tracking-tight">{t('explore.title')}</h1>
        {goalLabel && <span className="min-w-0 text-[13px] font-semibold text-muted truncate">{t('explore.forGoal')} <b className="text-amber font-bold">{td(goalLabel)}</b></span>}
      </div>

      {/* search pill: the whole pill starts (or stops) voice search */}
      <motion.button type="button" whileTap={{ scale: 0.98 }} transition={spring} onClick={() => { haptic(); void voiceSearch(); }}
        aria-label={search === 'listening' ? t('explore.stopListening') : t('explore.searchByVoice')} title={search === 'listening' ? t('explore.stopListening') : t('explore.searchByVoice')}
        className={`glass w-full h-[58px] rounded-full pl-5 pr-1.5 flex items-center gap-3 text-left ${search !== 'idle' ? '!border-cyan/60' : ''}`}>
        {search === 'idle' ? (
          <span className="flex-1 min-w-0 text-[15px] text-muted truncate">{t('explore.searchHint')}</span>
        ) : (
          <span className="flex-1 min-w-0 flex items-center gap-3">
            <span className="text-[14px] text-cyan font-semibold shrink-0">{search === 'listening' ? t('explore.listening') : t('explore.finding')}</span>
            <span className="flex-1 overflow-hidden"><Wave bars={18} height={28} /></span>
          </span>
        )}
        <span aria-hidden className="w-[46px] h-[46px] rounded-full grad-btn grid place-items-center shrink-0">{search === 'listening' ? <Square size={16} /> : <Mic size={20} />}</span>
      </motion.button>

      {/* Phase 4 (FEAT-031): goal tracks banner, when the server has tracks on */}
      <GrowthExplore />

      <AnimatePresence initial={false}>
        {query && search === 'idle' && (
          <motion.div key="query" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="mt-3">
            <Chip active onClick={() => setQuery('')} icon={<Mic size={14} className="shrink-0" />} className="max-w-full"><span className="truncate">“{query}”</span><X size={16} className="shrink-0" aria-label={t('explore.clearSearch')} /></Chip>
          </motion.div>
        )}
        {note && search === 'idle' && (
          <motion.p key="note" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3 text-[13px] text-amber flex items-center gap-2"><MicOff size={14} />{note}</motion.p>
        )}
      </AnimatePresence>

      <div className="-mx-[var(--page-x)] px-[var(--page-x)] mt-4 flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {FILTERS.map((f) => <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)} className="shrink-0">{t(f.label)}</Chip>)}
      </div>

      {nothing ? (
        <EmptyState icon={<Mic size={26} />} title={t('explore.nothing', { query })} action={t('explore.clearSearch')} onAction={() => setQuery('')} />
      ) : (
        <motion.div key={filter + '|' + query} variants={stagger} initial="hidden" animate="show" className="pt-5 pb-8 space-y-7">
          {/* For you: one 2-column grid of photo tiles (Connect, the best match, the story, then everything else) */}
          {filter === 'foryou' && (
            <motion.section variants={item} className="grid grid-cols-2 gap-3">
              {!searching && (
                <GridTile image={SCENE_CONNECT} tag={t('explore.tag.realPeople')} tone="amber" icon={<Users size={11} strokeWidth={2.6} />} title="Bolo Connect" /* i18n-ok: product name */
                  meta={oldServer ? t('explore.connectOff') : t('explore.connectOn')} onClick={() => navigate('/community')} />
              )}
              {ordered.slice(0, searching ? 0 : 1).map((s) => (
                <GridTile key={s.id} image={s.image} tag={goalMatches.length ? t('explore.tag.forGoal') : t('explore.tag.picked')} tone="amber" highlight
                  title={td(s.title)} meta={`${s.level} · ${t('goal.minutes', { n: s.minutes })}`} pro={locked(s)} onClick={() => navigate(`/scenario/${s.id}`)} />
              ))}
              {storyOn && (
                <GridTile image={ep?.image ?? HERO.story} tag={t('explore.tag.story')} tone="rose" title={td(STORY.title)} meta={t('explore.seasonEp', { n: episode })} onClick={() => navigate('/story')} />
              )}
              {visionOn && hit('camera scan photo vision object smart') && (
                <GridTile tag={vt('vision.tileTag')} tone="cyan" icon={<Camera size={11} strokeWidth={2.6} />} title={vt('vision.tileTitle')} meta={vt('vision.tileMeta')} onClick={() => navigate('/camera')} />
              )}
              {ordered.slice(searching ? 0 : 1).map((s) => (
                <GridTile key={s.id} image={s.image} tag={t('explore.tag.roleplay')} tone="cyan" title={td(s.title)} meta={`${s.level} · ${t('goal.minutes', { n: s.minutes })}`} pro={locked(s)} onClick={() => navigate(`/scenario/${s.id}`)} />
              ))}
              {games.map((g) => {
                const Icon = iconFor(g.icon);
                return <GridTile key={g.id} image={g.image} tag={t('explore.tag.game')} tone="amber" icon={<Icon size={11} strokeWidth={2.6} />} title={td(g.title)} meta={td(g.blurb)} onClick={() => navigate(`/game/${g.id}`)} />;
              })}
              {companions.map((c) => (
                <GridTile key={c.id} image={c.image} tag={t('explore.tag.companion')} tone="mint" title={c.name} meta={td(c.role).replace(/^The /, '')} pro={!!c.pro && plan === 'free'}
                  imgClass="object-[50%_20%]" onClick={() => navigate(`/companion/${c.id}`)} />
              ))}
            </motion.section>
          )}

          {filter === 'scenarios' && scenarios.length > 0 && (
            <motion.section variants={item}>
              <SectionTitle className="!items-center" aside={levels.length > 1 ? (
                <span className="relative inline-flex">
                  <select aria-label={t('explore.filterLevel')} value={levelOn} onChange={(e) => { haptic(); setLevel(e.target.value); }}
                    className="appearance-none glass h-11 rounded-full pl-4 pr-9 text-[13px] font-semibold text-ink cursor-pointer">
                    <option value="">{t('explore.allLevels')}</option>
                    {levels.map((l) => <option key={l} value={l}>{t('explore.levelN', { level: l })}</option>)}
                  </select>
                  <ChevronDown size={16} aria-hidden className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-muted" />
                </span>
              ) : undefined}>
                {t('explore.filter.scenarios')} <span className="text-muted font-semibold text-[14px]">· {shown.length}</span>
              </SectionTitle>
              <div className={filter === 'scenarios' ? 'grid grid-cols-2 gap-3' : '-mx-[var(--page-x)] px-[var(--page-x)] flex gap-3 overflow-x-auto no-scrollbar pb-2'}>
                {shown.map((s) => (
                  <LessonCard key={s.id} image={s.image} title={td(s.title)} subtitle={td(s.place)} pro={locked(s)} onClick={() => navigate(`/scenario/${s.id}`)}
                    className={filter === 'scenarios' ? 'w-full' : 'w-[190px] shrink-0'}
                    tags={<><TagChip tone="cyan">{s.level}</TagChip><TagChip tone="amber" icon={<Clock size={11} strokeWidth={2.6} />}>{t('goal.minutes', { n: s.minutes })}</TagChip></>} />
                ))}
              </div>
            </motion.section>
          )}

          {filter === 'games' && games.length > 0 && (
            <motion.section variants={item}>
              <SectionTitle>{t('explore.voiceGames')}</SectionTitle>
              <div className="grid grid-cols-2 gap-3">
                {games.map((g) => {
                  const Icon = iconFor(g.icon);
                  return <PhotoTile key={g.id} image={g.image} tag={t('explore.tag.game')} tone="amber" icon={<Icon size={11} strokeWidth={2.6} />} title={td(g.title)} meta={<span className="block whitespace-normal line-clamp-2">{td(g.blurb)}</span>} onClick={() => navigate(`/game/${g.id}`)} className="h-[176px]" />;
                })}
              </div>
            </motion.section>
          )}

          {filter === 'stories' && storyOn && (
            <motion.section variants={item}>
              <SectionTitle>{t('explore.tag.story')}</SectionTitle>
              <PhotoTile image={ep?.image ?? HERO.story} tag={t('explore.tag.story')} tone="rose" title={<span className="text-[20px]">{td(STORY.title)}</span>} meta={t('explore.seasonEpisodeOf', { n: episode })} onClick={() => navigate('/story')} className="w-full h-[180px]">
                <span className="mt-3 block h-2 rounded-full bg-white/25 overflow-hidden" role="img" aria-label={t('story.episodesPlayed', { n: Math.min(5, storyProgress) })}>
                  <span className="block h-full rounded-full bg-amber" style={{ width: `${(Math.min(5, storyProgress) / 5) * 100}%` }} />
                </span>
              </PhotoTile>
            </motion.section>
          )}

          {filter === 'companions' && companions.length > 0 && (
            <motion.section variants={item}>
              <SectionTitle>{t('explore.filter.companions')}</SectionTitle>
              <div className="-mx-[var(--page-x)] px-[var(--page-x)] flex gap-3 overflow-x-auto no-scrollbar pb-2">
                {companions.map((c) => (
                  <PhotoTile key={c.id} image={c.image} tag={t('explore.tag.companion')} tone="mint" title={c.name} meta={td(c.role).replace(/^The /, '')} pro={!!c.pro && plan === 'free'}
                    onClick={() => navigate(`/companion/${c.id}`)} className="w-[140px] h-[180px] shrink-0" imgClass="object-[50%_20%]" />
                ))}
              </div>
            </motion.section>
          )}
        </motion.div>
      )}
    </Screen>
  );
}

const SCENE_CONNECT = '/img/scenes/cafe.jpg';
type Tone = 'cyan' | 'mint' | 'amber' | 'rose';
const DOT: Record<Tone, string> = { cyan: 'bg-violet', mint: 'bg-mint', amber: 'bg-amber', rose: 'bg-rose' };

/** For-you grid tile: ~190px photo, category tag top-left (white on a dark pill, or a solid amber pill when highlighted), title and meta bottom-left over a dark fade. */
function GridTile({ image, tag, tone, icon, title, meta, pro, highlight, imgClass = '', onClick }: {
  image?: string; tag: string; tone: Tone; icon?: ReactNode; title: string; meta?: string; pro?: boolean; highlight?: boolean; imgClass?: string; onClick: () => void;
}) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); onClick(); }}
      className="relative isolate overflow-hidden h-[190px] min-w-0 rounded-[24px] grad-btn text-white text-left flex flex-col justify-end p-3.5 shadow-[var(--card-shadow)]">
      <Img src={image} className={`absolute inset-0 -z-20 w-full h-full object-cover ${imgClass}`} />
      <span aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgb(0 0 0 / 0.22) 0%, rgb(0 0 0 / 0) 26%, rgb(0 0 0 / 0) 40%, rgb(0 0 0 / 0.82) 100%)' }} />
      <span className={`absolute top-3 left-3 max-w-[calc(100%-24px)] inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[10.5px] font-extrabold tracking-[0.06em] uppercase ${highlight ? 'bg-amber text-black/85' : 'bg-black/60 text-white backdrop-blur-sm'}`}>
        {icon ?? <span aria-hidden className={`w-1.5 h-1.5 rounded-full shrink-0 ${highlight ? 'bg-black/70' : DOT[tone]}`} />}<span className="truncate">{tag}</span>
      </span>
      {pro && <span className="absolute top-3 right-3"><ProBadge /></span>}
      <span className="block font-display font-extrabold text-[16px] leading-tight line-clamp-2">{title.replace(/-/g, '‑')}</span>{/* non-breaking hyphen: "check-in" never splits over two lines */}
      {meta && <span className="block mt-1 text-[12px] font-semibold text-white/85 leading-snug line-clamp-2">{meta}</span>}
    </motion.button>
  );
}
