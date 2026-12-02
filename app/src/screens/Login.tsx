import { motion, useAnimationControls } from 'framer-motion';
import { ArrowRight, Loader2, Pencil, RotateCcw, ShieldCheck, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLine, maskMobile } from '@/components/BrandLine';
import { Aurora, Button, Chip, Pill, Screen, item, stagger } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { LANGUAGES, type LangCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { LEGAL } from '@/lib/config';
import { clearAccount } from '@/lib/sync';
import { restoreForLogin } from '@/lib/cloud';
import { autofillAvailable, lastPhoneIssue, pickPhoneNumber, stopSmsWatch, waitForSmsCode } from '@/lib/autofill';
import { Heading } from './parts/OnboardParts';

type Step = 'number' | 'code';
type Msg = { text: string; tone: 'amber' | 'rose' } | null;
const VALID = /^[6-9]\d{9}$/;
/** Keep digits only; a pasted "+91 98765 43210" (or 0091...) becomes its last 10 digits. */
const cleanPhone = (v: string) => { const d = v.replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
const groupPhone = (d: string) => (d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d);

function messageFor(e: unknown): NonNullable<Msg> {
  const err = e instanceof ApiError ? e : null;
  switch (err?.code) {
    case 'BAD_NUMBER': return { text: 'That number does not look right.', tone: 'amber' };
    case 'TOO_MANY': return { text: err.retryIn > 0 ? `Too many tries. Wait ${err.retryIn} seconds.` : 'Too many tries. Please wait a little.', tone: 'amber' };
    case 'SMS_FAILED': return { text: 'Could not send the text. Try again.', tone: 'amber' };
    case 'WRONG_CODE': return { text: 'Wrong code. Try again.', tone: 'rose' };
    case 'EXPIRED': return { text: 'That code expired. Tap resend.', tone: 'amber' };
    case 'TIMEOUT': return { text: 'No answer from Bolo. Check your internet and try again.', tone: 'amber' };
    case 'NETWORK': return { text: typeof navigator !== 'undefined' && navigator.onLine === false ? 'Your phone is offline. Connect and try again.' : 'Could not reach Bolo. Check your internet and try again.', tone: 'amber' };
    default: return { text: 'Something went wrong on our side. Please try again.', tone: 'amber' };
  }
}

export default function Login() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('number');
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [restoring, setRestoring] = useState(false);
  const [resendLeft, setResendLeft] = useState(0);
  const [devCode, setDevCode] = useState('');
  const busyRef = useRef(false);
  const sid = useRef('');   // ties the code to the send that asked for it (a resend gives a new one; '' on an older server)
  const alive = useRef(true);
  const smsSeq = useRef(0);       // counts SMS watches: only the newest one may fill the code
  const pickSeq = useRef(0);      // counts phone-number picks
  const digitsRef = useRef('');
  digitsRef.current = digits;
  const autoPicked = useRef(false);
  const native = autofillAvailable();
  const shake = useAnimationControls();
  const valid = VALID.test(digits);

  useEffect(() => {
    alive.current = true;
    // Already signed in (e.g. opened /login by hand): move on.
    const st = useStore.getState();
    if (st.token) navigate(st.onboarded ? '/home' : st.onboardAt || '/language', { replace: true });
    return () => { alive.current = false; smsSeq.current++; pickSeq.current++; stopSmsWatch(); };
  }, [navigate]);

  const setWorking = (v: boolean) => { busyRef.current = v; if (alive.current) setBusy(v); };

  // Android autofill: listen for the code SMS in the background; a late answer is ignored.
  const watchSms = () => {
    stopSmsWatch();
    const my = ++smsSeq.current;
    if (!autofillAvailable()) return;
    void waitForSmsCode().then((c) => {
      if (c && alive.current && my === smsSeq.current) setCode(c);
    }).catch(() => { /* never surfaces */ });
  };

  const send = async (num: string = digits) => {
    if (busyRef.current || !VALID.test(num)) return;
    setWorking(true); setMsg(null);
    try {
      const r = await api.sendOtp(num);
      if (!alive.current) return;
      sid.current = typeof r.sid === 'string' ? r.sid : '';
      setStep('code');
      pickSeq.current++;
      watchSms();
      setResendLeft(r.resendIn > 0 ? r.resendIn : 30);
      setDevCode(r.devCode || '');
      setCode(r.devCode && /^\d{6}$/.test(r.devCode) ? r.devCode : '');
    } catch (e) {
      if (!alive.current) return;
      setMsg(messageFor(e));
      if (e instanceof ApiError && e.code === 'TOO_MANY' && e.retryIn > 0 && step === 'code') setResendLeft(e.retryIn);
    } finally { setWorking(false); }
  };

  const verify = async (c: string) => {
    if (busyRef.current || c.length !== 6) return;
    setWorking(true); setMsg(null);
    try {
      const { token, user } = await api.verifyOtp(digits, c, sid.current || undefined);
      haptic(20);
      // a different number than the one this phone last held: the new person starts from a clean app
      const held = useStore.getState().phone;
      if (held && held !== user.mobile) clearAccount();
      useStore.getState().set({ token, phone: user.mobile, guest: false, ...(user.name ? { name: user.name } : {}) });
      // Bring back what this account saved (lessons, words, level, settings), waiting a few seconds at most; a failure changes nothing.
      if (alive.current) setRestoring(true);
      await restoreForLogin(4000);
      if (alive.current) setRestoring(false);
      // Signing out clears the phone, so "already set up" comes from the account: one that has its community name
      // finished the setup steps before and goes straight in.
      // An account that was here before does not repeat the setup: it has its community name, or its saved first
      // name (the name step comes after the level check), or the server cannot say right now (an older server, no
      // connection): never make a returning learner walk ten screens again because one call failed.
      if (!useStore.getState().onboarded && !user.isNew) {
        let unknown = false;
        const me = await api.me().catch(() => { unknown = true; return null; });
        if (useStore.getState().token === token && (me?.username || user.name || unknown)) useStore.getState().set({ onboarded: true, ...(me && LANGUAGES.some((l) => l.code === me.learnLang) ? { learnLang: me.learnLang as LangCode } : {}) });
      }
      const now = useStore.getState();
      navigate(now.onboarded ? '/home' : now.onboardAt || '/language', { replace: true });
    } catch (e) {
      if (!alive.current) return;
      setMsg(messageFor(e));
      const kind = e instanceof ApiError ? e.code : '';
      if (kind === 'WRONG_CODE' || kind === 'EXPIRED') setCode('');
      if (kind === 'WRONG_CODE') { haptic([30, 40, 30]); void shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.4 } }); }
    } finally { if (alive.current) setRestoring(false); setWorking(false); }
  };

  // Ask Android for the phone's number and send the code straight away. `auto` = not a tap: skip if the user already typed.
  const usePhoneNumber = async (auto: boolean) => {
    const my = ++pickSeq.current;
    const n = await pickPhoneNumber();
    if (!alive.current || my !== pickSeq.current) return;
    if (!n) {
      // A tap on the button must never fail silently: say what to do instead (closing the sheet needs no message).
      const why = lastPhoneIssue();
      if (!auto && why === 'unavailable') setMsg({ text: 'Could not open your phone numbers. Please type your number.', tone: 'amber' });
      else if (!auto && why === 'invalid') setMsg({ text: 'That is not an Indian mobile number. Please type your number.', tone: 'amber' });
      return;
    }
    if (auto && digitsRef.current !== '') return;
    if (busyRef.current) return;
    setDigits(n);
    void send(n);
  };

  // Number step on Android: offer the phone's numbers once, shortly after the screen shows.
  useEffect(() => {
    if (step !== 'number' || !native || autoPicked.current || digits !== '') return;
    const id = window.setTimeout(() => {
      if (autoPicked.current || digitsRef.current !== '') return;
      autoPicked.current = true;
      void usePhoneNumber(true);
    }, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, native]);

  const changeNumber = () => { if (busyRef.current) return; smsSeq.current++; stopSmsWatch(); sid.current = ''; setStep('number'); setCode(''); setDevCode(''); setMsg(null); setResendLeft(0); };

  const phoneRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  // Focus the right field whenever the step changes (the system keyboard opens with it).
  useEffect(() => { const el = step === 'number' ? phoneRef.current : codeRef.current; if (el) el.focus(); }, [step]);
  // After a wrong code the field is emptied: put the cursor back so the next try needs no tap.
  useEffect(() => { if (step === 'code' && code === '' && !busy) codeRef.current?.focus(); }, [code, busy, step]);

  const onPhone = (v: string) => { if (busyRef.current) return; setMsg(null); setDigits(cleanPhone(v)); };
  const onCode = (v: string) => { if (busyRef.current) return; setMsg(null); setCode(v.replace(/\D/g, '').slice(0, 6)); };
  const onPaste = (fn: (v: string) => void) => (e: React.ClipboardEvent<HTMLInputElement>) => { e.preventDefault(); fn(e.clipboardData.getData('text')); };

  // Auto-submit as soon as all six digits are in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (step === 'code' && code.length === 6) void verify(code); }, [code, step]);

  // Resend countdown.
  useEffect(() => {
    if (resendLeft <= 0) return;
    const id = window.setTimeout(() => setResendLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendLeft]);

  // WebOTP: read the SMS automatically where the browser supports it.
  useEffect(() => {
    if (step !== 'code' || !('OTPCredential' in window) || !navigator.credentials) return;
    const ac = new AbortController();
    try {
      navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal } as CredentialRequestOptions)
        .then((c) => { const got = (c as { code?: string } | null)?.code; if (got && /^\d{6}$/.test(got) && alive.current) setCode(got); })
        .catch(() => { /* aborted or unsupported */ });
    } catch { /* unsupported */ }
    return () => ac.abort();
  }, [step]);

  const spinner = <Loader2 size={20} className="animate-spin" aria-hidden />;

  return (
    <Screen
      footer={
        <div className="flex flex-col gap-3">
          {step === 'number'
            ? <Button disabled={!valid || busy} aria-busy={busy} icon={busy ? spinner : <ArrowRight size={20} />} onClick={() => void send()}>{busy ? 'Sending' : 'Send code'}</Button>
            : <Button disabled={code.length !== 6 || busy} aria-busy={busy} icon={busy ? spinner : <ShieldCheck size={20} />} onClick={() => void verify(code)}>{busy ? 'Checking' : 'Verify'}</Button>}
          <p className="text-center text-[12px] text-muted leading-snug">By continuing you agree to our{' '}
            <a href={LEGAL.terms} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); window.open(LEGAL.terms, '_blank', 'noopener'); }} className="underline text-ink font-semibold inline-block py-3">Terms</a> and{' '}
            <a href={LEGAL.privacy} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); window.open(LEGAL.privacy, '_blank', 'noopener'); }} className="underline text-ink font-semibold inline-block py-3">Privacy Policy</a>.</p>
          <BrandLine />
        </div>
      }>
      <Aurora />
      <motion.div key={step} variants={stagger} initial="hidden" animate="show" className="min-h-full flex flex-col pt-2 pb-6">
        <motion.div variants={item} className="flex items-center justify-between min-h-[44px] mb-4">
          <div className="font-display font-extrabold text-[26px] tracking-[-0.04em] text-ink leading-none">bolo<span className="text-amber">.</span></div>
          <span className="inline-flex items-center gap-1.5 px-3 h-8 rounded-full bg-mint/15 text-mint text-[12px] font-bold"><ShieldCheck size={14} aria-hidden />Secure sign-in</span>
        </motion.div>
        {step === 'number'
          ? <Heading lead="Sign in with your mobile">Welcome to <em>Bolo</em></Heading>
          : <Heading lead={`Sent to ${maskMobile(digits)}`}>Enter the <em>code</em></Heading>}

        {step === 'number' ? (
          <motion.div variants={item} className="glass rounded-xl3 p-5">
            <div className="flex items-center gap-3 mb-4">
              <span className="shrink-0 w-10 h-10 rounded-[13px] bg-cyan/10 text-cyan grid place-items-center"><Smartphone size={20} aria-hidden /></span>
              <span className="font-display font-extrabold text-[15px] text-ink">Your mobile number</span>
            </div>
            <label htmlFor="bolo-phone" className="sr-only">Mobile number, 10 digits</label>
            <div className={`flex items-center gap-3 h-14 px-4 rounded-[18px] bg-ink/5 border-2 transition-colors focus-within:ring-2 ring-cyan focus-within:bg-cyan/5 ${valid ? 'border-cyan/60' : 'border-transparent'}`}>
              <span className="font-display font-extrabold text-[22px] text-muted tabular-nums" aria-hidden>+91</span>
              <input ref={phoneRef} id="bolo-phone" name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" enterKeyHint="go" maxLength={11} autoFocus
                placeholder="98765 43210" value={groupPhone(digits)} readOnly={busy}
                onChange={(e) => onPhone(e.target.value)} onPaste={onPaste(onPhone)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void send(); } }}
                className="no-focus-ring flex-1 min-w-0 h-full bg-transparent outline-none font-display font-extrabold text-[26px] tabular-nums tracking-wide text-ink placeholder:text-ink/25" />
            </div>
            <p className="text-[13px] text-muted mt-3">We will text you a 6-digit code. You can also paste your number.</p>
            {native && <div className="mt-3"><Chip icon={<Smartphone size={15} />} className="min-h-[44px]" onClick={() => { if (!busy) void usePhoneNumber(false); }}>Use my phone number</Chip></div>}
          </motion.div>
        ) : (
          <motion.div variants={item} className="glass rounded-xl3 p-5">
            <Chip icon={<Pencil size={15} />} onClick={changeNumber}>Change number</Chip>
            <motion.div animate={shake} className="relative flex justify-between gap-2 mt-5">
              <label htmlFor="bolo-otp" className="sr-only">6-digit code from SMS</label>
              <input ref={codeRef} id="bolo-otp" name="otp" type="text" inputMode="numeric" autoComplete="one-time-code" enterKeyHint="go" maxLength={6} autoFocus
                aria-label={`Code, ${code.length} of 6 digits entered`} value={code} readOnly={busy}
                onChange={(e) => onCode(e.target.value)} onPaste={onPaste(onCode)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void verify(code); } }}
                className="absolute inset-0 w-full h-full opacity-0 text-[16px] caret-transparent z-10" />
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} aria-hidden className={`flex-1 max-w-[52px] h-[58px] rounded-[16px] grid place-items-center font-display font-extrabold text-[24px] tabular-nums text-ink border-2 transition-colors ${msg?.tone === 'rose' ? 'border-rose/60 bg-rose/5' : i === code.length ? 'border-cyan bg-cyan/5' : code[i] ? 'border-transparent bg-cyan/10' : 'border-transparent bg-ink/5'}`}>
                  {code[i] ?? ''}
                </div>
              ))}
            </motion.div>
            <p className="text-[13px] text-muted mt-4">{native ? 'Tap Allow when your phone asks to read the code message. ' : 'We send the code by SMS. '}It may fill in by itself.</p>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <Chip icon={<RotateCcw size={15} />} className={resendLeft > 0 || busy ? 'opacity-50' : ''} onClick={() => { if (resendLeft <= 0) void send(); }}>
                <span className="tabular-nums">{resendLeft > 0 ? `Resend in ${resendLeft}s` : 'Resend code'}</span>
              </Chip>
              {devCode && <Pill tone="amber">Dev code {devCode}</Pill>}
            </div>
          </motion.div>
        )}

        <p aria-live="polite" className={`min-h-[20px] text-[14px] font-medium mt-3 ${restoring ? 'text-muted' : msg?.tone === 'rose' ? 'text-rose' : 'text-amber'}`}>{restoring ? 'Getting your saved progress…' : msg?.text ?? ''}</p>

        <div className="flex-1 min-h-[12px]" />
      </motion.div>
    </Screen>
  );
}
