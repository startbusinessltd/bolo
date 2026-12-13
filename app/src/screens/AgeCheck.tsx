// Age question (FEAT-007). Shown while the server's age gate asks for the birth month and year (route /age).
// One simple step: pick the birth month and year from two familiar pickers (the phone's own wheel). Then the same neutral "Is this right?" check for every answer,
// so nothing on the screen hints which answer unlocks what. The server works out the age group; this screen never does.
// Under the server's minimum age (MIN_AGE, 13 by default, up to 18) the server erases the account and the app keeps the band 'under13': this screen then shows a kind refusal,
// and the only way on is to clear the account from the phone. For the rest of this browser session the question is not
// asked again on this device (a new sign-in lands on the refusal too).
import { motion } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, HeartHandshake, Loader2, RotateCcw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Screen, Sheet, item, spring, stagger } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { minAge } from '@/lib/age';
import { LEGAL } from '@/lib/config';
import { haptic, useStore } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { useT, type Key } from '@/lib/i18n';
import { Heading } from './parts/OnboardParts';

/** Set for the rest of the browser session once this device was refused: the age is not asked again until the app is closed. */
const REFUSED_KEY = 'bolo-age-refused';
const MONTH_KEYS: Key[] = ['age.m1', 'age.m2', 'age.m3', 'age.m4', 'age.m5', 'age.m6', 'age.m7', 'age.m8', 'age.m9', 'age.m10', 'age.m11', 'age.m12'];
const OLDEST_AGE = 100;
/** Birth years, newest first. Every year is listed: the server (never this screen) decides what each answer unlocks. */
const yearList = (now = new Date().getFullYear()) => Array.from({ length: OLDEST_AGE - 4 }, (_, i) => now - 4 - i);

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

/** One big, friendly field: a label on top and the phone's own picker underneath (a native select: familiar, accessible, no custom wheel). */
function Field({ id, label, value, onChange, placeholder, children }: { id: string; label: string; value: number | null; onChange: (v: number | null) => void; placeholder: string; children: ReactNode }) {
  return (
    <div className="flex-1 min-w-0">
      <label htmlFor={id} className="block text-[13px] font-bold uppercase tracking-wide text-muted mb-1.5">{label}</label>
      <div className="relative">
        <select id={id} data-testid={id} value={value ?? ''} onChange={(e) => { haptic(); onChange(e.target.value === '' ? null : Number(e.target.value)); }}
          className={`w-full min-h-[60px] appearance-none rounded-[18px] border-2 pl-4 pr-10 font-display font-extrabold text-[18px] outline-none transition-colors focus-visible:border-cyan ${value === null ? 'glass !border-transparent text-muted' : 'bg-cyan/10 border-cyan text-ink'}`}>
          <option value="">{placeholder}</option>
          {children}
        </select>
        <ChevronDown aria-hidden size={20} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted" />
      </div>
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
  const [years] = useState(() => yearList());
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Key | null>(null);
  const [erased, setErased] = useState(false);
  const [refusedHere] = useState(refusedBefore);
  const busyRef = useRef(false);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refused = band === 'under13' || refusedHere;
  useEffect(() => { if (band === 'under13') markRefused(); }, [band]);
  // The confirm sheet: put the focus on its answer so a keyboard or screen-reader user lands inside it.
  useEffect(() => { if (confirm) { const id = window.setTimeout(() => (document.querySelector('[data-testid="age-yes"]') as HTMLButtonElement | null)?.focus(), 350); return () => window.clearTimeout(id); } }, [confirm]);

  if (refused) return <Refused erased={erased} />;

  const monthName = (m: number) => t(MONTH_KEYS[m - 1]);
  const ready = year !== null && month !== null;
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
          : <Button disabled={!ready || busy} icon={ready ? <ArrowRight size={20} /> : undefined} onClick={() => { setErr(null); setConfirm(true); }} data-testid="age-continue">{ready ? t('age.continue') : t('age.pickBoth')}</Button>}
      </div>
    }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6" data-screen="age">
        <motion.div variants={item} className="flex items-center min-h-[44px] mb-3">
          <div className="font-display font-extrabold text-[26px] tracking-[-0.04em] text-ink leading-none">bolo<span className="text-amber">.</span></div>
        </motion.div>
        <Heading lead={t('age.lead')}>{t.rich('age.title')}</Heading>

        <motion.div variants={item} className="flex gap-3" data-testid="age-fields">
          <Field id="age-month" label={t('age.month')} value={month} onChange={(v) => { setErr(null); setMonth(v); }} placeholder={t('age.monthPh')}>
            {MONTH_KEYS.map((k, i) => <option key={k} value={i + 1}>{t(k)}</option>)}
          </Field>
          <Field id="age-year" label={t('age.year')} value={year} onChange={(v) => { setErr(null); setYear(v); }} placeholder={t('age.yearPh')}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Field>
        </motion.div>
        <motion.p variants={item} className="mt-4 flex items-start gap-2 text-[14px] text-muted leading-snug [html[lang=hi]_&]:leading-relaxed"><ShieldCheck size={18} className="shrink-0 text-mint mt-0.5" aria-hidden />{t('age.privacy')}</motion.p>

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
