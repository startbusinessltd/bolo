// Age question (FEAT-007). Shown while the server's age gate asks for the birth month and year (route /age).
// Tap only, three short steps: the age group (under 13 / 13 to 17 / 18 or older), then a short year list for that group
// (18 or older picks the decade first), then a month grid. Then the same neutral "Is this right?" check for every answer,
// so nothing on the screen hints which answer unlocks what. The server works out the age group; this screen never does.
// Under the server's minimum age (MIN_AGE, 13 by default, up to 18) the server erases the account and the app keeps the band 'under13': this screen then shows a kind refusal,
// and the only way on is to clear the account from the phone. For the rest of this browser session the question is not
// asked again on this device (a new sign-in lands on the refusal too).
import { motion } from 'framer-motion';
import { ArrowRight, Check, HeartHandshake, Loader2, RotateCcw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Screen, Sheet, item, spring, stagger } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { minAge } from '@/lib/age';
import { LEGAL } from '@/lib/config';
import { haptic, useStore } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { useT, type Key } from '@/lib/i18n';
import { Heading, SectionLabel } from './parts/OnboardParts';

/** Set for the rest of the browser session once this device was refused: the age is not asked again until the app is closed. */
const REFUSED_KEY = 'bolo-age-refused';
const MONTH_KEYS: Key[] = ['age.m1', 'age.m2', 'age.m3', 'age.m4', 'age.m5', 'age.m6', 'age.m7', 'age.m8', 'age.m9', 'age.m10', 'age.m11', 'age.m12'];
/** The age groups of step 1 (the values are only screen state; the server still works out the band from year and month). */
const U13 = 1, TEEN = 2, ADULT = 3;
type Range = typeof U13 | typeof TEEN | typeof ADULT;
const RANGE_KEYS: Record<Range, Key> = { [U13]: 'age.r.u13', [TEEN]: 'age.r.teen', [ADULT]: 'age.r.adult' };
/** "Earlier" in the decade list (any year before the oldest decade shown). */
const EARLIER = 0;
const OLDEST_AGE = 101;
const span = (from: number, to: number) => Array.from({ length: Math.max(0, from - to + 1) }, (_, i) => from - i); // newest first
/** Years and decades for this calendar year. Neighbouring groups share their edge year on purpose (a 12- or 13-year-old
 *  can be born in the same year); the server decides from year + month. */
function yearPlan(now = new Date().getFullYear()) {
  const top = now - 18;                                     // the youngest birth year that can be 18 or older
  const first = Math.floor(top / 10) * 10;
  const decades = [0, 1, 2, 3, 4].map((i) => first - i * 10);
  const oldest = decades[decades.length - 1];
  return {
    [U13]: span(now - 1, now - 13),                         // the last 13 years
    [TEEN]: span(now - 13, now - 18),                       // the 6 possible years
    decades: [...decades, EARLIER],
    oldest,
    decadeYears: (d: number) => (d === EARLIER ? span(oldest - 1, now - OLDEST_AGE) : span(Math.min(d + 9, top), d)),
  };
}

const refusedBefore = () => { try { return sessionStorage.getItem(REFUSED_KEY) === '1'; } catch { return false; } };
const markRefused = () => { try { sessionStorage.setItem(REFUSED_KEY, '1'); } catch { /* storage unavailable */ } };

function errorKey(e: unknown): Key | null {
  const err = e instanceof ApiError ? e : null;
  if (!err) return 'age.err.generic';
  if (err.code === 'GATE_OFF') return null;                 // the gate is off: the app moves on by itself
  if (err.status === 0) return typeof navigator !== 'undefined' && navigator.onLine === false ? 'age.err.offline' : 'age.err.network';
  if (err.code === 'BAD_DATE') return 'age.err.badDate';
  if (err.code === 'ALREADY_SET') return 'age.err.alreadySet';
  if (err.status === 429) return 'age.err.tooMany';
  if (err.status >= 500) return 'age.err.server';
  return 'age.err.generic';
}

/**
 * A grid of big tap targets that acts as one radio group: Tab reaches the chosen one (or the first), the arrow keys
 * move and choose, Home / End jump to the ends. Screen readers hear "radio, n of m".
 */
