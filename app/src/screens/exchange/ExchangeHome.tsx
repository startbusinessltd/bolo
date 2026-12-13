// /exchange: profile status, consent notice, eligibility, and the way to matches, invitations, profile and safety (contract section 12).
// States: loading, error (try again), feature off, not eligible (no nickname, under 18, paused, calls off), profile off (set up), profile on.
import { Bell, Search, ShieldCheck, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '@/components/ui';
import { exchangeApi } from '@/lib/exchange-api';
import { useXT } from '@/lib/exchange/text';
import { ErrorCard, ExFrame, Heading, Loading, NotEligible, RowButton, Section, langName, useLoad, whenLabel } from './parts';

function Body() {
  const x = useXT();
  const navigate = useNavigate();
  const prof = useLoad(() => exchangeApi.profile());
  const inbox = useLoad(() => exchangeApi.invitations('in').catch(() => null));
  if (prof.loading && !prof.data) return <Loading />;
  if (prof.error || !prof.data) return <ErrorCard problem={prof.error ?? 'other'} onRetry={prof.reload} />;
  const { profile, eligible } = prof.data;
  if (!eligible.ok) return <><Heading title={x('xch.home.title')} /><NotEligible why={eligible.why || ''} /></>;
  const waiting = (inbox.data?.invitations ?? []).filter((i) => i.status === 'pending' && i.role === 'invitee').length;
  const paused = !!profile.pausedUntil && Date.parse(profile.pausedUntil) > Date.now();
  return (
    <div data-state="ready" data-profile={profile.enabled ? 'on' : 'off'}>
      <Heading title={x('xch.home.title')} sub={x('xch.home.sub')} />
      {profile.enabled ? (
        <Card className="!p-4" data-testid="exchange-status">
          <p className="text-[14px] leading-snug">{paused ? x('xch.home.statusPaused', { date: whenLabel(profile.pausedUntil, x.lang) }) : x('xch.home.statusOn', { native: langName(profile.nativeLang), target: langName(profile.targetLang) })}</p>
        </Card>
      ) : (
        <Card className="!p-4" data-testid="exchange-status"><p className="text-[14px] leading-snug">{x('xch.home.statusOff')}</p></Card>
      )}
      {profile.enabled ? (
        <div className="mt-4 flex flex-col gap-2.5">
          <RowButton testId="ex-find" icon={<Search size={20} aria-hidden />} title={x('xch.home.find')} sub={x('xch.home.findSub')} onClick={() => navigate('/exchange/matches')} />
          <RowButton testId="ex-inbox" icon={<Bell size={20} aria-hidden />} title={x('xch.home.inbox')} sub={waiting > 0 ? x('xch.home.inboxWaiting', { n: waiting }) : x('xch.home.inboxSub')} onClick={() => navigate('/exchange/invitations')} />
          <RowButton testId="ex-profile" icon={<SlidersHorizontal size={20} aria-hidden />} title={x('xch.home.editProfile')} onClick={() => navigate('/exchange/profile')} />
        </div>
      ) : (
        <div className="mt-4"><Button data-testid="ex-setup" onClick={() => navigate('/exchange/profile')}>{x('xch.home.setup')}</Button></div>
      )}
      <Section title={x('xch.home.notice.title')} id="ex-notice">
        <ul className="flex flex-col gap-2 text-[14px] leading-snug text-muted list-disc pl-5" data-testid="exchange-notice">
          {(['1', '2', '3', '4'] as const).map((n) => <li key={n}>{x(`xch.home.notice.${n}` as 'xch.home.notice.1')}</li>)}
        </ul>
      </Section>
      <div className="mt-5 rounded-[20px] bg-amber/10 border border-amber/30 p-4 flex gap-3 items-start">
        <Sparkles size={18} className="text-amber shrink-0 mt-0.5" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] leading-snug">{x('xch.home.aiFirst')}</p>
          <button onClick={() => navigate('/tutor')} className="min-h-[44px] mt-1 text-[14px] font-bold text-cyan">{x('xch.home.aiBtn')}</button>
        </div>
      </div>
      <div className="mt-4 mb-6"><RowButton testId="ex-safety" icon={<ShieldCheck size={20} aria-hidden />} title={x('xch.home.safety')} onClick={() => navigate('/exchange/safety')} /></div>
    </div>
  );
}

export default function ExchangeHome() {
  const x = useXT();
  return <ExFrame title={x('xch.title')}><Body /></ExFrame>;
}
