import { motion } from 'framer-motion';
import { AudioLines, Check, Info, Loader2, Mic2, ShieldCheck, Square, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Button, Card, Chip, EmptyState, IconButton, Pill, Screen, Sheet, Skeleton, item, stagger } from '@/components/ui';
import { failCopy } from '@/components/Safety';
import { api, whyFailed, type FailKind, type TutorVoice } from '@/lib/api';
import { companionById } from '@/lib/data';
import { useLangName, useTd } from '@/lib/dataText';
import { haptic, useStore } from '@/lib/store';
import { speak, stopSpeaking } from '@/lib/voice';
import { useT, type Key } from '@/lib/i18n';

type GenderFilter = 'all' | 'female' | 'male';
const GENDER_FILTERS: { id: GenderFilter; label: Key }[] = [{ id: 'all', label: 'voices.all' }, { id: 'female', label: 'voices.female' }, { id: 'male', label: 'voices.male' }];
const OWN = '__own__';   // preview key for the companion's own voice
const cap = (x: string) => (x ? x[0].toUpperCase() + x.slice(1) : x);

function Fact({ label, children, className = '' }: { label: string; children: string; className?: string }) {
  return (
    <div className={`min-w-0 rounded-[14px] bg-ink/[0.04] px-3 py-2 ${className}`}>
      <dt className="font-display text-[10px] font-extrabold tracking-[0.08em] uppercase text-muted">{label}</dt>
      <dd className="text-[13px] font-bold text-ink break-words">{children}</dd>
    </div>
  );
}

function CardActions({ playing, ready, failed, selected, name, onPreview, onSelect }: { playing: boolean; ready: boolean; failed: boolean; selected: boolean; name: string; onPreview: () => void; onSelect: () => void }) {
  const t = useT();
  return (
    <>
    <div className="flex items-center gap-2.5 mt-4">
      <Button variant="soft" className="flex-1 !min-h-[46px] !px-4 !text-[14px] !font-bold" aria-label={playing ? t('voices.stopPreviewOf', { name }) : t('voices.previewOf', { name })}
        icon={playing ? (ready ? <Square size={15} /> : <Loader2 size={16} className="animate-spin" />) : <Volume2 size={17} />} onClick={onPreview}>
        {playing ? (ready ? t('voices.stop') : t('voices.loading')) : t('voices.preview')}
      </Button>
      {selected ? (
        <span className="flex-1 min-h-[46px] rounded-full bg-mint/15 text-mint font-display font-extrabold text-[14px] inline-flex items-center justify-center gap-2" role="status"><Check size={17} strokeWidth={3} />{t('voices.selected')}</span>
      ) : (
        <Button className="flex-1 !min-h-[46px] !px-4 !text-[14px]" aria-label={t('voices.selectName', { name })} onClick={onSelect}>{t('voices.select')}</Button>
      )}
    </div>
    {failed && <p role="alert" className="mt-3 text-[13px] text-amber leading-snug flex items-start gap-2"><VolumeX size={16} className="shrink-0 mt-0.5" aria-hidden />{t('voices.previewFailed')}</p>}
    </>
  );
}

