// Parent consent (FEAT-007), route /consent: a 13-17 account waits here until a parent agrees.
// Step 1: the consent text (version CONSENT_VERSION) in simple words, and the parent's 10-digit mobile (the system number
// keyboard is the only typing). Step 2: the 6-digit code the parent got by SMS, with a resend timer and "use a different
// number". The code goes to the PARENT's phone, so there is no SMS autofill here, and a dev server's devCode is never filled in.
// On success the store says consent is given and the route moves on by itself; a short notice on the next screen says thanks.
import { motion, useAnimationControls } from 'framer-motion';
import { BookOpen, Bot, Check, Database, Loader2, LogOut, Pencil, RotateCcw, Send, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { maskMobile } from '@/components/BrandLine';
import { Aurora, Button, Chip, Screen, Sheet, goToLogin, item, stagger } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { CONSENT_VERSION } from '@/lib/age';
import { LEGAL } from '@/lib/config';
import { haptic, useStore } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { useT, type Key, type Params } from '@/lib/i18n';
import { Heading } from './parts/OnboardParts';

type Step = 'number' | 'code';
type Msg = { key: Key; params?: Params; tone: 'amber' | 'rose' } | null;
const VALID = /^[6-9]\d{9}$/;
const cleanPhone = (v: string) => { const d = v.replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
const groupPhone = (d: string) => (d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d);
/** The parent's withdrawal page as shown in the text (no https://). */
const PARENT_PAGE = LEGAL.parent.replace(/^https?:\/\//, '');
/** The parent must be at least this old by their birth year (the server checks the same). */
const PARENT_MIN_AGE = 18;
const yearProblem = (y: string): Key | null => { const n = Number(y); const now = new Date().getFullYear(); if (!/^\d{4}$/.test(y) || n < now - 120 || n > now) return 'parentConsent2.err.year'; return now - n < PARENT_MIN_AGE ? 'parentConsent2.err.tooYoung' : null; };

function messageFor(e: unknown, step: Step): Msg {
  const err = e instanceof ApiError ? e : null;
  if (!err) return { key: 'consent.err.generic', tone: 'amber' };
  switch (err.code) {
    case 'GATE_OFF': case 'NOT_NEEDED': return null;          // nothing to do here any more: the app moves on by itself
    case 'BAD_NUMBER': return { key: 'consent.err.badNumber', tone: 'amber' };
    case 'SAME_NUMBER': return { key: 'consent.err.sameNumber', tone: 'amber' };
    case 'PARENT_LIMIT': return { key: 'consent.err.parentLimit', tone: 'amber' };
    case 'SMS_FAILED': return { key: 'consent.err.smsFailed', tone: 'amber' };
    case 'SMS_BUSY': return { key: 'budget.smsBusy', tone: 'amber' };
    case 'EXPIRED': return { key: 'consent.err.expired', tone: 'amber' };
    case 'WRONG_CODE': return { key: 'consent.err.wrongCode', tone: 'rose' };
    case 'CONSENT_TEXT_OLD': return { key: 'consent.err.textOld', tone: 'amber' };
    case 'DECLARATION_REQUIRED': return { key: 'parentConsent2.err.declare', tone: 'amber' };
    case 'BAD_YEAR': return { key: 'parentConsent2.err.year', tone: 'amber' };
    case 'PARENT_TOO_YOUNG': return { key: 'parentConsent2.err.tooYoung', tone: 'amber' };
    default: break;
  }
  if (err.status === 0) return { key: typeof navigator !== 'undefined' && navigator.onLine === false ? 'consent.err.offline' : 'consent.err.network', tone: 'amber' };
  if (err.status === 429) {
    if (err.retryIn > 0) return { key: 'consent.err.tooManyWait', params: { n: err.retryIn }, tone: 'amber' };
    if (step === 'code') return { key: 'consent.err.tooManyTries', tone: 'amber' };
    return err.retryIn > 0 ? { key: 'consent.err.tooManyWait', params: { n: err.retryIn }, tone: 'amber' } : { key: 'consent.err.tooMany', tone: 'amber' };
  }
  if (err.status === 502 || err.status === 503) return { key: 'consent.err.smsFailed', tone: 'amber' };
  return { key: 'consent.err.generic', tone: 'amber' };
}

/** A short thank-you on top of whatever screen comes next (this one is replaced the moment consent is given). */
function thankYou(text: string) {
  const stage = document.getElementById('stage') || document.body;
  const el = document.createElement('div');
  el.setAttribute('role', 'status'); el.setAttribute('data-notice', 'consent-given');
  el.className = 'absolute left-4 right-4 top-[max(16px,env(safe-area-inset-top))] z-[70] rounded-[18px] px-4 py-3 bg-surface text-ink border-2 border-mint/60 shadow-[0_12px_40px_rgb(0_0_0/0.25)] font-display font-bold text-[15px] text-center transition-opacity duration-300';
  el.textContent = text;
  stage.appendChild(el);
  window.setTimeout(() => { el.style.opacity = '0'; window.setTimeout(() => el.remove(), 400); }, 4500);
}

/** The consent text itself, version CONSENT_VERSION: what Bolo does, what it keeps, safe mode, and the parent's rights. */
function ConsentText() {
  const t = useT();
  const rows: { icon: ReactNode; title: Key; body: Key }[] = [
    { icon: <Sparkles size={18} />, title: 'consent.what.title', body: 'consent.what.body' },
    { icon: <Database size={18} />, title: 'consent.data.title', body: 'consent.data.body' },
    { icon: <Bot size={18} />, title: 'consent.ai.title', body: 'consent.ai.body' },
    { icon: <ShieldCheck size={18} />, title: 'consent.safe.title', body: 'consent.safe.body' },
    { icon: <UserCheck size={18} />, title: 'consent.rights.title', body: 'consent.rights.body' },
  ];
  return (
    <div className="flex flex-col gap-3.5" data-consent-version={CONSENT_VERSION}>
      {rows.map((r) => (
        <div key={r.title} className="flex items-start gap-3">
          <span aria-hidden className="shrink-0 w-9 h-9 rounded-[12px] bg-cyan/10 text-cyan grid place-items-center">{r.icon}</span>
          <div className="min-w-0">
            <h2 className="font-display font-extrabold text-[15px] text-ink">{t(r.title)}</h2>
            <p className="text-[14px] text-muted leading-snug mt-0.5 [html[lang=hi]_&]:leading-relaxed">{t(r.body, { url: PARENT_PAGE })}</p>
          </div>
        </div>
      ))}
      <p className="text-[12px] text-dim [html[lang=hi]_&]:text-[13px]">{t('consent.version', { v: CONSENT_VERSION })}</p>
    </div>
  );
}

export default function ParentConsent() {
  const t = useT();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('number');
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [resendLeft, setResendLeft] = useState(0);
  const [textOpen, setTextOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [declared, setDeclared] = useState(false);       // the parent's own tick: parent or legal guardian, 18 or older
  const [year, setYear] = useState('');                  // the parent's birth year (4 digits)
  const busyRef = useRef(false);
  const alive = useRef(true);
  const shake = useAnimationControls();
  const valid = VALID.test(digits);   // the declaration and the birth year are checked on Send, with a message for what is missing
  const ownPhone = useStore((s) => s.phone);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const setWorking = (v: boolean) => { busyRef.current = v; if (alive.current) setBusy(v); };

  const send = async () => {
    if (busyRef.current) return;
    if (!declared) { setMsg({ key: 'parentConsent2.err.declare', tone: 'amber' }); return; }
    const yp = yearProblem(year);
    if (yp) { setMsg({ key: yp, tone: 'amber' }); return; }
    if (!VALID.test(digits)) { setMsg({ key: 'consent.err.badNumber', tone: 'amber' }); return; }
    if (ownPhone && cleanPhone(ownPhone) === digits) { setMsg({ key: 'consent.err.sameNumber', tone: 'amber' }); return; }
    setWorking(true); setMsg(null);
    try {
      const r = await api.consentSend(digits, Number(year), declared);
      if (!alive.current) return;
      setStep('code'); setCode('');
      setResendLeft(r.resendIn > 0 ? r.resendIn : 30);
      // r.devCode (dev servers only) is never shown or filled in: the code must come from the parent's phone.
    } catch (e) {
      if (!alive.current) return;
      setMsg(messageFor(e, 'number'));
      if (e instanceof ApiError && e.status === 429 && e.retryIn > 0 && step === 'code') setResendLeft(e.retryIn);
    } finally { setWorking(false); }
  };

  const verify = async (c: string) => {
    if (busyRef.current || c.length !== 6) return;
    setWorking(true); setMsg(null);
    // the thank-you is worded now: once consent is given this screen is replaced at once
    const thanks = t('consent.done');
    try {
      const age = await api.consentVerify(c, CONSENT_VERSION);
      haptic(20);
      if (age.consent === 'given') thankYou(thanks);
    } catch (e) {
      if (!alive.current) return;
      setMsg(messageFor(e, 'code'));
      const kind = e instanceof ApiError ? e.code : '';
      if (kind === 'WRONG_CODE' || kind === 'EXPIRED' || (e instanceof ApiError && e.status === 429)) setCode('');
      if (kind === 'WRONG_CODE') { haptic([30, 40, 30]); void shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.4 } }); }
    } finally { setWorking(false); }
  };

  const otherNumber = () => { if (busyRef.current) return; setStep('number'); setCode(''); setMsg(null); setResendLeft(0); };
  const signOut = () => { if (leaving) return; setLeaving(true); void api.signOut(); clearAccount(); goToLogin(navigate); };

  const phoneRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); else if (digits) phoneRef.current?.focus(); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (step === 'code' && code === '' && !busy) codeRef.current?.focus(); }, [code, busy, step]);

  const onPhone = (v: string) => { if (busyRef.current) return; setMsg(null); setDigits(cleanPhone(v)); };
  const onCode = (v: string) => { if (busyRef.current) return; setMsg(null); setCode(v.replace(/\D/g, '').slice(0, 6)); };
  const onPaste = (fn: (v: string) => void) => (e: React.ClipboardEvent<HTMLInputElement>) => { e.preventDefault(); fn(e.clipboardData.getData('text')); };

  // auto-check as soon as all six digits are in
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (step === 'code' && code.length === 6) void verify(code); }, [code, step]);
  useEffect(() => {
    if (resendLeft <= 0) return;
    const id = window.setTimeout(() => setResendLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendLeft]);

  const spinner = <Loader2 size={20} className="animate-spin" aria-hidden />;

  return (
    <Screen footer={
      <div className="flex flex-col gap-1">
        {step === 'number'
          ? <Button disabled={!valid || busy} aria-busy={busy} icon={busy ? spinner : <Send size={20} />} onClick={() => void send()} data-testid="consent-send">{busy ? t('consent.sending') : t('consent.send')}</Button>
          : <Button disabled={code.length !== 6 || busy} aria-busy={busy} icon={busy ? spinner : <ShieldCheck size={20} />} onClick={() => void verify(code)} data-testid="consent-verify">{busy ? t('consent.checking') : t('consent.verify')}</Button>}
        <button type="button" onClick={signOut} disabled={leaving} data-testid="consent-signout"
          className="self-center min-h-[44px] px-4 inline-flex items-center gap-2 text-[14px] font-semibold text-muted underline underline-offset-2"><LogOut size={15} aria-hidden />{t('consent.signOut')}</button>
      </div>
    }>
      <Aurora />
      <motion.div key={step} variants={stagger} initial="hidden" animate="show" className="min-h-full flex flex-col pt-2 pb-6" data-screen="consent" data-step={step}>
        <motion.div variants={item} className="flex items-center min-h-[44px] mb-3">
          <div className="font-display font-extrabold text-[26px] tracking-[-0.04em] text-ink leading-none">bolo<span className="text-amber">.</span></div>
        </motion.div>

        {step === 'number' ? (
          <>
            <Heading lead={t('consent.lead')}>{t.rich('consent.title')}</Heading>
            <motion.div variants={item} className="glass rounded-xl3 p-5"><ConsentText /></motion.div>
            <motion.div variants={item} className="glass rounded-xl3 p-5 mt-4">
              <label htmlFor="bolo-parent-phone" className="block font-display font-extrabold text-[15px] text-ink mb-3">{t('consent.parentNumber')}</label>
              <div className={`flex items-center gap-3 h-14 px-4 rounded-[18px] bg-ink/5 border-2 transition-colors focus-within:ring-2 ring-cyan focus-within:bg-cyan/5 ${valid ? 'border-cyan/60' : 'border-transparent'}`}>
                <span className="font-display font-extrabold text-[22px] text-muted tabular-nums" aria-hidden>+91</span>
                <input ref={phoneRef} id="bolo-parent-phone" name="parent-phone" type="tel" inputMode="numeric" autoComplete="off" enterKeyHint="send" maxLength={11}
                  aria-label={t('consent.numberLabel')} aria-describedby="bolo-parent-hint"
                  placeholder="98765 43210" value={groupPhone(digits)} readOnly={busy}
                  onChange={(e) => onPhone(e.target.value)} onPaste={onPaste(onPhone)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void send(); } }}
                  className="no-focus-ring flex-1 min-w-0 h-full bg-transparent outline-none font-display font-extrabold text-[24px] tabular-nums tracking-wide text-ink placeholder:text-ink/25" />
              </div>
              <p id="bolo-parent-hint" className="text-[13px] text-muted mt-3 [html[lang=hi]_&]:leading-relaxed">{t('consent.numberHint')}</p>
              <label htmlFor="bolo-parent-year" className="block font-display font-extrabold text-[15px] text-ink mt-5 mb-3">{t('parentConsent2.year')}</label>
              <input id="bolo-parent-year" name="parent-year" type="text" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="1985"
                aria-label={t('parentConsent2.yearLabel')} aria-describedby="bolo-parent-year-hint" value={year} readOnly={busy}
                onChange={(e) => { if (busyRef.current) return; setMsg(null); setYear(e.target.value.replace(/\D/g, '').slice(0, 4)); }}
                className="w-full h-14 px-4 rounded-[18px] bg-ink/5 border-2 border-transparent focus:border-cyan/60 outline-none font-display font-extrabold text-[24px] tabular-nums tracking-wide text-ink placeholder:text-ink/25" />
              <p id="bolo-parent-year-hint" className="text-[13px] text-muted mt-3 [html[lang=hi]_&]:leading-relaxed">{t('parentConsent2.yearHint')}</p>
              <label className="mt-4 flex items-start gap-3 min-h-[44px] cursor-pointer" data-testid="consent-declare">
                <input type="checkbox" className="peer sr-only" checked={declared} disabled={busy} onChange={(e) => { setMsg(null); setDeclared(e.target.checked); }} />
                <span aria-hidden className={`mt-0.5 shrink-0 w-6 h-6 rounded-[8px] border-2 grid place-items-center peer-focus-visible:ring-2 ring-cyan ${declared ? 'bg-cyan border-cyan text-bg' : 'border-ink/30'}`}>{declared && <Check size={15} strokeWidth={3.5} />}</span>
                <span className="text-[14px] text-ink font-semibold leading-snug [html[lang=hi]_&]:leading-relaxed">{t('parentConsent2.declare')}</span>
              </label>
            </motion.div>
          </>
        ) : (
          <>
            <Heading lead={t('consent.codeLead', { to: maskMobile(digits) })}>{t.rich('consent.codeTitle')}</Heading>
            <motion.div variants={item} className="glass rounded-xl3 p-5">
              <Chip icon={<Pencil size={15} />} onClick={otherNumber}>{t('consent.otherNumber')}</Chip>
              <motion.div animate={shake} className="relative flex justify-between gap-2 mt-5">
                <label htmlFor="bolo-consent-code" className="sr-only">{t('consent.codeLabel')}</label>
                <input ref={codeRef} id="bolo-consent-code" name="consent-code" type="text" inputMode="numeric" autoComplete="off" enterKeyHint="go" maxLength={6}
                  aria-label={t('consent.codeAria', { n: code.length })} value={code} readOnly={busy}
                  onChange={(e) => onCode(e.target.value)} onPaste={onPaste(onCode)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void verify(code); } }}
                  className="absolute inset-0 w-full h-full opacity-0 text-[16px] caret-transparent z-10" />
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} aria-hidden className={`flex-1 max-w-[52px] h-[58px] rounded-[16px] grid place-items-center font-display font-extrabold text-[24px] tabular-nums text-ink border-2 transition-colors ${msg?.tone === 'rose' ? 'border-rose/60 bg-rose/5' : i === code.length ? 'border-cyan bg-cyan/5' : code[i] ? 'border-transparent bg-cyan/10' : 'border-transparent bg-ink/5'}`}>
                    {code[i] ?? ''}
                  </div>
                ))}
              </motion.div>
              <p className="text-[13px] text-muted mt-4 [html[lang=hi]_&]:leading-relaxed">{t('consent.agree')}</p>
              <p className="text-[13px] text-muted mt-2 [html[lang=hi]_&]:leading-relaxed" data-testid="consent-withdraw-hint">{t('parentConsent2.withdraw', { url: PARENT_PAGE })}</p>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <Chip icon={<RotateCcw size={15} />} className={resendLeft > 0 || busy ? 'opacity-50' : ''} onClick={() => { if (resendLeft <= 0) void send(); }}>
                  <span className="tabular-nums" data-testid="consent-resend">{resendLeft > 0 ? t('consent.resendIn', { n: resendLeft }) : t('consent.resend')}</span>
                </Chip>
                <Chip icon={<BookOpen size={15} />} onClick={() => setTextOpen(true)}>{t('consent.readAgain')}</Chip>
              </div>
            </motion.div>
          </>
        )}

        <p aria-live="polite" role="status" data-testid="consent-msg" className={`min-h-[20px] text-[14px] font-medium mt-3 [html[lang=hi]_&]:leading-relaxed ${msg?.tone === 'rose' ? 'text-rose' : 'text-amber'}`}>{msg ? t(msg.key, msg.params) : ''}</p>
        <div className="flex-1 min-h-[12px]" />
      </motion.div>

      <Sheet open={textOpen} onClose={() => setTextOpen(false)} title={t('consent.readAgain')}>
        <div className="pb-2"><ConsentText /></div>
      </Sheet>
    </Screen>
  );
}
