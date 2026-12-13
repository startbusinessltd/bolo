// Small pieces shared by the exchange screens: the feature gate frame, the state cards (off, not eligible, error), small layout helpers.
import { motion } from 'framer-motion';
import { Lock, ShieldAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Screen } from '@/components/ui';
import { langName as nameIn } from '@/lib/dataText';
import { uiLangOf } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { codeOf, problemOf, useExchangeGate, type XGate } from '@/lib/exchange-api';
import { useXT, type XFn } from '@/lib/exchange/text';
import { ErrorCard, Loading } from '@/screens/journey/parts';

export { Loading, ErrorCard };
export { useLoad } from '@/screens/journey/parts';

/** The language's name in the app language (the screens that call it already re-render on a language change through useXT). */
export const langName = (code: string) => (code ? nameIn(uiLangOf(useStore.getState()), code) : '');

/** One honest line for a failed call: the exchange code when the server sent one, else the general problem. */
export function errorLine(x: XFn, err: unknown): string {
  const p = problemOf(err);
  if (p === 'offline') return x('xch.lobby.error.OFFLINE');
  if (p === 'unreachable') return x('xch.lobby.error.UNREACHABLE');
  return x.code('xch.code.', codeOf(err), 'xch.code.other');
}

/** The "Not available" card (feature switched off, or the server could not be asked). Says in plain words what is missing. */
export function OffCard({ gate }: { gate: XGate & { retry: () => void } }) {
  const x = useXT();
  const navigate = useNavigate();
  const reason = gate.state === 'off' ? gate.reason : '';
  const line = gate.state === 'error' ? x('xch.off.noServer')
    : (['OFF_BY_SWITCH', 'MYSQL_NOT_CONFIGURED', 'AGE_GATE_REQUIRED', 'MIGRATIONS_PENDING'].includes(reason) ? x(`xch.off.${reason}` as 'xch.off.OFF_BY_SWITCH') : x('xch.off.unknown'));
  return (
    <div role="status" data-state="off" data-reason={reason || 'ERROR'} className="flex flex-col items-center text-center gap-3 py-12">
      <span className="w-14 h-14 rounded-full grid place-items-center bg-cyan/10 text-cyan"><Lock size={24} aria-hidden /></span>
      <h2 className="font-display font-extrabold text-[20px]">{x('xch.off.title')}</h2>
      <p className="text-[15px] text-muted max-w-[300px] leading-snug">{line}</p>
      <div className="flex gap-2 mt-1">
        {gate.state === 'error' && <Button variant="soft" className="!w-auto" onClick={gate.retry}>{x('xch.common.retry')}</Button>}
        <Button variant="ghost" className="!w-auto" onClick={() => navigate('/community', { replace: true })}>{x('xch.common.community')}</Button>
      </div>
    </div>
  );
}

/** The frame of an exchange screen: back arrow, title, and the right states while the gate is not on. `children` render only when it is. */
export function ExFrame({ title, children, footer, back = true, right }: { title: string; children: ReactNode; footer?: ReactNode; back?: boolean | (() => void); right?: ReactNode }) {
  const gate = useExchangeGate();
  const on = gate.state === 'on';
  return (
    <Screen back={back} title={title} right={right} footer={on ? footer : undefined}>
      {gate.state === 'loading' ? <Loading /> : on ? children : <OffCard gate={gate} />}
    </Screen>
  );
}

/** A person who cannot use the exchange now (no nickname, under 18, paused, calls off): says why and offers the one next step. */
export function NotEligible({ why }: { why: string }) {
  const x = useXT();
  const navigate = useNavigate();
  const known = ['NO_COMMUNITY_PROFILE', 'NOT_ADULT', 'SUSPENDED', 'CALLS_OFF'].includes(why);
  const k = (part: string) => (known ? `xch.elig.${why}.${part}` : `xch.elig.other.${part}`) as 'xch.elig.other.title';
  const go = () => {
    if (why === 'NO_COMMUNITY_PROFILE') navigate('/identity?from=community');
    else if (why === 'NOT_ADULT') navigate('/tutor');
    else if (why === 'SUSPENDED') navigate('/exchange/safety');
    else if (why === 'CALLS_OFF') navigate('/privacy');
    else navigate('/community');
  };
  return (
    <div role="status" data-state="not-eligible" data-why={why} className="flex flex-col items-center text-center gap-3 py-10">
      <span className="w-14 h-14 rounded-full grid place-items-center bg-amber/15 text-amber"><ShieldAlert size={24} aria-hidden /></span>
      <h2 className="font-display font-extrabold text-[20px]">{x(k('title'))}</h2>
      <p className="text-[15px] text-muted max-w-[310px] leading-snug">{x(k('body'))}</p>
      <Button variant="soft" className="!w-auto" onClick={go}>{known ? x(k('btn')) : x('xch.common.community')}</Button>
    </div>
  );
}

export function Section({ title, sub, children, id }: { title: string; sub?: string; children: ReactNode; id?: string }) {
  return (
    <section className="mt-5" aria-labelledby={id}>
      <h2 id={id} className="eyebrow mb-1.5">{title}</h2>
      {sub && <p className="text-[13px] text-muted leading-snug mb-2">{sub}</p>}
      {children}
    </section>
  );
}

export function Heading({ title, sub }: { title: string; sub?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-3">
      <h1 className="font-display font-extrabold text-[24px] leading-[1.2] tracking-tight [html[lang=hi]_&]:leading-[1.4]">{title}</h1>
      {sub && <p className="text-[15px] text-muted mt-1.5 leading-snug">{sub}</p>}
    </motion.div>
  );
}

/** A big tappable row (44 px or more): title, small line, a right-hand piece. */
export function RowButton({ icon, title, sub, onClick, right, testId }: { icon?: ReactNode; title: string; sub?: string; onClick: () => void; right?: ReactNode; testId?: string }) {
  return (
    <button onClick={onClick} data-testid={testId} className="w-full min-h-[64px] rounded-[20px] glass px-4 py-3 flex items-center gap-3 text-left">
      {icon && <span className="w-10 h-10 rounded-[14px] bg-cyan/10 text-cyan grid place-items-center shrink-0">{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[16px] leading-tight">{title}</span>
        {sub && <span className="block text-[13px] text-muted leading-snug mt-0.5">{sub}</span>}
      </span>
      {right}
    </button>
  );
}

/** Ticks the clock every `ms` so "expires in" texts stay true. */
export function useNow(ms = 15000): number {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setN(Date.now()), ms); return () => window.clearInterval(t); }, [ms]);
  return n;
}

/** "12 Dec, 5:30 pm" in the app language. */
export function whenLabel(iso: string | null, lang: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' });
}
