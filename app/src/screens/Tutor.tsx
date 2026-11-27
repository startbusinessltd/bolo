import { motion } from 'framer-motion';
import { ArrowLeftRight, AudioLines, Check, ChevronRight, History, Languages, Mic, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Aurora, Button, Card, Chip, EmptyState, IconBadge, PhotoCard, Pill, Screen, Sheet, Title, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { COMPANIONS, LANGUAGES, companionById, langByCode, type LangCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { CorrectionModeSheet, correctionModeLabel } from './parts/TutorParts';

/** Easy topics for "I don't know what to talk about" when no interests are saved. One per day. */
const EASY_TOPICS = ['My favourite food', 'A place I want to visit', 'My daily routine', 'A movie I enjoyed', 'My best friend', 'What I do on weekends', 'My home town'];
const dayNumber = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

const live = (topic?: string) => `/live?mode=chat${topic ? `&topic=${encodeURIComponent(topic)}` : ''}`;

function ago(t: number) {
  const d = Math.floor((Date.now() - t) / 86400000);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function Row({ icon, label, value, onClick }: { icon: ReactNode; label: string; value: string; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => { haptic(); onClick(); }} className="w-full min-h-[56px] flex items-center gap-3 text-left">
      <IconBadge tone="soft" size={40}>{icon}</IconBadge>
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
  const voiceLabel = !tutorVoice ? `${companion.name}'s own voice`
    : voiceName.id === tutorVoice && voiceName.name ? voiceName.name
    : voiceName.id === tutorVoice && voiceName.state === 'loading' ? 'Loading…'
    : tutorVoice.charAt(0).toUpperCase() + tutorVoice.slice(1);

  const surprise = useMemo(() => {
    const n = dayNumber();
    return interests.length ? interests[n % interests.length] : EASY_TOPICS[n % EASY_TOPICS.length];
  }, [interests]);

  const starters: { label: string; to: string }[] = [
    { label: 'Just talk to me', to: live() },
    { label: 'Improve my communication', to: live('Improving my everyday communication') },
    { label: 'Practise an interview', to: '/scenario/interview' },
    { label: 'Build my confidence', to: live('Building my speaking confidence with easy questions') },
    { label: 'Learn new vocabulary', to: live('Learning new vocabulary and using each new word') },
    { label: 'Speak professionally', to: live('Speaking professionally at work') },
    { label: 'Talk about the news', to: live('News and current events') },
    { label: "I don't know what to talk about", to: live(surprise) },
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
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-3 pb-6">
        <motion.div variants={item} className="mb-2">
          <Title lead="Your AI tutor, always free to talk">Let's <em>talk</em></Title>
        </motion.div>

        {/* hero: current tutor + the one primary action */}
        <motion.div variants={item}>
          <PhotoCard image={companion.image} side="right" minH={176}>
            <div className="max-w-[64%]">
              <p className="text-[13px] font-medium text-muted">Your tutor</p>
              <p className="mt-0.5 font-display font-extrabold text-[24px] leading-tight">{companion.name}</p>
              <p className="text-[13px] text-muted truncate">{companion.role}</p>
            </div>
            <div className="mt-3">
              <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={() => { haptic(); setSheet('companion'); }} aria-label="Change tutor"
                className="min-h-[44px] px-4 rounded-full inline-flex items-center gap-1.5 border border-ink/25 bg-surface text-ink font-semibold text-[13px] whitespace-nowrap">
                <ArrowLeftRight size={15} />Change tutor
              </motion.button>
            </div>
          </PhotoCard>
        </motion.div>
        <motion.div variants={item}>
          <Button icon={<Mic size={18} />} onClick={() => navigate('/live')}>Start talking</Button>
        </motion.div>

        {/* topic picker */}
        <motion.div variants={item} className="mt-2">
          <div className="font-display font-bold text-[16px] mb-3">What would you like to do?</div>
          <div className="flex flex-wrap gap-2">
            {starters.map((s) => <Chip key={s.label} onClick={() => navigate(s.to)}>{s.label}</Chip>)}
          </div>
        </motion.div>

        {/* setup */}
        <motion.div variants={item} className="mt-2">
          <Card className="!py-2 divide-y divide-ink/10">
            <Row icon={<AudioLines size={18} />} label="Voice" value={voiceLabel} onClick={() => navigate('/voices')} />
            <Row icon={<Languages size={18} />} label="Language you are practising" value={`${lang.name} · ${lang.native}`} onClick={() => setSheet('language')} />
            <Row icon={<SlidersHorizontal size={18} />} label="When I help you" value={correctionModeLabel(correctionMode)} onClick={() => setSheet('correction')} />
          </Card>
        </motion.div>

        {/* history */}
        <motion.div variants={item} className="mt-2">
          <div className="flex items-center justify-between mb-3">
            <div className="font-display font-bold text-[16px]">Recent talks</div>
            {sessions.length > recent.length && <button onClick={() => { haptic(); navigate('/timeline'); }} className="min-h-[44px] px-2 text-[13px] font-semibold text-cyan">See all</button>}
          </div>
          {recent.length === 0 ? (
            <Card><EmptyState icon={<History size={26} />} title="Your talks will appear here after your first conversation." /></Card>
          ) : (
            <div className="space-y-3">
              {recent.map((s) => {
                const who = companionById(s.companionId);
                const mins = Math.max(1, Math.round(s.seconds / 60));
                return (
                  <Card key={s.id} onClick={() => navigate(`/recap/${s.id}`)} className="flex items-center gap-3">
                    <MiniOrb size={44} image={who.image}>{who.name[0]}</MiniOrb>
                    <div className="flex-1 min-w-0">
                      <div className="font-display font-bold text-[15px] truncate">{s.topic || 'Free talk'}</div>
                      <div className="text-[13px] text-muted truncate">{who.name} · {mins} min · {ago(s.date)}</div>
                    </div>
                    <ChevronRight size={20} className="text-dim shrink-0" />
                  </Card>
                );
              })}
            </div>
          )}
        </motion.div>
      </motion.div>

      <Sheet open={sheet === 'companion'} onClose={() => setSheet(null)} title="Talk with">
        <div className="space-y-2 pb-1">
          {COMPANIONS.map((c) => {
            const on = c.id === companion.id;
            const locked = !!c.pro && membership === 'free';
            return (
              <motion.button key={c.id} whileTap={{ scale: 0.98 }} aria-pressed={on}
                onClick={() => { haptic(); setSheet(null); if (locked) navigate('/membership'); else setStore({ companionId: c.id }); }}
                className={`w-full min-h-[68px] rounded-[22px] px-3 py-2.5 flex items-center gap-3 text-left bg-surface2 ${on ? 'border border-cyan/60' : 'hairline'}`}>
                <MiniOrb size={46} image={c.image} ring={on}>{c.name[0]}</MiniOrb>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-[16px]">{c.name}</div>
                  <div className="text-[13px] text-muted truncate">{c.role}</div>
                </div>
                {on ? <Check size={20} className="text-cyan" /> : locked ? <Pill tone="amber">Pro</Pill> : null}
              </motion.button>
            );
          })}
        </div>
      </Sheet>

      <Sheet open={sheet === 'language'} onClose={() => setSheet(null)} title="Language to practise">
        <div className="grid grid-cols-2 gap-2 pb-1">
          {LANGUAGES.map((l) => {
            const on = l.code === learnLang;
            return (
              <motion.button key={l.code} whileTap={{ scale: 0.97 }} aria-pressed={on} onClick={() => { haptic(); pickLanguage(l.code); }}
                className={`min-h-[60px] rounded-[20px] px-3 py-2 flex items-center gap-2.5 text-left bg-surface2 ${on ? 'border border-cyan/60' : 'hairline'}`}>
                <span className={`w-9 h-9 rounded-full grid place-items-center font-display font-bold text-[12px] shrink-0 ${on ? 'grad-btn' : 'bg-cyan/15 text-cyan'}`}>{l.tag}</span>
                <span className="min-w-0">
                  <span className="block font-display font-bold text-[15px] leading-tight truncate">{l.native}</span>
                  <span className="block text-[12px] text-muted truncate">{l.name}</span>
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
