// /exchange/invitations: the inbox. Received and sent invitations with accept, decline, cancel and the way to the waiting room.
// States: loading, error, empty (each box), list. Time left is shown while an invitation is open.
import { Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Pill, Segmented } from '@/components/ui';
import { exchangeApi, leftText, type XInvitation } from '@/lib/exchange-api';
import { useXT, type XFn } from '@/lib/exchange/text';
import { ErrorCard, ExFrame, Heading, Loading, errorLine, useLoad, useNow } from './parts';

export const isOpen = (i: Pick<XInvitation, 'status'>) => i.status === 'pending' || i.status === 'ready';
export const timeText = (x: XFn, iso: string | null, now: number): string => {
  const l = leftText(iso, now);
  return l ? (l.unit === 'min' ? x('xch.common.min', { n: l.n }) : x('xch.common.hours', { n: l.n })) : '';
};

function Row({ i, now, onChanged }: { i: XInvitation; now: number; onChanged: () => void }) {
  const x = useXT();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'' | 'accept' | 'decline' | 'cancel'>('');
  const [why, setWhy] = useState('');
  const run = async (what: 'accept' | 'decline' | 'cancel') => {
    if (busy) return;
    setBusy(what); setWhy('');
    try {
      if (what === 'accept') { await exchangeApi.accept(i.id); navigate(`/exchange/invite/${i.id}`); return; }
      await (what === 'decline' ? exchangeApi.decline(i.id) : exchangeApi.cancel(i.id));
      setBusy(''); onChanged();
    } catch (e) { setBusy(''); setWhy(errorLine(x, e)); if (what === 'accept') onChanged(); }
  };
  const left = isOpen(i) ? timeText(x, i.expiresAt, now) : '';
  const tone = i.status === 'ready' ? 'mint' : i.status === 'pending' ? 'amber' : 'neutral';
  return (
    <Card className="!p-4" data-testid="invitation" data-status={i.status} data-role={i.role}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display font-extrabold text-[16px] leading-tight break-all">{i.role === 'invitee' ? x('xch.inbox.from', { name: i.nickname }) : x('xch.inbox.to', { name: i.nickname })}</div>
          {i.topicCode && <p className="text-[13px] text-muted mt-0.5">{x.code('xch.topic.', i.topicCode, 'xch.topic.free')}</p>}
        </div>
        <Pill tone={tone}>{x(`xch.status.${i.status}` as 'xch.status.pending')}</Pill>
      </div>
      {left && <p className="text-[13px] text-muted mt-1.5">{x('xch.inbox.expiresIn', { time: left })}</p>}
      {why && <p role="alert" data-testid="row-error" className="text-[13px] text-rose mt-2">{why}</p>}
      <div className="flex flex-wrap gap-2 mt-3">
        {i.status === 'pending' && i.role === 'invitee' && (
          <>
            <Button className="!w-auto flex-1" data-testid="accept" disabled={!!busy} icon={busy === 'accept' ? <Loader2 size={16} className="animate-spin" aria-hidden /> : undefined} onClick={() => void run('accept')}>{x('xch.inbox.accept')}</Button>
            <Button className="!w-auto flex-1" variant="ghost" data-testid="decline" disabled={!!busy} onClick={() => void run('decline')}>{x('xch.inbox.decline')}</Button>
          </>
        )}
        {i.status === 'pending' && i.role === 'inviter' && (
          <>
            <Button className="!w-auto flex-1" variant="soft" data-testid="open" onClick={() => navigate(`/exchange/invite/${i.id}`)}>{x('xch.inbox.open')}</Button>
            <Button className="!w-auto flex-1" variant="ghost" data-testid="cancel" disabled={!!busy} onClick={() => void run('cancel')}>{x('xch.inbox.cancel')}</Button>
          </>
        )}
        {i.status === 'ready' && <Button className="!w-auto flex-1" data-testid="join" onClick={() => navigate(`/exchange/invite/${i.id}`)}>{x('xch.inbox.join')}</Button>}
      </div>
    </Card>
  );
}

function Body() {
  const x = useXT();
  const navigate = useNavigate();
  const [box, setBox] = useState<'in' | 'out'>('in');
  const now = useNow();
  const list = useLoad(() => exchangeApi.invitations(box), [box]);
  const rows = useMemo(() => [...(list.data?.invitations ?? [])].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.id - a.id), [list.data]);
  return (
    <div className="pb-6" data-state={list.loading && !list.data ? 'loading' : list.error ? 'error' : rows.length ? 'ready' : 'empty'}>
      <Heading title={x('xch.inbox.title')} />
      <Segmented id="inbox" value={box} onChange={setBox} options={[{ value: 'in' as const, label: x('xch.inbox.in') }, { value: 'out' as const, label: x('xch.inbox.out') }]} />
      <div className="mt-4">
        {list.loading && !list.data ? <Loading /> : list.error || !list.data ? <ErrorCard problem={list.error ?? 'other'} onRetry={list.reload} /> : rows.length === 0 ? (
          <div role="status" data-testid="inbox-empty" className="flex flex-col items-center text-center gap-3 py-10">
            <p className="text-[15px] text-muted max-w-[300px] leading-snug">{box === 'in' ? x('xch.inbox.emptyIn') : x('xch.inbox.emptyOut')}</p>
            <Button variant="soft" className="!w-auto" onClick={() => navigate('/exchange/matches')}>{x('xch.inbox.findBtn')}</Button>
          </div>
        ) : <div className="flex flex-col gap-3">{rows.map((i) => <Row key={`${box}-${i.id}`} i={i} now={now} onChanged={list.reload} />)}</div>}
      </div>
    </div>
  );
}

export default function Invitations() {
  const x = useXT();
  return <ExFrame title={x('xch.inbox.title')}><Body /></ExFrame>;
}
