// /exchange/invite/:id: the waiting room of one invitation. Waiting for an answer, accept or decline, "both said yes", the consent toggles
// (captions and shared hints, with plain words), the microphone asked just in time, and the join. Video is not offered (voice only), so there is
// nothing to switch on by accident. Both people must join (xjoin) inside the 10 minute window; leaving is free.
import { CameraOff, Captions, Lightbulb, Loader2, Mic } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Toggle } from '@/components/ui';
import { exchangeApi, type PlanSegment, type XInvitation } from '@/lib/exchange-api';
import { useXCall } from '@/lib/exchange/call';
import { useXT } from '@/lib/exchange/text';
import { useCall } from '@/lib/rtc';
import { PeerAvatar } from '@/screens/parts/CallParts';
import { ErrorCard, ExFrame, Heading, Loading, errorLine, useLoad, useNow } from './parts';
import { isOpen, timeText } from './Invitations';

function Body() {
  const x = useXT();
  const navigate = useNavigate();
  const id = Number(useParams().id);
  const now = useNow(5000);
  const found = useLoad(async () => {
    const [a, b] = await Promise.all([exchangeApi.invitations('in'), exchangeApi.invitations('out')]);
    return [...a.invitations, ...b.invitations].find((i) => i.id === id) ?? null;
  }, [id]);
  const prof = useLoad(() => exchangeApi.profile().catch(() => null));
  const inv: XInvitation | null = found.data ?? null;
  const [busy, setBusy] = useState<'' | 'accept' | 'decline' | 'cancel'>('');
  const [why, setWhy] = useState('');
  const [wantCaptions, setWantCaptions] = useState(false);
  const [wantShare, setWantShare] = useState(false);
  const status = useCall((s) => s.status);
  const callError = useCall((s) => s.error);
  const join = useXCall((s) => s.join);
  const reload = found.reload;

  // while the invitation is open, ask again every few seconds (the other person may accept, decline or let it run out)
  useEffect(() => {
    if (!inv || !isOpen(inv)) return undefined;
    const t = window.setInterval(() => { if (useCall.getState().status !== 'connecting') reload(); }, 4000);
    return () => window.clearInterval(t);
  }, [inv?.id, inv?.status, reload]);                                    // eslint-disable-line react-hooks/exhaustive-deps

  // the call started: the call screen takes over
  useEffect(() => { if (status === 'joining' || status === 'live') navigate('/exchange/call', { replace: true }); }, [status, navigate]);
  // leaving this screen while still waiting takes the join back (free, no penalty)
  useEffect(() => () => { if (useCall.getState().status === 'connecting') useCall.getState().cancel(); }, []);

  // the plan, as the server will send it (only a preview; the real one arrives with the call)
  const minutes = prof.data?.profile.sessionMin ?? 25;
  const preview = useLoad(() => exchangeApi.topicCard(inv?.topicCode || 'intro', prof.data?.profile.selfLevel || undefined, minutes).then((c) => c.roleSwap ?? []).catch(() => [] as PlanSegment[]), [inv?.topicCode, minutes]);
  const planText = useMemo(() => {
    const segs = preview.data ?? [];
    if (!segs.length) return '';
    const total = segs.reduce((n, s) => n + s.minutes, 0);
    return x('xch.lobby.planLine', { n: total, steps: segs.map((s) => `${x(`xch.seg.${s.key}` as 'xch.seg.warmup')} ${s.minutes}`).join(' · ') });
  }, [preview.data, x]);

  const act = async (what: 'accept' | 'decline' | 'cancel') => {
    if (busy) return;
    setBusy(what); setWhy('');
    try {
      if (what === 'accept') await exchangeApi.accept(id); else if (what === 'decline') await exchangeApi.decline(id); else await exchangeApi.cancel(id);
      setBusy(''); reload();
    } catch (e) { setBusy(''); setWhy(errorLine(x, e)); reload(); }
  };

  const doJoin = () => {
    if (!inv) return;
    const p = prof.data?.profile;
    useXCall.getState().prepare({
      invitationId: inv.id, role: inv.role, peerUid: inv.otherUid, peerName: inv.nickname,
      prefs: { hintsPref: p?.hintsPref ?? 'private', level: p?.selfLevel ?? '', nativeLang: p?.nativeLang ?? '', targetLang: p?.targetLang ?? '', sessionMin: p?.sessionMin ?? 25 },
      wantCaptions, wantShareHints: wantShare,
    });
    void useCall.getState().xjoin(inv.id, { uid: inv.otherUid, username: inv.nickname, avatar: '', lang: '', level: '' });
  };
  const leave = () => { if (useCall.getState().status === 'connecting') useCall.getState().cancel(); else navigate('/exchange/invitations', { replace: true }); };

  if (found.loading && !found.data && !found.error) return <Loading />;
  if (found.error) return <ErrorCard problem={found.error} onRetry={found.reload} />;
  if (!inv) {
    return (
      <div role="status" data-state="not-found" className="flex flex-col items-center text-center gap-3 py-12">
        <p className="text-[15px] text-muted max-w-[300px] leading-snug">{x('xch.lobby.notFound')}</p>
        <Button variant="soft" className="!w-auto" onClick={() => navigate('/exchange/invitations', { replace: true })}>{x('xch.inbox.title')}</Button>
      </div>
    );
  }

  const connecting = status === 'connecting';
  const micCode = status === 'error' ? callError : '';
  const micLine = micCode === 'MIC' ? x('xch.lobby.micDenied') : micCode === 'NO_MIC' ? x('xch.lobby.micNone') : micCode === 'MIC_BUSY' ? x('xch.lobby.micBusy') : micCode ? x.code('xch.lobby.error.', micCode, 'xch.lobby.error.other') : '';
  const left = timeText(x, inv.expiresAt, now);
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const over = join === 'expired' || inv.status === 'expired';
  const closedText = over ? x('xch.lobby.expired') : inv.status === 'declined' ? x('xch.lobby.declined') : inv.status === 'cancelled' ? x('xch.lobby.cancelled') : inv.status === 'failed' ? x('xch.lobby.failed')
    : inv.status === 'completed' ? x('xch.lobby.completed') : inv.status === 'started' ? x('xch.lobby.started') : join === 'not_ready' ? x('xch.lobby.notReady') : '';

  return (
    <div className="pb-6" data-state={closedText ? 'closed' : inv.status} data-status={inv.status} data-join={join}>
      <Heading title={x('xch.lobby.title')} />
      <Card className="!p-4 flex items-center gap-3" data-testid="partner">
        <PeerAvatar avatar="" username={inv.nickname} size={52} />
        <div className="min-w-0"><div className="font-display font-extrabold text-[18px] leading-tight break-all">{inv.nickname}</div><p className="text-[13px] text-muted">{inv.topicCode ? x.code('xch.topic.', inv.topicCode, 'xch.topic.free') : x('xch.topic.free')}</p></div>
      </Card>

      {closedText ? (
        <div role="status" data-testid="closed" className="mt-4 flex flex-col gap-3">
          <p className="text-[15px] leading-snug">{closedText}</p>
          <Button variant="soft" onClick={() => navigate('/exchange/matches')}>{x('xch.lobby.again')}</Button>
        </div>
      ) : inv.status === 'pending' && inv.role === 'invitee' ? (
        <div className="mt-4 flex flex-col gap-3" data-testid="pending-in">
          <p className="text-[15px] leading-snug">{x('xch.lobby.pendingIn', { name: inv.nickname })}</p>
          {why && <p role="alert" className="text-[14px] text-rose">{why}</p>}
          <div className="flex gap-3">
            <Button variant="ghost" data-testid="decline" disabled={!!busy} onClick={() => void act('decline')}>{x('xch.inbox.decline')}</Button>
            <Button data-testid="accept" disabled={!!busy} icon={busy === 'accept' ? <Loader2 size={18} className="animate-spin" aria-hidden /> : undefined} onClick={() => void act('accept')}>{x('xch.inbox.accept')}</Button>
          </div>
        </div>
      ) : inv.status === 'pending' ? (
        <div className="mt-4 flex flex-col gap-3" data-testid="pending-out">
          <p role="status" className="text-[15px] leading-snug flex items-start gap-2"><Loader2 size={18} className="animate-spin shrink-0 mt-0.5" aria-hidden />{x('xch.lobby.pendingOut', { name: inv.nickname })}</p>
          {left && <p className="text-[13px] text-muted">{x('xch.inbox.expiresIn', { time: left })}</p>}
          {why && <p role="alert" className="text-[14px] text-rose">{why}</p>}
          <Button variant="ghost" data-testid="cancel" disabled={!!busy} onClick={() => void act('cancel')}>{x('xch.inbox.cancel')}</Button>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-4" data-testid="ready">
          <p className="text-[15px] leading-snug">{connecting ? (join === 'both' ? x('xch.lobby.bothJoined') : x('xch.lobby.waiting', { name: inv.nickname })) : x('xch.lobby.ready', { time: left || x('xch.common.min', { n: 10 }) })}</p>
          {planText && <p className="text-[13px] text-muted" data-testid="plan">{x('xch.lobby.plan')}: {planText}</p>}

          <Card className="!p-4 flex flex-col gap-4" data-testid="consents">
            <h2 className="eyebrow">{x('xch.lobby.settings')}</h2>
            <p className="flex items-start gap-2 text-[14px] leading-snug" data-testid="video-off"><CameraOff size={18} className="text-mint shrink-0 mt-0.5" aria-hidden /><span>{x('xch.lobby.videoOff')}</span></p>
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-display font-bold text-[15px]"><Captions size={18} className="text-cyan" aria-hidden />{x('xch.lobby.captions')}</span>
                <Toggle on={wantCaptions} onChange={(v) => { setWantCaptions(v); useXCall.setState({ wantCaptions: v }); }} label={x('xch.lobby.captions')} />
              </div>
              <p className="text-[13px] text-muted leading-snug">{x('xch.lobby.captionsBody')}</p>
            </div>
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-display font-bold text-[15px]"><Lightbulb size={18} className="text-amber" aria-hidden />{x('xch.lobby.hints')}</span>
                <Toggle on={wantShare} onChange={(v) => { setWantShare(v); useXCall.setState({ wantShareHints: v }); }} label={x('xch.call.hintsShare')} />
              </div>
              <p className="text-[13px] text-muted leading-snug">{x('xch.lobby.hintsBody')}</p>
            </div>
            <div>
              <span className="flex items-center gap-2 font-display font-bold text-[15px]"><Mic size={18} className="text-cyan" aria-hidden />{x('xch.lobby.micTitle')}</span>
              <p className="text-[13px] text-muted leading-snug">{x('xch.lobby.micBody')}</p>
            </div>
          </Card>

          {micLine && <p role="alert" data-testid="join-error" className="text-[14px] text-rose">{micLine}</p>}
          {!online && <p role="alert" className="text-[14px] text-amber">{x('xch.lobby.offline')}</p>}
          <div className="flex flex-col gap-2">
            {connecting ? (
              <Button disabled icon={<Loader2 size={18} className="animate-spin" aria-hidden />} data-testid="joining">{join === 'waiting' ? x('xch.lobby.waiting', { name: inv.nickname }) : x('xch.lobby.joining')}</Button>
            ) : (
              <Button data-testid="join" disabled={!online} onClick={doJoin}>{x('xch.lobby.join')}</Button>
            )}
            <Button variant="ghost" data-testid="leave" onClick={leave}>{x('xch.lobby.leave')}</Button>
            <p className="text-[12px] text-muted text-center">{x('xch.lobby.leaveNote')}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function InviteStatus() {
  const x = useXT();
  return <ExFrame title={x('xch.lobby.title')}><Body /></ExFrame>;
}