function ChoiceGrid<T extends number>({ options, value, onChange, cols, label, labelOf, id }: {
  options: T[]; value: T | null; onChange: (v: T) => void; cols: number; label: string; labelOf: (v: T) => string; id: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const at = value === null ? -1 : options.indexOf(value);
  const move = (to: number) => { const i = Math.max(0, Math.min(options.length - 1, to)); refs.current[i]?.focus(); haptic(); onChange(options[i]); };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>;
    if (e.key in step) { e.preventDefault(); move(i + step[e.key]); }
    else if (e.key === 'Home') { e.preventDefault(); move(0); }
    else if (e.key === 'End') { e.preventDefault(); move(options.length - 1); }
  };
  return (
    <div role="radiogroup" aria-label={label} id={id} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {options.map((o, i) => {
        const on = o === value;
        return (
          <motion.button key={o} type="button" ref={(el) => { refs.current[i] = el; }} role="radio" aria-checked={on} tabIndex={(at === -1 ? i === 0 : on) ? 0 : -1}
            whileTap={{ scale: 0.95 }} transition={spring} onClick={() => { haptic(); onChange(o); }} onKeyDown={(e) => onKey(e, i)} data-value={o}
            className={`relative min-h-[56px] px-1 rounded-[16px] border-2 grid place-items-center font-display font-extrabold text-[16px] tabular-nums leading-tight transition-colors [html[lang=hi]_&]:font-bold ${on ? 'bg-cyan/15 border-cyan text-cyan' : 'glass !border-transparent text-ink'}`}>
            {on && <span aria-hidden className="absolute top-1 right-1 w-4 h-4 rounded-full bg-cyan text-bg grid place-items-center"><Check size={10} strokeWidth={4} /></span>}
            <span className="truncate max-w-full">{labelOf(o)}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/** The kind "not yet" screen for under 13. Its one button clears this account from the phone and goes back to the start. */
function Refused({ erased }: { erased: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const band = useStore((s) => s.ageBand);
  const [leaving, setLeaving] = useState(false);
  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    // The server said under 13 (a 403 AGE_BLOCKED) but its erase had not finished: ask for the deletion again. Never for an
    // account the server did not call under 13 (a later sign-in on this device only signs out).
    if (!erased && band === 'under13') await api.deleteAccount().catch(() => null);
    clearAccount();
    navigate('/welcome', { replace: true });
  };
  return (
    <Screen footer={<Button disabled={leaving} aria-busy={leaving} icon={leaving ? <Loader2 size={20} className="animate-spin" aria-hidden /> : undefined} onClick={() => void leave()} data-testid="age-refused-ok">{t('age.no.ok')}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="min-h-full flex flex-col pt-6 pb-6" data-screen="age-refused">
        <motion.div variants={item} className="w-[72px] h-[72px] rounded-[24px] bg-amber/15 text-amber grid place-items-center mb-5" aria-hidden><HeartHandshake size={36} /></motion.div>
        {/* the server's MIN_AGE (13..18) as it said with the refusal: "Bolo is for ages 18 and up" on an adults-only server */}
        <Heading lead={t('age.no.lead')}>{minAge() === 13 ? t.rich('age.no.title') : t.rich('ageMin.no.title', { n: minAge() })}</Heading>
        <motion.div variants={item} className="glass rounded-xl3 p-5 flex flex-col gap-3">
          <p className="flex items-start gap-3 text-[15px] text-ink leading-snug [html[lang=hi]_&]:leading-relaxed"><ShieldCheck size={20} className="shrink-0 text-mint mt-0.5" aria-hidden />{t('age.no.kept')}</p>
          <p className="text-[14px] text-muted leading-snug [html[lang=hi]_&]:leading-relaxed">{t('age.no.help')}</p>
          <a href={LEGAL.support} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); window.open(LEGAL.support, '_blank', 'noopener'); }}
            className="self-start min-h-[44px] inline-flex items-center font-display font-bold text-[15px] text-cyan underline underline-offset-2">{t('age.no.support')}</a>
        </motion.div>
      </motion.div>
    </Screen>
  );
}

export default function AgeCheck() {
  const t = useT();
  const band = useStore((s) => s.ageBand);
  const [plan] = useState(() => yearPlan());
  const [range, setRange] = useState<Range | null>(null);
  const [decade, setDecade] = useState<number | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Key | null>(null);
  const [erased, setErased] = useState(false);
  const [refusedHere] = useState(refusedBefore);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const yearBox = useRef<HTMLDivElement>(null);
  const monthBox = useRef<HTMLDivElement>(null);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refused = band === 'under13' || refusedHere;
  useEffect(() => { if (band === 'under13') markRefused(); }, [band]);
  // The confirm sheet: put the focus on its answer so a keyboard or screen-reader user lands inside it.
  useEffect(() => { if (confirm) { const id = window.setTimeout(() => (document.querySelector('[data-testid="age-yes"]') as HTMLButtonElement | null)?.focus(), 350); return () => window.clearTimeout(id); } }, [confirm]);

  // Each step that opens slides into view, so the next tap is always on screen.
  const reveal = (el: HTMLElement | null) => {
    if (!el) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }));
  };
  useEffect(() => { if (range !== null) reveal(yearBox.current); }, [range, decade]);
  useEffect(() => { if (year !== null) reveal(monthBox.current); }, [year]);

  if (refused) return <Refused erased={erased} />;

  const monthName = (m: number) => t(MONTH_KEYS[m - 1]);
  const ready = year !== null && month !== null;
  const decadeName = (d: number) => (d === EARLIER ? t('age.earlier', { d: plan.oldest }) : t('age.decadeName', { d }));
  const years = range === U13 || range === TEEN ? plan[range] : range === ADULT && decade !== null ? plan.decadeYears(decade) : null;
  const pickRange = (r: Range) => { setErr(null); if (r !== range) { setRange(r); setDecade(null); setYear(null); } };
  const pickDecade = (d: number) => { setErr(null); if (d !== decade) { setDecade(d); setYear(null); } };

  const submit = async () => {
    if (busyRef.current || year === null || month === null) return;
    busyRef.current = true; setBusy(true); setErr(null);
    try {
      const r = await api.ageSubmit(year, month);
      if (!alive.current) return;
      haptic(20);
      // Saved: the store now says where to go and this screen is replaced by itself. Under 13: the refusal shows.
      if (r.erased) { markRefused(); setErased(true); }
      setConfirm(false);
    } catch (e) {
      if (!alive.current) return;
      setConfirm(false);
      setErr(errorKey(e));
      if (e instanceof ApiError && e.code === 'BAD_DATE') { setYear(null); setMonth(null); }
    } finally { busyRef.current = false; if (alive.current) setBusy(false); }
  };
  const canRetry = err === 'age.err.offline' || err === 'age.err.network' || err === 'age.err.server' || err === 'age.err.generic';

  return (
    <Screen footer={
      <div className="flex flex-col gap-2">
        {err && canRetry && ready
          ? <Button disabled={busy} aria-busy={busy} icon={busy ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <RotateCcw size={20} />} onClick={() => void submit()} data-testid="age-retry">{busy ? t('age.saving') : t('age.retry')}</Button>
          : <Button disabled={!ready || busy} icon={ready ? <ArrowRight size={20} /> : undefined} onClick={() => { setErr(null); setConfirm(true); }} data-testid="age-continue">{ready ? t('age.continue') : range === null ? t('age.pickRange') : t('age.pickBoth')}</Button>}
      </div>
    }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6" data-screen="age">
        <motion.div variants={item} className="flex items-center min-h-[44px] mb-3">
          <div className="font-display font-extrabold text-[26px] tracking-[-0.04em] text-ink leading-none">bolo<span className="text-amber">.</span></div>
        </motion.div>
        <Heading lead={t('age.lead')}>{t.rich('age.title')}</Heading>

        <motion.div variants={item}>
          <SectionLabel>{t('age.range')}</SectionLabel>
          <ChoiceGrid id="age-ranges" options={[U13, TEEN, ADULT] as Range[]} value={range} onChange={pickRange} cols={1} label={t('age.rangeLabel')} labelOf={(r) => t(RANGE_KEYS[r])} />
        </motion.div>

        {range === ADULT && (
          <div className="mt-5" ref={decade === null ? yearBox : undefined}>
            <SectionLabel>{t('age.decade')}</SectionLabel>
            <ChoiceGrid id="age-decades" options={plan.decades} value={decade} onChange={pickDecade} cols={2} label={t('age.decadesLabel')} labelOf={decadeName} />
          </div>
        )}

        {years && (
          <div className="mt-5" ref={range !== ADULT || decade !== null ? yearBox : undefined}>
            <SectionLabel>{t('age.year')}</SectionLabel>
            {/* short lists show whole; only "earlier" (about 35 years) scrolls inside the box */}
            <div className={years.length > 16 ? 'max-h-[264px] overflow-y-auto no-scrollbar rounded-[20px] -mx-1 px-1 py-1 [mask-image:linear-gradient(to_bottom,black_88%,transparent)]' : ''}>
              <ChoiceGrid key={`${range}-${decade}`} id="age-years" options={years} value={year} onChange={(v) => { setErr(null); setYear(v); }} cols={4} label={t('age.yearsLabel')} labelOf={String} />
            </div>
          </div>
        )}

        {year !== null && (
          <div className="mt-5" ref={monthBox}>
            <SectionLabel>{t('age.month')}</SectionLabel>
            <ChoiceGrid id="age-months" options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]} value={month} onChange={(v) => { setErr(null); setMonth(v); }} cols={3} label={t('age.monthsLabel')} labelOf={monthName} />
          </div>
        )}

        <p aria-live="polite" role="status" data-testid="age-msg" className="min-h-[20px] text-[14px] font-medium mt-4 text-amber">{err ? t(err) : ''}</p>
      </motion.div>

      <Sheet open={confirm} onClose={() => { if (!busyRef.current) setConfirm(false); }} title={t('age.confirmTitle')}>
        <div className="flex flex-col gap-4 pb-1" data-testid="age-confirm">
          <div className="font-display font-extrabold text-[30px] leading-tight text-ink tabular-nums">{ready ? `${monthName(month)} ${year}` : ''}</div>
          <p className="text-[15px] text-muted [html[lang=hi]_&]:leading-relaxed">{t('age.confirmNote')}</p>
          <div className="flex flex-col gap-2">
            <Button disabled={busy} aria-busy={busy} icon={busy ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={20} />} onClick={() => void submit()} data-testid="age-yes">{busy ? t('age.saving') : t('age.confirmYes')}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm(false)} data-testid="age-change">{t('age.confirmChange')}</Button>
          </div>
        </div>
      </Sheet>
    </Screen>
  );
}
