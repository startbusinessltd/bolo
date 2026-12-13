import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, BookOpen, Check, ChevronDown, ChevronLeft, Gamepad2, History, Minus, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Button, EmptyState, Ring, Screen, goBack, item, spring, stagger } from '@/components/ui';
import { companionById } from '@/lib/data';
import { haptic, useStore, type HeatWord, type Session } from '@/lib/store';
import { speak } from '@/lib/voice';
import { fmtDate, useT, type TFn } from '@/lib/i18n';
import { useTopicText } from './parts/LoopCard';

function ago(t: TFn, ts: number) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const days = Math.ceil((d0.getTime() - ts) / 86400000);
  if (days <= 0) return t('timeline.today');
  if (days === 1) return t('timeline.yesterday');
  if (days < 7) return t('timeline.daysAgo', { n: days });
  if (days < 35) return t('timeline.weeksAgo', { n: Math.floor(days / 7) });
  return fmtDate(t.lang, ts);
}
// FEAT-022: the pronunciation number counts only when it was measured (older sessions had a model's guess)
const avgScore = (s: Session) => { if (!s.scores) return null; const v = [s.scores.fluency, s.scores.grammar, ...(s.measured && typeof s.scores.pronunciation === 'number' ? [s.scores.pronunciation] : [])]; return Math.round(v.reduce((a, b) => a + b, 0) / v.length); };
const KIND = { chat: 'timeline.kind.chat', scenario: 'timeline.kind.scenario', story: 'timeline.kind.story', game: 'timeline.kind.game', assessment: 'timeline.kind.assessment' } as const satisfies Record<Session['kind'], string>;

// Colour is never the only signal: each state has its own icon and underline style.
const HEAT = [
  { label: 'timeline.heat.clear', mark: 'text-mint', tint: 'bg-mint/15 text-mint', line: '', Icon: Check },
  { label: 'timeline.heat.almost', mark: 'text-amber', tint: 'bg-amber/15 text-amber', line: 'underline decoration-dashed underline-offset-4', Icon: Minus },
  { label: 'timeline.heat.practise', mark: 'text-rose', tint: 'bg-rose/10 text-rose', line: 'underline decoration-wavy underline-offset-4', Icon: AlertTriangle },
] as const;

const Label = ({ children }: { children: string }) => <div className="text-[11px] font-extrabold tracking-[0.08em] uppercase text-muted">{children}</div>;

function Heatmap({ heat, lang }: { heat: HeatWord[]; lang: string }) {
  const t = useT();
  return (
    <div>
      <div className="flex items-center justify-between mb-2.5">
        <Label>{t('timeline.heatTitle')}</Label>
        <Volume2 size={14} className="text-muted" aria-hidden />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {heat.slice(0, 36).map((h, i) => {
          const k = HEAT[h.s] ?? HEAT[0];
          return (
            <motion.button key={i} whileTap={{ scale: 0.93 }} transition={spring} onClick={() => { haptic(); void speak(h.w, { lang }); }} aria-label={t('timeline.heatAria', { word: h.w, state: t(k.label) })}
              className={`min-h-[44px] px-2.5 rounded-[10px] inline-flex items-center gap-1 font-display font-bold text-[16px] ${k.tint}`}>
              <k.Icon size={12} aria-hidden strokeWidth={3} /><span className={k.line}>{h.w}</span>
            </motion.button>
          );
        })}
      </div>
      <div className="flex gap-4 mt-3 text-[12px] font-bold text-muted">
        {HEAT.map((k) => <span key={k.label} className="inline-flex items-center gap-1"><k.Icon size={13} aria-hidden className={k.mark} /><span className={k.line}>{t(k.label)}</span></span>)}
      </div>
    </div>
  );
}

