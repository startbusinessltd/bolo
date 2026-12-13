// Shared pieces for the Tutor area: correction-mode sheet, in-call help cards, plan helpers, a small trend line.
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Check, ChevronDown, ChevronRight, ClipboardCheck, Drama, GraduationCap, Layers, Mic, PencilLine, SpellCheck, Volume2, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Chip, IconButton, Sheet, spring } from '@/components/ui';
import type { Plan, PlanDay, Teach } from '@/lib/api';
import { CORRECTION_MODES, QUIZ_GAMES, SCENARIOS } from '@/lib/data';
import { dueVocab, haptic, useStore, type Correction } from '@/lib/store';
import { NATIVE_FONT } from './CoreExplainSheet';
import { CORR_TEXT } from './SettingsParts';
import { t as tNow, translate, useT, type Key } from '@/lib/i18n';
import type { CorrectionMode } from '@/lib/store';

const DAY = 86400000;
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// ------------------------------------------------------------------ correction preference

export const correctionModeLabel = (id: string) => tNow((CORR_TEXT[id as CorrectionMode] ?? CORR_TEXT.after)[0]);   // in the app language

/** Pick when the tutor brings up a better way to say something. Saves straight to settings. */
export function CorrectionModeSheet({ open, onClose, note }: { open: boolean; onClose: () => void; note?: string }) {
  const mode = useStore((s) => s.settings.correctionMode);
  const setSettings = useStore((s) => s.setSettings);
  const tl = useT();
  return (
    <Sheet open={open} onClose={onClose} title={tl('talk.corr.title')}>
      <div className="space-y-2 pb-1" role="radiogroup" aria-label={tl('profile.corrPref')}>
        {CORRECTION_MODES.map((m) => {
          const on = m.id === mode;
          return (
            <motion.button key={m.id} role="radio" aria-checked={on} whileTap={{ scale: 0.98 }} transition={spring}
              onClick={() => { haptic(); setSettings({ correctionMode: m.id }); onClose(); }}
              className={`w-full min-h-[64px] rounded-[22px] px-4 py-2.5 flex items-center gap-3 text-left bg-surface2 ${on ? 'border border-cyan/60' : 'hairline'}`}>
              <div className="flex-1 min-w-0">
                <div className="font-display font-bold text-[16px]">{tl(CORR_TEXT[m.id as CorrectionMode][0])}</div>
                <div className="text-[13px] text-muted">{tl(CORR_TEXT[m.id as CorrectionMode][1])}</div>
              </div>
              {on && <Check size={20} className="text-cyan shrink-0" />}
            </motion.button>
          );
        })}
      </div>
      {note && <p className="mt-3 text-[13px] text-muted">{note}</p>}
    </Sheet>
  );
}

// ------------------------------------------------------------------ in-call cards

/** Supportive correction card: what was said → a natural version, why, plus optional "more natural" and pronunciation tips. Tap it to learn why. */
export function CorrectionCard({ correction, onDismiss, onExplain }: { correction: Correction; onDismiss: () => void; onExplain: () => void }) {
  const tl = useT();
  return (
    <div className="btn-mango rounded-[20px] pl-3 pr-1.5 py-2.5 flex items-start gap-2" role="status">
      <button onClick={() => { haptic(); onExplain(); }} aria-label={tl('talk.corr.explainAria', { wrong: correction.wrong, right: correction.right })} className="flex-1 min-w-0 min-h-[44px] flex items-start gap-3 text-left">
        <span className="w-9 h-9 rounded-[11px] bg-black/10 grid place-items-center shrink-0 mt-0.5"><PencilLine size={17} strokeWidth={2.6} /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-extrabold text-[15px] leading-snug">
            <s className="opacity-70">{correction.wrong}</s><span className="mx-1.5">→</span>{correction.right}
          </span>
          {correction.note && <span className="block mt-0.5 text-[12px] font-semibold leading-snug" style={NATIVE_FONT}>{correction.note}</span>}
          {correction.better && <span className="block mt-1 text-[12px] leading-snug"><span className="font-extrabold">{tl('talk.corr.natural')} </span>{correction.better}</span>}
          {correction.say && (
            <span className="mt-1 text-[12px] leading-snug flex items-start gap-1.5">
              <Volume2 size={13} className="shrink-0 mt-[2px]" /><span><span className="font-extrabold">{tl('talk.corr.sayLike')} </span>{correction.say}</span>
            </span>
          )}
          <span className="mt-1 text-[12px] font-extrabold inline-flex items-center gap-0.5"><BookOpen size={13} className="mr-1" />{tl('talk.corr.learnWhy')}<ChevronRight size={14} strokeWidth={3} /></span>
        </span>
      </button>
      <button onClick={() => { haptic(); onDismiss(); }} aria-label={tl('talk.corr.dismiss')} title={tl('talk.corr.dismiss')} className="w-11 h-11 -my-0.5 rounded-full grid place-items-center shrink-0 hover:bg-black/10"><X size={18} strokeWidth={2.6} /></button>
    </div>
  );
}

