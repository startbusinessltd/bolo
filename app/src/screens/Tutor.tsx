import { motion } from 'framer-motion';
import { ArrowLeftRight, AudioLines, Briefcase, Check, ChevronRight, GraduationCap, History, Languages, Mic, SlidersHorizontal, SpellCheck, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flag } from '@/components/Flag';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Card, Chip, EmptyState, Img, Pill, Screen, Sheet, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { COACH_MODES, COMPANIONS, LANGUAGES, companionById, langByCode, type LangCode } from '@/lib/data';
import { PLAY_BUILD } from '@/lib/config';
import { haptic, useStore } from '@/lib/store';
import { CorrectionModeSheet, correctionModeLabel } from './parts/TutorParts';
import { fmtDate, useT, type Key, type TFn } from '@/lib/i18n';
import { useLangName, useTd } from '@/lib/dataText';
import { useTopicText } from './parts/LoopCard';

const COACH_ICON: Record<string, LucideIcon> = { AudioLines, GraduationCap, Briefcase, SpellCheck };

/** Easy topics for "I don't know what to talk about" when no interests are saved. One per day. */
const EASY_TOPICS = ['My favourite food', 'A place I want to visit', 'My daily routine', 'A movie I enjoyed', 'My best friend', 'What I do on weekends', 'My home town'];
const dayNumber = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

const live = (topic?: string) => `/live?mode=chat${topic ? `&topic=${encodeURIComponent(topic)}` : ''}`;

function ago(when: number, t: TFn) {
  const d = Math.floor((Date.now() - when) / 86400000);
  return d <= 0 ? t('tutor.today') : d === 1 ? t('tutor.yesterday') : d < 7 ? t('tutor.daysAgo', { n: d }) : fmtDate(t.lang, when);
}

function Row({ icon, label, value, onClick, tone }: { icon: ReactNode; label: string; value: string; onClick: () => void; tone: string }) {
  return (
    <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => { haptic(); onClick(); }} className="w-full min-h-[60px] flex items-center gap-3 text-left">
      <span className={`w-10 h-10 rounded-[14px] grid place-items-center shrink-0 ${tone}`}>{icon}</span>
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-medium text-muted">{label}</div>
        <div className="font-display font-bold text-[15px] truncate">{value}</div>
      </div>
      <ChevronRight size={20} className="text-dim shrink-0" />
    </motion.button>
  );
}

