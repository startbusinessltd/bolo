import { motion, useAnimationControls } from 'framer-motion';
import { ArrowRight, Delete, Loader2, Pencil, RotateCcw, ShieldCheck, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLine, maskMobile } from '@/components/BrandLine';
import { Aurora, Button, Chip, Pill, Screen, item, spring, stagger } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { LANGUAGES, type LangCode } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { Heading } from './parts/OnboardParts';

type Step = 'number' | 'code';
type Msg = { text: string; tone: 'amber' | 'rose' } | null;
const VALID = /^[6-9]\d{9}$/;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'] as const;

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

/** On-screen numeric keypad (the system keyboard is never opened). */
function Keypad({ onKey, disabled }: { onKey: (k: string) => void; disabled: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Number pad">
      {KEYS.map((k) => k === '' ? <span key="blank" aria-hidden /> : (
        <motion.button key={k} type="button" whileTap={disabled ? undefined : { scale: 0.93 }} transition={spring} disabled={disabled}
          aria-label={k === 'back' ? 'Delete last digit' : k}
          onClick={() => { haptic(); onKey(k); }}
          className={`h-[58px] rounded-[18px] grid place-items-center font-display font-extrabold text-[24px] tabular-nums text-ink select-none ${k === 'back' ? 'bg-transparent text-muted' : 'glass'} ${disabled ? 'opacity-50' : ''}`}>
          {k === 'back' ? <Delete size={24} aria-hidden /> : k}
        </motion.button>
      ))}
    </div>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('number');
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [resendLeft, setResendLeft] = useState(0);
  const [devCode, setDevCode] = useState('');
  const busyRef = useRef(false);
  const sid = useRef('');   // ties the code to the send that asked for it (a resend gives a new one; '' on an older server)
  const alive = useRef(true);
  const shake = useAnimationControls();
  const valid = VALID.test(digits);

  useEffect(() => {
    alive.current = true;
    // Already signed in (e.g. opened /login by hand): move on.
    const st = useStore.getState();
    if (st.token) navigate(st.onboarded ? '/home' : st.onboardAt || '/language', { replace: true });
    return () => { alive.current = false; };
  }, [navigate]);

  const setWorking = (v: boolean) => { busyRef.current = v; if (alive.current) setBusy(v); };

  const send = async () => {
    if (busyRef.current || !VALID.test(digits)) return;
    setWorking(true); setMsg(null);
    try {
      const r = await api.sendOtp(digits);
      if (!alive.current) return;
      sid.current = typeof r.sid === 'string' ? r.sid : '';
      setStep('code');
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
    } finally { setWorking(false); }
  };

  const changeNumber = () => { if (busyRef.current) return; sid.current = ''; setStep('number'); setCode(''); setDevCode(''); setMsg(null); setResendLeft(0); };

  const onKey = (k: string) => {
    if (busyRef.current) return;
    if (k === 'enter') { if (step === 'number') void send(); else void verify(code); return; }
    setMsg(null);
    if (step === 'number') setDigits((d) => (k === 'back' ? d.slice(0, -1) : d.length < 10 ? d + k : d));
    else setCode((c) => (k === 'back' ? c.slice(0, -1) : c.length < 6 ? c + k : c));
  };

  // Desktop convenience: physical digits / Backspace / Enter. No focusable input is rendered.
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) keyRef.current(e.key);
      else if (e.key === 'Backspace') { e.preventDefault(); keyRef.current('back'); }
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) keyRef.current('enter');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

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
  const shown = digits.padEnd(10, ' ');

  return (
    <Screen
      footer={
        <div className="flex flex-col gap-3">
          {step === 'number'
            ? <Button disabled={!valid || busy} aria-busy={busy} icon={busy ? spinner : <ArrowRight size={20} />} onClick={() => void send()}>{busy ? 'Sending' : 'Send code'}</Button>
            : <Button disabled={code.length !== 6 || busy} aria-busy={busy} icon={busy ? spinner : <ShieldCheck size={20} />} onClick={() => void verify(code)}>{busy ? 'Checking' : 'Verify'}</Button>}
          <BrandLine />
        </div>
      }>
      <Aurora />
      <motion.div key={step} variants={stagger} initial="hidden" animate="show" className="min-h-full flex flex-col pt-2 pb-2">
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
            <div className="flex items-baseline gap-3 font-display font-extrabold text-[28px] leading-none tabular-nums tracking-tight" role="status" aria-label={`Mobile number plus 91 ${digits.split('').join(' ')}`}>
              <span className="text-muted">+91</span>
              <span aria-hidden className="flex gap-3">
                {[shown.slice(0, 5), shown.slice(5)].map((g, gi) => (
                  <span key={gi} className="flex">
                    {g.split('').map((ch, i) => <span key={i} className={`inline-block w-[0.62em] text-center ${ch === ' ' ? 'text-ink/20' : 'text-ink'}`}>{ch === ' ' ? '•' : ch}</span>)}
                  </span>
                ))}
              </span>
            </div>
            <div className={`h-[2px] rounded-full mt-4 transition-colors ${valid ? 'bg-cyan' : 'bg-ink/10'}`} aria-hidden />
            <p className="text-[13px] text-muted mt-3">We will text you a 6-digit code.</p>
          </motion.div>
        ) : (
          <motion.div variants={item} className="glass rounded-xl3 p-5">
            <Chip icon={<Pencil size={15} />} onClick={changeNumber}>Change number</Chip>
            <motion.div animate={shake} className="flex justify-between gap-2 mt-5" role="status" aria-label={`Code, ${code.length} of 6 digits entered`}>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} aria-hidden className={`flex-1 max-w-[52px] h-[58px] rounded-[16px] grid place-items-center font-display font-extrabold text-[24px] tabular-nums text-ink border-2 transition-colors ${msg?.tone === 'rose' ? 'border-rose/60 bg-rose/5' : i === code.length ? 'border-cyan bg-cyan/5' : code[i] ? 'border-transparent bg-cyan/10' : 'border-transparent bg-ink/5'}`}>
                  {code[i] ?? ''}
                </div>
              ))}
            </motion.div>
            <div className="flex flex-wrap items-center gap-2 mt-4">
              <Chip icon={<RotateCcw size={15} />} className={resendLeft > 0 || busy ? 'opacity-50' : ''} onClick={() => { if (resendLeft <= 0) void send(); }}>
                <span className="tabular-nums">{resendLeft > 0 ? `Resend in ${resendLeft}s` : 'Resend code'}</span>
              </Chip>
              {devCode && <Pill tone="amber">Dev code {devCode}</Pill>}
            </div>
          </motion.div>
        )}

        <p aria-live="polite" className={`min-h-[20px] text-[14px] font-medium mt-3 ${msg?.tone === 'rose' ? 'text-rose' : 'text-amber'}`}>{msg?.text ?? ''}</p>

        <div className="flex-1 min-h-[12px]" />
        <motion.div variants={item}><Keypad onKey={onKey} disabled={busy} /></motion.div>
      </motion.div>
    </Screen>
  );
}
