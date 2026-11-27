import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Check, ChevronDown, History, Minus, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MiniOrb } from '@/components/Orb';
import { Button, Card, Chip, EmptyState, Ring, Screen, Title, item, spring, stagger } from '@/components/ui';
import { companionById } from '@/lib/data';
import { haptic, useStore, type HeatWord, type Session } from '@/lib/store';
import { speak } from '@/lib/voice';

function ago(ts: number) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const days = Math.ceil((d0.getTime() - ts) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 35) return `${Math.floor(days / 7)} wk ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
const avgScore = (s: Session) => (s.scores ? Math.round((s.scores.fluency + s.scores.grammar + s.scores.pronunciation) / 3) : null);
const KIND: Record<Session['kind'], string> = { chat: 'Chat', scenario: 'Scenario', story: 'Story', game: 'Game', assessment: 'Level check' };

// Colour is never the only signal: each state has its own icon and underline style.
const HEAT = [
  { label: 'Clear', mark: 'text-mint', line: '', Icon: Check },
  { label: 'Almost', mark: 'text-amber', line: 'underline decoration-dashed underline-offset-4', Icon: Minus },
  { label: 'Practise', mark: 'text-rose', line: 'underline decoration-wavy underline-offset-4', Icon: AlertTriangle },
] as const;

const Label = ({ children }: { children: string }) => <div className="font-display font-bold text-[15px]">{children}</div>;

function Heatmap({ heat, lang }: { heat: HeatWord[]; lang: string }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2.5">
        <Label>Pronunciation</Label>
        <span className="text-[12px] text-muted flex items-center gap-1"><Volume2 size={13} /> Tap a word</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {heat.slice(0, 36).map((h, i) => {
          const k = HEAT[h.s] ?? HEAT[0];
          return (
            <motion.button key={i} whileTap={{ scale: 0.93 }} transition={spring} onClick={() => { haptic(); void speak(h.w, { lang }); }} aria-label={`${h.w}: ${k.label}. Tap to hear`}
              className="min-h-[44px] px-3 rounded-full hairline bg-surface2 text-ink inline-flex items-center gap-1.5 text-[14px]">
              <k.Icon size={13} aria-hidden className={k.mark} /><span className={k.line}>{h.w}</span>
            </motion.button>
          );
        })}
      </div>
      <div className="flex gap-4 mt-3 text-[12px] text-muted">
        {HEAT.map((k) => <span key={k.label} className="inline-flex items-center gap-1"><k.Icon size={13} aria-hidden className={k.mark} /><span className={k.line}>{k.label}</span></span>)}
      </div>
    </div>
  );
}

function Detail({ s, lang, name }: { s: Session; lang: string; name: string }) {
  const navigate = useNavigate();
  const turns = s.transcript.slice(-12);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="pt-4 mt-4 border-t border-line/10 flex flex-col gap-5">
      {s.scores ? (
        <div className="flex justify-around">
          <Ring value={s.scores.fluency} size={64} stroke={7} label="Fluency" />
          <Ring value={s.scores.grammar} size={64} stroke={7} label="Grammar" />
          <Ring value={s.scores.pronunciation} size={64} stroke={7} label="Pronunciation" />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-[14px] text-muted">This chat has not been analysed yet.</p>
          <Button variant="soft" icon={<ArrowRight size={18} />} onClick={() => navigate('/recap/' + s.id)}>View recap</Button>
        </div>
      )}
      {s.summary && <p className="text-[14px] text-muted leading-relaxed">{s.summary}</p>}
      {s.heat && s.heat.length > 0 && <Heatmap heat={s.heat} lang={lang} />}
      {s.fixes && s.fixes.length > 0 && (
        <div>
          <div className="mb-2.5"><Label>Fixes</Label></div>
          <ul className="flex flex-col gap-2">
            {s.fixes.map((f, i) => (
              <li key={i} className="rounded-2xl bg-surface2 hairline p-3 text-[14px]">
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
          <div className="mb-2.5"><Label>Transcript</Label></div>
          <div className="max-h-[260px] overflow-y-auto no-scrollbar flex flex-col gap-2" tabIndex={0} aria-label="Transcript">
            {turns.map((t, i) => (
              <div key={i} className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14px] leading-snug text-ink ${t.role === 'user' ? 'self-end bg-cyan/15' : 'self-start bg-surface2 hairline'}`}>
                <div className="text-[12px] text-muted font-semibold mb-0.5">{t.role === 'user' ? 'You' : name}</div>
                {t.content}
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

