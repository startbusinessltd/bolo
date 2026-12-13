// /exchange/call: the live practice talk. It reuses the existing call engine (lib/rtc.ts `useCall`: audio, mute, end) and the report / block sheets of
// the community call, and adds the exchange overlay (plan countdown, topic card, hints, captions). The normal call screen (CallRoom) is untouched.
// Report, block and leave are always in the bottom bar: one tap each. Voice only: the camera is never started.
import { Ban, Check, Flag, Loader2, Mic, MicOff, PhoneOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pill, Screen, Wave } from '@/components/ui';
import { haptic } from '@/lib/store';
import { remoteLevel, useCall } from '@/lib/rtc';
import { useXCall } from '@/lib/exchange/call';
import { useXT } from '@/lib/exchange/text';
import { BlockSheet, ControlButton, PeerAvatar, ReportSheet, mmss } from '@/screens/parts/CallParts';
import { CaptionsPanel, HintsPanel, PlanBar, TopicCardBox } from './CallOverlay';

let mounted = 0;
type WakeLockLike = { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };

export default function ExchangeCall() {
  const x = useXT();
  const navigate = useNavigate();
  const status = useCall((s) => s.status);
  const callId = useCall((s) => s.callId);
  const seconds = useCall((s) => s.seconds);
  const muted = useCall((s) => s.muted);
  const ended = useCall((s) => s.ended);
  const ctx = useXCall();
  const inCall = status === 'joining' || status === 'live';
  const live = status === 'live';

  // anything else belongs to the waiting room; a finished talk goes to its report
  useEffect(() => {
    if (inCall) return;
    if (status === 'ended' && ended) navigate(`/exchange/report/${encodeURIComponent(ended.callId)}`, { replace: true });
    else navigate('/exchange', { replace: true });
  }, [inCall, status, ended, navigate]);

  // leaving this screen (Android back, another route) must never leave audio running: same rule as the community call
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      window.setTimeout(() => {
        if (mounted > 0) return;
        const c = useCall.getState();
        if (c.status === 'live' || c.status === 'joining') {
          useXCall.getState().flushTalk();
          if (!c.muted) c.toggleMute();
          c.end();
          let unsub = () => {}; let t = 0;
          const finish = () => { unsub(); window.clearTimeout(t); const n = useCall.getState(); if (mounted === 0 && (n.status === 'ended' || n.status === 'live' || n.status === 'joining')) n.reset(); };
          unsub = useCall.subscribe((n) => { if (n.status !== 'live' && n.status !== 'joining') finish(); });
          t = window.setTimeout(finish, 2500);
        } else if (c.status === 'ended') c.reset();
      }, 0);
    };
  }, []);

  // keep the screen awake during the talk where the phone allows it
  useEffect(() => {
    if (!inCall) return undefined;
    const wl = (navigator as unknown as { wakeLock?: WakeLockLike }).wakeLock;
    if (!wl) return undefined;
    let lock: { release: () => Promise<void> } | null = null; let off = false;
    const ask = () => { if (document.visibilityState !== 'visible') return; wl.request('screen').then((l) => { if (off) void l.release().catch(() => {}); else lock = l; }).catch(() => { /* not allowed: the talk still works */ }); };
    ask(); document.addEventListener('visibilitychange', ask);
    return () => { off = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => {}); };
  }, [inCall]);

  const [pending, setPending] = useState(false);
  const [sheet, setSheet] = useState<'' | 'report' | 'block'>('');
  const [safety, setSafety] = useState<'' | 'reported' | 'blocked'>('');
  const leave = () => { if (pending) return; setPending(true); useXCall.getState().flushTalk(); useCall.getState().end(); };
  const afterSafety = (kind: 'reported' | 'blocked') => { setSafety(kind); setSheet(''); if (useCall.getState().status === 'live' || useCall.getState().status === 'joining') { setPending(true); useXCall.getState().flushTalk(); useCall.getState().end(); } };

  const name = ctx.peerName || '';
  const level = ctx.prefs.level;
  return (
    <Screen footer={
      <div className="grid grid-cols-4 items-end" data-testid="call-controls">
        <ControlButton icon={muted ? <MicOff size={22} aria-hidden /> : <Mic size={22} aria-hidden />} label={muted ? x('xch.call.unmute') : x('xch.call.mute')} active={muted} onClick={() => useCall.getState().toggleMute()} />
        <ControlButton icon={<Flag size={22} aria-hidden />} label={x('xch.call.report')} tone="warn" disabled={pending || !!safety || !ctx.peerUid} onClick={() => { haptic(); setSheet('report'); }} />
        <ControlButton icon={<Ban size={22} aria-hidden />} label={x('xch.call.block')} tone="warn" disabled={pending || !!safety || !ctx.peerUid} onClick={() => { haptic(); setSheet('block'); }} />
        <ControlButton icon={<PhoneOff size={24} aria-hidden />} label={pending ? x('xch.call.leaving') : x('xch.call.leave')} tone="danger" busy={pending} disabled={pending} onClick={leave} />
      </div>}>
      <div className="flex flex-col gap-3 pt-1 pb-4" data-state={live ? 'live' : 'connecting'}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full glass font-display font-extrabold text-[15px] tabular-nums" role="timer" aria-label={x('xch.call.timeAria')}>
            <span className={`w-2 h-2 rounded-full ${live ? 'bg-rose animate-pulse' : 'bg-dim'}`} aria-hidden />{mmss(live ? seconds : 0)}
          </span>
          {live ? <Pill tone="mint" icon={<span className="w-2 h-2 rounded-full bg-mint" aria-hidden />}>{x('xch.call.live')}</Pill> : <Pill tone="amber" icon={<Loader2 size={14} className="animate-spin" aria-hidden />}>{x('xch.call.connecting')}</Pill>}
        </div>
        <div className="flex items-center gap-3" data-testid="call-partner">
          <PeerAvatar avatar="" username={name} size={52} />
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-extrabold text-[20px] leading-tight break-all">{name}</h1>
            <p className="text-[12px] text-muted" data-testid="voice-only">{x('xch.call.videoOff')}</p>
          </div>
          <div className="w-16 shrink-0"><Wave level={remoteLevel} bars={10} height={28} /></div>
        </div>
        {muted && <p role="status" className="text-[13px] font-semibold text-rose">{x('xch.call.muted')}</p>}
        {safety && <p role="status" data-testid="safety-note" className="flex items-start gap-2 text-[14px] text-mint"><Check size={18} className="shrink-0 mt-0.5" aria-hidden /><span>{safety === 'reported' ? x('xch.call.reportedNote') : x('xch.call.blockedNote')}</span></p>}
        <PlanBar plan={ctx.plan} seconds={seconds} index={ctx.segIndex} role={ctx.role} switchedAt={ctx.switchedAt} live={live} />
        <TopicCardBox topicCode={ctx.topicCode} level={level} minutes={ctx.plan?.sessionMin ?? ctx.prefs.sessionMin} />
        <CaptionsPanel live={live} />
        <HintsPanel live={live} />
      </div>
      <ReportSheet open={sheet === 'report'} onClose={() => setSheet('')} uid={ctx.peerUid} username={name} callId={callId} onDone={() => afterSafety('reported')} />
      <BlockSheet open={sheet === 'block'} onClose={() => setSheet('')} uid={ctx.peerUid} username={name} onDone={() => afterSafety('blocked')} />
    </Screen>
  );
}