export default function Tutor() {
  const navigate = useNavigate();
  const t = useT();
  const td = useTd();
  const ln = useLangName();
  const topicText = useTopicText();
  const companionId = useStore((s) => s.companionId);
  const tutorVoice = useStore((s) => s.tutorVoice);
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const interests = useStore((s) => s.interests);
  const correctionMode = useStore((s) => s.settings.correctionMode);
  const membership = useStore((s) => s.plan);
  const sessions = useStore((s) => s.sessions);
  const setStore = useStore((s) => s.set);

  const companion = companionById(companionId);
  const lang = langByCode(learnLang);
  const [sheet, setSheet] = useState<null | 'companion' | 'language' | 'correction'>(null);

  // The chosen voice is stored as an id; ask the server for its name (the id is shown until then, or if that fails).
  const [voiceName, setVoiceName] = useState<{ id: string; name: string; state: 'loading' | 'ok' | 'failed' }>({ id: '', name: '', state: 'ok' });
  useEffect(() => {
    if (!tutorVoice) return;
    let on = true;
    setVoiceName({ id: tutorVoice, name: '', state: 'loading' });
    api.voices()
      .then((vs) => { if (on) setVoiceName({ id: tutorVoice, name: (Array.isArray(vs) ? vs.find((v) => v.id === tutorVoice)?.name : '') || '', state: 'ok' }); })
      .catch(() => { if (on) setVoiceName({ id: tutorVoice, name: '', state: 'failed' }); });
    return () => { on = false; };
  }, [tutorVoice]);
  const voiceLabel = !tutorVoice ? t('tutor.ownVoice', { name: companion.name })
    : voiceName.id === tutorVoice && voiceName.name ? voiceName.name
    : voiceName.id === tutorVoice && voiceName.state === 'loading' ? t('tutor.loading')
    : tutorVoice.charAt(0).toUpperCase() + tutorVoice.slice(1);

  const surprise = useMemo(() => {
    const n = dayNumber();
    return interests.length ? interests[n % interests.length] : EASY_TOPICS[n % EASY_TOPICS.length];
  }, [interests]);

  const starters: { label: string; to: string }[] = [
    { label: t('tutor.s.justTalk'), to: live() },
    { label: t('tutor.s.communication'), to: live('Improving my everyday communication') },
    { label: t('tutor.s.interview'), to: '/scenario/interview' },
    { label: t('tutor.s.confidence'), to: live('Building my speaking confidence with easy questions') },
    { label: t('tutor.s.vocabulary'), to: live('Learning new vocabulary and using each new word') },
    { label: t('tutor.s.professional'), to: live('Speaking professionally at work') },
    { label: t('tutor.s.news'), to: live('News and current events') },
    { label: t('tutor.s.dontKnow'), to: live(surprise) },
  ];

  const pickLanguage = (code: LangCode) => {
    const swap: LangCode = code === 'hi' ? 'en' : 'hi';
    setStore(explainLang === code ? { learnLang: code, explainLang: swap } : { learnLang: code });
    void api.saveMe({ learnLang: code }).catch(() => null);   // keeps community matching in step; fine to miss offline
    setSheet(null);
  };

  const recent = sessions.slice(0, 4);

  return (
    <Screen nav>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-2 pb-4">
        <motion.div variants={item} className="mb-1">
          <p className="text-[14px] font-semibold text-muted">{t('tutor.eyebrow')}</p>
          <h1 className="font-display font-extrabold text-[26px] leading-[1.15] tracking-tight">{t.rich('tutor.title', { talk: <span className="text-cyan">{t('tutor.titleTalk')}</span> })}</h1>
        </motion.div>

        {/* hero: current tutor, change chip and the one primary action (same look as Home) */}
        <motion.div variants={item} className="relative isolate overflow-hidden rounded-xl3 bg-cyan h-hero shadow-[0_6px_0_rgb(var(--accent-lip)/0.55)]">
          <Img src={companion.image} className="absolute inset-0 -z-20 w-full h-full object-cover object-[50%_18%]" />
          <span aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgba(8,14,34,0) 25%, rgba(8,14,34,.9) 100%)' }} />
          <motion.button whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); setSheet('companion'); }} aria-label={t('tutor.changeTutor')}
            className="absolute top-3 left-3 min-h-[44px] px-3 rounded-full inline-flex items-center gap-1.5 bg-black/55 text-white font-display font-extrabold text-[13px] backdrop-blur-sm">
            <ArrowLeftRight size={14} />{t('tutor.changeTutor')}
          </motion.button>
          <div className="absolute left-4 right-4 bottom-4 flex items-end gap-3 text-white">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-extrabold tracking-[0.08em] uppercase text-white/75 truncate">{t('tutor.yourTutor', { role: td(companion.role) })}</div>
              <p className="mt-0.5 font-display font-extrabold text-[24px] leading-tight">{companion.name}</p>
              <p className="text-[13px] text-white/80 line-clamp-2">“{companion.intro}”</p>
            </div>
            <motion.button whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); navigate('/live'); }} aria-label={t('tutor.startTalking')}
              className="btn-mint shrink-0 w-[56px] h-[56px] rounded-full grid place-items-center"><Mic size={24} strokeWidth={2.4} /></motion.button>
          </div>
        </motion.div>

        {/* topic picker */}
        <motion.div variants={item} className="mt-2">
          <div className="font-display font-extrabold text-[16px] mb-3">{t('tutor.whatToDo')}</div>
          <div className="grid grid-cols-2 gap-2">
            {starters.map((s) => <Chip key={s.label} className="w-full min-w-0 justify-center text-center !px-3 !rounded-[18px] leading-tight !bg-surface !border-transparent shadow-[var(--card-shadow)] font-semibold" onClick={() => navigate(s.to)}>{s.label}</Chip>)}
          </div>
        </motion.div>

        {/* tutor modes: same tutor, a different job for this call */}
        <motion.div variants={item} className="mt-2" data-testid="coach-modes">
          <div className="font-display font-extrabold text-[16px] mb-3">{t('coach.title')}</div>
          <div className="grid grid-cols-2 gap-2">
            {COACH_MODES.map((m) => {
              const Icon = COACH_ICON[m.icon] ?? Mic;
              return (
                <motion.button key={m.id} whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); navigate(`/live?mode=chat&coach=${m.id}`); }} data-coach={m.id}
                  className="min-h-[68px] rounded-[18px] bg-surface shadow-[var(--card-shadow)] px-3 py-2.5 flex items-center gap-2.5 text-left">
                  <span className="w-9 h-9 shrink-0 rounded-xl bg-cyan/10 text-cyan grid place-items-center"><Icon size={18} /></span>
                  <span className="min-w-0">
                    <span className="block font-display font-extrabold text-[14px] leading-tight">{t(`coach.${m.id}` as Key)}</span>
                    <span className="block text-[12px] text-muted leading-snug [html[lang=hi]_&]:text-[13px]">{t(`coach.${m.id}Sub` as Key)}</span>
                  </span>
                </motion.button>
              );
            })}
          </div>
        </motion.div>

        {/* setup */}
        <motion.div variants={item} className="mt-2">
          <Card className="!py-1.5 !px-3.5 divide-y divide-ink/[0.06]">
            <Row tone="bg-cyan/10 text-cyan" icon={<AudioLines size={18} />} label={t('tutor.voice')} value={voiceLabel} onClick={() => navigate('/voices')} />
            <Row tone="bg-mint/15 text-mint" icon={<Languages size={18} />} label={t('tutor.practising')} value={ln(lang.code) === lang.native ? lang.native : `${ln(lang.code)} · ${lang.native}`} onClick={() => setSheet('language')} />
            <Row tone="bg-amber/15 text-amber" icon={<SlidersHorizontal size={18} />} label={t('tutor.whenHelp')} value={td(correctionModeLabel(correctionMode))} onClick={() => setSheet('correction')} />
          </Card>
        </motion.div>

        {/* history */}
        <motion.div variants={item} className="mt-2">
          <div className="flex items-center justify-between mb-3">
            <div className="font-display font-extrabold text-[16px]">{t('tutor.recent')}</div>
            {sessions.length > recent.length && <button onClick={() => { haptic(); navigate('/timeline'); }} className="min-h-[44px] px-2 text-[13px] font-semibold text-cyan">{t('tutor.seeAll')}</button>}
          </div>
          {recent.length === 0 ? (
            <Card><EmptyState icon={<History size={26} />} title={t('tutor.emptyRecent')} /></Card>
          ) : (
            <div className="space-y-3">
              {recent.map((s) => {
                const who = companionById(s.companionId);
                const mins = Math.max(1, Math.round(s.seconds / 60));
                return (
                  <Card key={s.id} onClick={() => navigate(`/recap/${s.id}`)} className="!rounded-[24px] !p-3 flex items-center gap-3">
                    <MiniOrb size={44} image={who.image}>{who.name[0]}</MiniOrb>
                    <div className="flex-1 min-w-0">
                      <div className="font-display font-bold text-[15px] truncate">{s.topic ? topicText(s.topic) : t('tutor.freeTalk')}</div>
                      <div className="text-[13px] text-muted truncate">{who.name} · {t('goal.minutes', { n: mins })} · {ago(s.date, t)}</div>
                    </div>
                    <ChevronRight size={20} className="text-dim shrink-0" />
                  </Card>
                );
              })}
            </div>
          )}
        </motion.div>
      </motion.div>

      <Sheet open={sheet === 'companion'} onClose={() => setSheet(null)} title={t('tutor.talkWith')}>
        <div className="space-y-2 pb-1">
          {COMPANIONS.map((c) => {
            const on = c.id === companion.id;
            const locked = !!c.pro && membership === 'free';
            return (
              <motion.button key={c.id} whileTap={{ scale: 0.98 }} aria-pressed={on}
                onClick={() => { haptic(); setSheet(null); setStore({ companionId: c.id }); }}
                className={`w-full min-h-[68px] rounded-[22px] px-3 py-2.5 flex items-center gap-3 text-left ${on ? 'bg-cyan/10 border border-cyan/60' : 'bg-surface2 hairline'}`}>
                <MiniOrb size={46} image={c.image} ring={on}>{c.name[0]}</MiniOrb>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-[16px]">{c.name}</div>
                  <div className="text-[13px] text-muted truncate">{td(c.role)}</div>
                </div>
                {on ? <Check size={20} className="text-cyan" /> : locked && !PLAY_BUILD ? <Pill tone="amber">{t('tutor.proPreview')}</Pill> : null}
              </motion.button>
            );
          })}
        </div>
      </Sheet>

      <Sheet open={sheet === 'language'} onClose={() => setSheet(null)} title={t('tutor.langSheet')}>
        <div className="grid grid-cols-2 gap-2 pb-1">
          {LANGUAGES.map((l) => {
            const on = l.code === learnLang;
            return (
              <motion.button key={l.code} whileTap={{ scale: 0.97 }} aria-pressed={on} onClick={() => { haptic(); pickLanguage(l.code); }}
                className={`min-h-[60px] rounded-[20px] px-3 py-2 flex items-center gap-2.5 text-left bg-surface2 ${on ? 'border border-cyan/60' : 'hairline'}`}>
                <Flag code={l.code} tag={l.tag} size={36} className={on ? '!ring-2 !ring-cyan' : ''} />
                <span className="min-w-0">
                  <span className="block font-display font-bold text-[15px] leading-tight truncate">{l.native}</span>
                  <span className="block text-[12px] text-muted truncate">{ln(l.code)}</span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </Sheet>

      <CorrectionModeSheet open={sheet === 'correction'} onClose={() => setSheet(null)} />
    </Screen>
  );
}