export default function Timeline() {
  const navigate = useNavigate();
  const sessions = useStore((s) => s.sessions);
  const learnLang = useStore((s) => s.learnLang);
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState<string | null>(null);

  const filters = useMemo(() => {
    const ids = Array.from(new Set(sessions.map((s) => s.companionId)));
    return [{ id: 'all', label: 'All' }, ...ids.map((id) => ({ id: 'c:' + id, label: companionById(id).name })), { id: 'story', label: 'Stories' }, { id: 'game', label: 'Games' }];
  }, [sessions]);
  const list = useMemo(() => sessions.filter((s) => filter === 'all' || (filter.startsWith('c:') ? s.companionId === filter.slice(2) : s.kind === filter)), [sessions, filter]);

  const heading = <Title lead="Every conversation">Your <em>timeline</em></Title>;

  if (sessions.length === 0) {
    return (
      <Screen back>
        <div className="pt-1">{heading}</div>
        <EmptyState icon={<History size={26} />} title="Your conversations will line up here" action="Start talking" onAction={() => navigate('/live')} />
      </Screen>
    );
  }

  return (
    <Screen back pad={false}>
      <div className="px-5 pt-1 pb-4">{heading}</div>
      <div className="flex gap-2 overflow-x-auto no-scrollbar px-5 pb-4" role="group" aria-label="Filter conversations">
        {filters.map((f) => <Chip key={f.id} active={filter === f.id} onClick={() => { setFilter(f.id); setOpen(null); }} className="shrink-0">{f.label}</Chip>)}
      </div>
      <motion.div key={filter} variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 px-5 pb-8">
        {list.length === 0 && <p className="text-muted text-center py-10">Nothing here yet.</p>}
        {list.map((s) => {
          const c = companionById(s.companionId);
          const score = avgScore(s);
          const on = open === s.id;
          return (
            <motion.div key={s.id} variants={item} layout="position">
              <Card layout transition={spring} style={{ borderRadius: 28 }} glow={on}>
                <motion.button layout="position" onClick={() => { haptic(); setOpen(on ? null : s.id); }} aria-expanded={on} className="w-full min-h-[48px] flex items-center gap-3 text-left">
                  <MiniOrb image={c.image} size={48}>{c.name[0]}</MiniOrb>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-bold text-[16px] truncate">{s.topic || KIND[s.kind]}</span>
                    <span className="block text-[13px] text-muted truncate">{ago(s.date)} · {Math.max(1, Math.round(s.seconds / 60))} min · {KIND[s.kind]}</span>
                  </span>
                  {score !== null
                    ? <span className="text-right shrink-0"><span className="block font-display font-extrabold text-[28px] text-ink tabular-nums leading-none">{score}</span><span className="block text-[12px] text-muted mt-0.5">avg</span></span>
                    : <span className="text-[12px] font-semibold text-cyan shrink-0">New</span>}
                  <motion.span animate={{ rotate: on ? 180 : 0 }} transition={spring} className="text-dim shrink-0"><ChevronDown size={18} /></motion.span>
                </motion.button>
                <AnimatePresence initial={false}>{on && <Detail key="d" s={s} lang={learnLang} name={c.name} />}</AnimatePresence>
              </Card>
            </motion.div>
          );
        })}
      </motion.div>
    </Screen>
  );
}