export default function VoiceSelect() {
  const t = useT();
  const ln = useLangName();
  const td = useTd();
  const tutorVoice = useStore((s) => s.tutorVoice);
  const companion = companionById(useStore((s) => s.companionId));
  const [voices, setVoices] = useState<TutorVoice[] | null>(null);   // null = loading
  const [error, setError] = useState(false);
  const [why, setWhy] = useState<FailKind>('unreachable');
  const [gender, setGender] = useState<GenderFilter>('all');
  const [style, setStyle] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);   // key of the voice whose preview could not be played
  const [about, setAbout] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    setVoices(null); setError(false);
    try { const v = await api.voices(); if (alive.current) setVoices(Array.isArray(v) ? v : []); }
    catch (e) { if (alive.current) { setWhy(whyFailed(e)); setVoices([]); setError(true); } }
  }, []);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; stopSpeaking(); }; }, [load]);

  const styles = useMemo(() => Array.from(new Set((voices ?? []).map((v) => v.style).filter(Boolean))), [voices]);
  const list = useMemo(() => (voices ?? []).filter((v) => (gender === 'all' || v.gender === gender) && (!style || v.style === style)), [voices, gender, style]);
  const filtered = gender !== 'all' || !!style;

  /** Play one sample. Starting a new one stops the previous one (speak() does that itself). */
  const preview = async (key: string, text: string, voice: string) => {
    if (playing === key) { stopSpeaking(); setPlaying(null); return; }
    setPlaying(key); setReady(false); setFailed(null);
    // a named voice is only ever previewed in that voice: no fall-back to the phone's own voice
    let ok = false;
    try { ok = await speak(text, { lang: 'en', voice, deviceFallback: false, onStart: () => { if (alive.current) setReady(true); } }); } catch { ok = false; }
    if (!alive.current) return;
    setPlaying((p) => (p === key ? null : p));
    if (!ok) setFailed(key);
  };
  const select = (id: string) => { haptic(20); useStore.getState().set({ tutorVoice: id }); };

  return (
    <Screen back right={<IconButton label={t('voices.about')} onClick={() => setAbout(true)}><Info size={20} /></IconButton>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pb-8">
        <motion.div variants={item} className="mb-1">
          <div className="font-display text-[12px] font-extrabold tracking-[0.1em] text-amber">{t('voices.eyebrow')}</div>
          <h1 className="font-display font-extrabold text-[28px] leading-[1.15] tracking-tight text-ink mt-1">{t('voices.title')}</h1>
        </motion.div>

        <motion.div variants={item} className="flex gap-2 overflow-x-auto no-scrollbar -mx-[var(--page-x)] px-[var(--page-x)]" role="group" aria-label={t('voices.filterGender')}>
          {GENDER_FILTERS.map((g) => <Chip key={g.id} active={gender === g.id} onClick={() => setGender(g.id)} className="shrink-0">{t(g.label)}</Chip>)}
        </motion.div>
        {styles.length > 1 && (
          <motion.div variants={item} className="flex gap-2 overflow-x-auto no-scrollbar -mx-[var(--page-x)] px-[var(--page-x)]" role="group" aria-label={t('voices.filterStyle')}>
            <Chip active={!style} onClick={() => setStyle('')} className="shrink-0">{t('voices.anyStyle')}</Chip>
            {styles.map((st) => <Chip key={st} active={style === st} onClick={() => setStyle(st)} className="shrink-0">{td(cap(st))}</Chip>)}
          </motion.div>
        )}

        {!filtered && (
          <motion.div variants={item}>
            <Card glow={tutorVoice === ''} className="rounded-[24px] !p-5">
              <div className="flex items-center gap-3.5">
                <MiniOrb size={56} image={companion.image} ring={tutorVoice === ''}>{companion.name[0]}</MiniOrb>
                <div className="flex-1 min-w-0">
                  <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-cyan">{t('voices.recommended')}</div>
                  <div className="font-display font-extrabold text-[17px] text-ink">{t('voices.ownVoice')}</div>
                  <div className="text-[13px] text-muted leading-snug">{t('voices.ownBody', { name: companion.name })}</div>
                </div>
              </div>
              <CardActions name={t('voices.ownName')} playing={playing === OWN} ready={ready} failed={failed === OWN} selected={tutorVoice === ''} onPreview={() => void preview(OWN, companion.intro, companion.voice)} onSelect={() => select('')} />
            </Card>
          </motion.div>
        )}

        {voices === null && [0, 1, 2].map((i) => (
          <motion.div key={i} variants={item} role="status" aria-label={t('voices.loadingVoices')}>
            <Card className="rounded-[24px] !p-5">
              <div className="flex items-center gap-3"><Skeleton className="w-11 h-11 !rounded-[14px]" /><div className="flex-1"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-44 mt-2" /></div></div>
              <Skeleton className="h-10 mt-4" />
              <div className="flex gap-2.5 mt-4"><Skeleton className="h-[46px] flex-1 !rounded-full" /><Skeleton className="h-[46px] flex-1 !rounded-full" /></div>
            </Card>
          </motion.div>
        ))}

        {voices !== null && error && (
          <motion.div variants={item} role="alert">
            <Card className="rounded-[24px] flex flex-col items-center text-center gap-3 !py-6">
              <span className="w-[52px] h-[52px] rounded-[16px] grid place-items-center bg-amber/15 text-amber"><WifiOff size={22} /></span>
              <div className="font-display text-[16px] font-extrabold">{failCopy(why, t('voicex.list')).title}</div>
              <p className="text-[13px] text-muted max-w-[270px]">{why === 'offline' ? t('voices.errOffline') : why === 'unreachable' ? t('voices.errUnreachable') : t('voices.errUnavailable')} {t('voices.errTail')}</p>
              <Button variant="soft" className="!w-auto !min-h-[46px] !text-[14px]" onClick={() => void load()}>{t('voices.tryAgain')}</Button>
            </Card>
          </motion.div>
        )}

        {voices !== null && !error && voices.length === 0 && <EmptyState icon={<Mic2 size={26} />} title={t('voices.empty')} />}

        {voices !== null && !error && voices.length > 0 && list.length === 0 && (
          <EmptyState icon={<AudioLines size={26} />} title={t('voices.noMatch')} action={t('voices.clearFilters')} onAction={() => { setGender('all'); setStyle(''); }} />
        )}

        {list.map((v) => {
          const selected = tutorVoice === v.id;
          return (
            <motion.div key={v.id} variants={item} initial="hidden" animate="show">
              <Card glow={selected} className="rounded-[24px] !p-5">
                <div className="flex items-center gap-3">
                  <span className={`w-11 h-11 rounded-[14px] grid place-items-center shrink-0 ${selected ? 'grad-btn' : v.gender === 'female' ? 'bg-rose/10 text-rose' : 'bg-cyan/10 text-cyan'}`}><AudioLines size={20} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-[17px] text-ink truncate">{v.name}</div>
                    <div className="text-[13px] text-muted">{v.gender === 'female' ? t('voices.femaleVoice') : t('voices.maleVoice')}</div>
                  </div>
                  {v.cloned && <Pill tone="accent" icon={<Mic2 size={13} />}>{t('voices.studio')}</Pill>}
                </div>
                <dl className="grid grid-cols-2 gap-2 mt-4">
                  <Fact label={t('voices.languages')} className="col-span-2">{v.langs.length ? v.langs.slice(0, 3).map(ln).join(', ') + (v.langs.length > 3 ? ` +${v.langs.length - 3}` : '') : ln('en')}</Fact>
                  <Fact label={t('voices.accent')}>{v.accent ? td(v.accent) : t('voices.neutral')}</Fact>
                  <Fact label={t('voices.personality')}>{v.personality ? td(v.personality) : t('voices.friendly')}</Fact>
                  <Fact label={t('voices.style')}>{v.style ? td(cap(v.style)) : t('voices.everyday')}</Fact>
                </dl>
                <CardActions name={v.name} playing={playing === v.id} ready={ready} failed={failed === v.id} selected={selected} onPreview={() => void preview(v.id, v.sample || `Hello, I am ${v.name}. Let us practise together.`, v.id)} onSelect={() => select(v.id)} />
              </Card>
            </motion.div>
          );
        })}

        <motion.button variants={item} whileTap={{ scale: 0.98 }} onClick={() => { haptic(); setAbout(true); }} className="min-h-[48px] flex items-center justify-center gap-2 text-[14px] font-semibold text-cyan">
          <ShieldCheck size={17} aria-hidden />{t('voices.about')}
        </motion.button>
      </motion.div>

      <Sheet open={about} onClose={() => setAbout(false)} title={t('voices.about')}>
        <div className="flex flex-col gap-3 pb-2">
          <h2 className="font-display font-extrabold text-[20px] leading-tight">{t('voices.onlyLicensed')}</h2>
          <ul className="flex flex-col gap-3 text-[14px] text-ink/90">
            <li className="flex gap-3"><Check size={18} className="text-mint shrink-0 mt-0.5" aria-hidden /><span>{t('voices.li1')}</span></li>
            <li className="flex gap-3"><Info size={18} className="text-amber shrink-0 mt-0.5" aria-hidden /><span>{t('voices.li2')}</span></li>
            <li className="flex gap-3"><ShieldCheck size={18} className="text-cyan shrink-0 mt-0.5" aria-hidden /><span>{t('voices.li3')}</span></li>
          </ul>
          <Button variant="ghost" className="mt-2 !min-h-[48px] !text-[15px]" onClick={() => setAbout(false)}>{t('voices.gotIt')}</Button>
        </div>
      </Sheet>
    </Screen>
  );
}