function Detail({ s, lang, name }: { s: Session; lang: string; name: string }) {
  const navigate = useNavigate();
  const t = useT();
  const turns = s.transcript.slice(-12);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="pt-3 mt-3 border-t border-line/10 flex flex-col gap-5">
      {s.scores ? (
        <div className="flex justify-around">
          <Ring value={s.scores.fluency} size={64} stroke={7} label={t('timeline.fluency')} />
          <Ring value={s.scores.grammar} size={64} stroke={7} label={t('timeline.grammar')} />
          {s.measured && typeof s.scores.pronunciation === 'number' && <Ring value={s.scores.pronunciation} size={64} stroke={7} label={t('timeline.clarity')} />}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-[14px] text-muted">{t('timeline.notAnalysed')}</p>
          <Button variant="soft" icon={<ArrowRight size={18} />} onClick={() => navigate('/recap/' + s.id)}>{t('timeline.viewRecap')}</Button>
        </div>
      )}
      {s.summary && <p className="text-[14px] text-muted leading-relaxed">{s.summary}</p>}
      {s.measured && s.heat && s.heat.length > 0 && <Heatmap heat={s.heat} lang={lang} />}
      {s.fixes && s.fixes.length > 0 && (
        <div>
          <div className="mb-2.5"><Label>{t('timeline.fixes')}</Label></div>
          <ul className="flex flex-col gap-2">
            {s.fixes.map((f, i) => (
              <li key={i} className="rounded-[18px] bg-surface2 p-3 text-[14px]">
                <div className="flex items-start gap-2 text-muted"><AlertTriangle size={15} className="mt-0.5 shrink-0 text-rose" aria-hidden /><span className="line-through decoration-rose/70">{f.wrong}</span></div>
                <div className="flex items-start gap-2 text-ink font-semibold mt-1"><Check size={15} className="mt-0.5 shrink-0 text-mint" aria-hidden />{f.right}</div>
                {f.note && <div className="text-[13px] text-muted mt-1.5 pl-[23px]">{f.note}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {turns.length > 0 && (
        <div>
          <div className="mb-2.5"><Label>{t('timeline.transcript')}</Label></div>
          <div className="max-h-[260px] overflow-y-auto no-scrollbar flex flex-col gap-2" tabIndex={0} aria-label={t('timeline.transcript')}>
            {turns.map((turn, i) => (
              <div key={i} className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14px] leading-snug text-ink ${turn.role === 'user' ? 'self-end bg-cyan/10' : 'self-start bg-surface2'}`}>
                <div className="text-[12px] text-muted font-semibold mb-0.5">{turn.role === 'user' ? t('timeline.you') : name}</div>
                {turn.content}
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

export default function Timeline() {
  const t = useT();
  const topicText = useTopicText();
  const navigate = useNavigate();
  const sessions = useStore((s) => s.sessions);
  const learnLang = useStore((s) => s.learnLang);
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState<string | null>(null);

  const filters = useMemo(() => {
    const ids = Array.from(new Set(sessions.map((s) => s.companionId)));
    return [{ id: 'all', label: t('timeline.all') }, ...ids.map((id) => ({ id: 'c:' + id, label: companionById(id).name })), { id: 'story', label: t('timeline.stories') }, { id: 'game', label: t('timeline.games') }];
  }, [sessions, t]);
  const list = useMemo(() => sessions.filter((s) => filter === 'all' || (filter.startsWith('c:') ? s.companionId === filter.slice(2) : s.kind === filter)), [sessions, filter]);

  const heading = (
    <div className="flex items-center gap-3.5">
      <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label={t('timeline.back')} className="glass w-11 h-11 rounded-[14px] grid place-items-center shrink-0"><ChevronLeft size={22} /></motion.button>
      <div className="min-w-0">
        <h1 className="font-display font-extrabold text-[24px] leading-tight tracking-tight">{t('timeline.title')}</h1>
        {sessions.length > 0 && <p className="text-[13px] text-muted">{t.plural('timeline.count', list.length)}</p>}
      </div>
    </div>
  );

  if (sessions.length === 0) {
    return (
      <Screen>
        <div className="pt-1">{heading}</div>
        <EmptyState icon={<History size={26} />} title={t('timeline.emptyTitle')} action={t('timeline.startTalking')} onAction={() => navigate('/live')} />
      </Screen>
    );
  }

  return (
    <Screen pad={false}>
      <div className="px-5 pt-1 pb-4">{heading}</div>
      <div className="flex gap-3.5 overflow-x-auto no-scrollbar px-5 pt-1 pb-4" role="group" aria-label={t('timeline.filter')}>
        {filters.map((f) => {
          const on = filter === f.id;
          const c = f.id.startsWith('c:') ? companionById(f.id.slice(2)) : null;
          return (
            <motion.button key={f.id} whileTap={{ scale: 0.94 }} transition={spring} aria-pressed={on} onClick={() => { haptic(); setFilter(f.id); setOpen(null); }}
              className={`shrink-0 flex flex-col items-center gap-1.5 text-[12px] font-bold min-w-[54px] ${on ? 'text-ink' : 'text-muted'}`}>
              {c ? (
                <span className={`rounded-full ${on ? 'ring-[3px] ring-amber ring-offset-2 ring-offset-bg' : ''}`}><MiniOrb image={c.image} size={50}>{c.name[0]}</MiniOrb></span>
              ) : (
                <span className={`w-[50px] h-[50px] rounded-full grid place-items-center font-display font-extrabold text-[13px] ${on ? 'bg-amber text-white' : 'glass text-ink'}`}>
                  {f.id === 'all' ? t('timeline.all') : f.id === 'story' ? <BookOpen size={20} aria-hidden /> : <Gamepad2 size={20} aria-hidden />}
                </span>
              )}
              {f.label}
            </motion.button>
          );
        })}
      </div>
      <motion.div key={filter} variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 px-5 pb-8">
        {list.length === 0 && <p className="text-muted text-center py-10">{t('timeline.nothing')}</p>}
        {list.map((s) => {
          const c = companionById(s.companionId);
          const score = avgScore(s);
          const on = open === s.id;
          return (
            <motion.div key={s.id} variants={item} layout="position">
              <motion.div layout transition={spring} style={{ borderRadius: 24 }} className={`glass p-3.5 border-[1.5px] ${on ? '!border-cyan/40' : ''}`}>
                <motion.button layout="position" onClick={() => { haptic(); setOpen(on ? null : s.id); }} aria-expanded={on} className="w-full min-h-[48px] flex items-center gap-3 text-left">
                  <MiniOrb image={c.image} size={46}>{c.name[0]}</MiniOrb>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-extrabold text-[16px] truncate">{s.topic ? topicText(s.topic) : t(KIND[s.kind])}</span>
                    <span className="block text-[13px] text-muted truncate">{c.name} · {ago(t, s.date)} · {t('timeline.min', { n: Math.max(1, Math.round(s.seconds / 60)) })} · {t(KIND[s.kind])}</span>
                  </span>
                  {score !== null
                    ? <span aria-label={t('timeline.avgAria', { n: score })} className={`shrink-0 px-2.5 py-1.5 rounded-[12px] font-display font-extrabold text-[15px] tabular-nums ${score >= 70 ? 'bg-mint/15 text-mint' : 'bg-amber/15 text-amber'}`}>{score}</span>
                    : <span className="shrink-0 px-2.5 py-1.5 rounded-[12px] bg-cyan/10 text-cyan text-[12px] font-bold">{t('timeline.new')}</span>}
                  <motion.span animate={{ rotate: on ? 180 : 0 }} transition={spring} className="text-dim shrink-0"><ChevronDown size={18} /></motion.span>
                </motion.button>
                <AnimatePresence initial={false}>{on && <Detail key="d" s={s} lang={learnLang} name={c.name} />}</AnimatePresence>
              </motion.div>
            </motion.div>
          );
        })}
      </motion.div>
    </Screen>
  );
}