/** "Explained" card for a language question the learner asked. Starts compact; never blocks the call. */
export function TeachCard({ teach, onDismiss, onPractice }: { teach: Teach; onDismiss: () => void; onPractice: (line: string) => void }) {
  const [open, setOpen] = useState(false);
  const tl = useT();
  const more = teach.points.length > 1 || teach.examples.length > 0;
  return (
    <div className="glass rounded-[24px] p-4" role="status">
      <div className="flex items-start gap-2">
        <span className="w-8 h-8 rounded-full grid place-items-center bg-cyan/15 text-cyan shrink-0"><GraduationCap size={17} /></span>
        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-semibold text-cyan">{tl('talk.teach.explained')}</div>
          <div className="font-display font-bold text-[16px] leading-snug" style={NATIVE_FONT}>{teach.title}</div>
        </div>
        <IconButton label={tl('talk.teach.dismiss')} onClick={onDismiss} className="-mt-1 -mr-1"><X size={18} /></IconButton>
      </div>

      <div className={open ? 'max-h-[38vh] overflow-y-auto no-scrollbar' : ''}>
        {teach.points.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {(open ? teach.points : teach.points.slice(0, 1)).map((p, i) => (
              <li key={i} className="flex items-start gap-2 text-[14px] leading-snug text-ink/90" style={NATIVE_FONT}>
                <span className="w-1.5 h-1.5 rounded-full bg-cyan shrink-0 mt-[7px]" />
                <span className={open ? '' : 'line-clamp-2'}>{p}</span>
              </li>
            ))}
          </ul>
        )}
        <AnimatePresence initial={false}>
          {open && teach.examples.length > 0 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3 space-y-1.5">
              <div className="text-[12px] font-semibold text-muted">{tl('talk.teach.examples')}</div>
              {teach.examples.slice(0, 4).map((ex, i) => (
                <div key={i} className="hairline bg-surface2 rounded-[16px] px-3 py-2 text-[14px] font-medium" style={NATIVE_FONT}>{ex}</div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        {teach.practice && (
          <div className="mt-3 rounded-[18px] bg-surface2 hairline px-3 py-2.5">
            <div className="text-[12px] font-semibold text-cyan">{tl('talk.teach.yourTurn')}</div>
            <div className="mt-0.5 text-[15px] font-bold leading-snug" style={NATIVE_FONT}>{teach.practice}</div>
          </div>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2">
        {teach.practice && <Chip className="!text-cyan !border-cyan/60 font-semibold" icon={<Mic size={16} />} onClick={() => onPractice(teach.practice)}>{tl('talk.teach.sayLine')}</Chip>}
        {more && <Chip icon={<ChevronDown size={16} className={open ? 'rotate-180' : ''} />} onClick={() => setOpen((v) => !v)}>{open ? tl('talk.teach.less') : tl('talk.teach.more')}</Chip>}
      </div>
    </div>
  );
}

/** Keep only a well-formed teach block (the model can return partial JSON). */
export function cleanTeach(t: Teach | null | undefined): Teach | null {
  if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && !!v.trim()) : []);
  const points = list(t.points), examples = list(t.examples);
  const practice = typeof t.practice === 'string' ? t.practice.trim() : '';
  if (!points.length && !examples.length && !practice) return null;
  return { title: t.title.trim(), points, examples, practice };
}

// ------------------------------------------------------------------ learning plan helpers

export const PLAN_KIND: Record<PlanDay['kind'], { label: string; Icon: LucideIcon }> = {
  // getters: the label is read in the app language each time it is shown
  talk: { get label() { return tNow('talk.plan.talk'); }, Icon: Mic },
  vocab: { get label() { return tNow('talk.plan.vocab'); }, Icon: Layers },
  quiz: { get label() { return tNow('talk.plan.quiz'); }, Icon: SpellCheck },
  scenario: { get label() { return tNow('talk.plan.scenario'); }, Icon: Drama },
  assessment: { get label() { return tNow('talk.plan.assessment'); }, Icon: ClipboardCheck },
};

/** Scenario slugs the server's plan template sends (server/progress.js) → ids in SCENARIOS. */
const SCENARIO_SLUGS: Record<string, string> = { 'job-interview': 'interview', 'airport-check-in': 'airport', 'ordering-food': 'cafe', 'speaking-test': 'ielts', 'group-discussion': 'gd', 'hr-round': 'hr', 'team-standup': 'standup', 'shopping-trip': 'shopping' };
/** The role-play a plan slug means: an id, a known slug, or a slug that names one ("hotel-check-in" → hotel). Null when there is none. */
function scenarioFor(ref: string): string | null {
  const slug = (ref || '').trim().toLowerCase();
  const words = slug.split(/[^a-z]+/);
  return SCENARIOS.find((s) => s.id === slug)?.id ?? SCENARIO_SLUGS[slug] ?? SCENARIOS.find((s) => words.includes(s.id))?.id ?? null;
}

/** Titles of the sample week, shown in the app language. */
const SAMPLE: Key[] = ['talk.sample.day', 'talk.sample.words', 'talk.sample.grammar', 'talk.sample.cafe', 'talk.sample.pronounce', 'talk.sample.weekend', 'talk.sample.daily'];
/** The tutor is always given the English topic: a translated sample title is turned back. */
const englishTitle = (title: string) => { const k = SAMPLE.find((x) => translate('hi', x) === title); return k ? translate('en', k) : title; };

/** Where a plan day starts. A day with no matching activity becomes a tutor talk on that day's title. */
export function planRoute(d: PlanDay): string {
  const talk = `/live?mode=chat&topic=${encodeURIComponent(englishTitle(d.title))}`;
  switch (d.kind) {
    // word practice needs saved words that are due; without any, the tutor talks about that day's words instead
    case 'vocab': return dueVocab(useStore.getState().vocab).length ? '/vocab' : talk;
    // the server sends a skill name for quiz days; map it to the game that trains that skill
    case 'quiz': return `/quiz/${QUIZ_GAMES.some((g) => g.id === d.ref) ? d.ref : ({ vocabulary: 'vocab', pronunciation: 'pronounce', listening: 'listen', speaking: 'daily' } as Record<string, string>)[d.ref] || 'grammar'}`;
    case 'scenario': { const id = scenarioFor(d.ref); return id ? `/scenario/${id}` : talk; }
    case 'assessment': return '/assessment';
    default: return talk;
  }
}

/** Whole days since the plan was created (0 = its first day; ≥ days.length = the week is over). */
export const planDayIndex = (plan: Plan) => Math.max(0, Math.round((startOfDay(Date.now()) - startOfDay(plan.createdAt || Date.now())) / DAY));

export const nextPlanDay = (plan: Plan): PlanDay | null => plan.days.find((d) => !d.done) ?? null;

/** True when the answer looks like a usable plan. */
export const isPlan = (p: unknown): p is Plan => !!p && Array.isArray((p as Plan).days) && (p as Plan).days.length > 0 && (p as Plan).days.every((d) => d && typeof d.title === 'string' && typeof d.kind === 'string');

/** Sample week used only when the server cannot be reached (read-only). Starts on Monday of this week. */
export function localPlan(): Plan {
  const s = useStore.getState();
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const m = s.intensity;
  const days: Omit<PlanDay, 'day' | 'done'>[] = [
    { title: tNow('talk.sample.day'), kind: 'talk', ref: '', minutes: m },
    { title: tNow('talk.sample.words'), kind: 'vocab', ref: '', minutes: 5 },
    { title: tNow('talk.sample.grammar'), kind: 'quiz', ref: 'grammar', minutes: 5 },
    { title: tNow('talk.sample.cafe'), kind: 'scenario', ref: 'cafe', minutes: 5 },
    { title: tNow('talk.sample.pronounce'), kind: 'quiz', ref: 'pronounce', minutes: 5 },
    { title: tNow('talk.sample.weekend'), kind: 'talk', ref: '', minutes: m },
    { title: tNow('talk.sample.daily'), kind: 'quiz', ref: 'daily', minutes: 5 },
  ];
  return { week: 0, createdAt: monday.getTime(), focus: s.dna?.focus || tNow('talk.sample.focus'), days: days.map((d, i) => ({ ...d, day: i + 1, done: false })) };
}

// ------------------------------------------------------------------ small trend line

/** Accent line for a short series of 0–100 scores (oldest first). */
export function TrendLine({ values, label }: { values: number[]; label: string }) {
  const W = 300, H = 90, pad = 8;
  const n = values.length;
  const x = (i: number) => (n === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (n - 1));
  const y = (v: number) => H - pad - (Math.max(0, Math.min(100, v)) / 100) * (H - pad * 2);
  const d = values.map((v, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" role="img" aria-label={`${label}: ${values.map((v) => Math.round(v)).join(', ')}`}>
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={pad} x2={W - pad} y1={H * f} y2={H * f} stroke="rgb(var(--line) / 0.1)" strokeWidth={1} />)}
      {n > 1 && <motion.path d={d} fill="none" stroke="rgb(var(--cyan))" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />}
      {values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={i === n - 1 ? 5 : 3} fill="rgb(var(--cyan))" stroke="rgb(var(--surface))" strokeWidth={2} />)}
    </svg>
  );
}
