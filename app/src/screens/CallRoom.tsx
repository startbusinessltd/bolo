// The live community call and its summary. All audio and state come from the real call engine (`useCall` in lib/rtc.ts).
// Only the other person's avatar, username, language and level are shown; nothing about either person's real identity.
import { AnimatePresence, motion } from 'framer-motion';
import { Ban, Check, CloudOff, Flag, Languages, Lightbulb, Loader2, Mic, MicOff, PhoneOff, RefreshCw, SkipForward, Sparkles, Star, Swords, Volume1, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Chip, Pill, Screen, Wave, fadeUp, spring } from '@/components/ui';
import { api } from '@/lib/api';
import { langByCode } from '@/lib/data';
import { lastFindOptions, localLevel, remoteLevel, useCall, type CallCredit, type EndedCall, type Peer } from '@/lib/rtc';
import { haptic } from '@/lib/store';
import { BlockSheet, ControlButton, PeerAvatar, ReportSheet, mmss, startersFor } from './parts/CallParts';
import { DAILY_XP_CAP } from './parts/QuizKit';

const REASON: Record<EndedCall['reason'], string> = {
  you: 'You ended the call',
  peer: 'They left the call',
  drop: 'The connection dropped',
  timeout: 'You reached the 30 minute limit',
  failed: 'The connection failed',
  closed: 'The app was closed during the call',
};

/**
 * What the server said about the finished call. XP is shown only when the server confirmed it; until then the line
 * says where the call is (being saved, or kept on this phone to sync later).
 */
function CreditLine({ credit, seconds }: { credit: CallCredit | null; seconds: number }) {
  if (!credit) return null;
  const row = 'inline-flex items-start gap-2 text-[13px] leading-snug text-left';
  if (credit.state === 'saving') return <p role="status" className={`${row} text-muted`}><Loader2 size={15} className="animate-spin shrink-0 mt-0.5" aria-hidden />Saving your call</p>;
  if (credit.state === 'later') return <p role="status" className={`${row} text-amber`}><CloudOff size={15} className="shrink-0 mt-0.5" aria-hidden /><span>Call saved on this phone. It is sent to Bolo automatically as soon as our server can be reached; any XP is added then.</span></p>;
  if (credit.state === 'none') return <p role="status" className={`${row} text-muted`}><span>This call could not be counted: the server has no record of it.</span></p>;
  // The server says which daily limit applied (`capped`). An older server does not: then the limit is worked out from
  // the fixed rules, as before.
  const said = credit.capped;
  if (credit.gained > 0) return <p role="status" className={`${row} text-mint font-semibold`}><Sparkles size={15} className="shrink-0 mt-0.5" aria-hidden /><span className="tabular-nums">+{credit.gained} XP for this call{said?.includes('xp') ? ` (today's limit of ${DAILY_XP_CAP} XP is reached)` : ''}</span></p>;
  const xpLimit = `Call saved. No XP this time: you have reached today's limit of ${DAILY_XP_CAP} XP.`;
  const callLimit = 'Call saved. No XP this time: up to 5 calls a day earn XP.';
  const why = credit.again ? 'Call saved.'
    : said ? (said.includes('calls') ? callLimit : said.includes('xp') ? xpLimit : 'Call saved.')
      : seconds < 60 ? 'Call saved. Calls of one minute or more earn XP.'
        : credit.todayXp >= DAILY_XP_CAP ? xpLimit : callLimit;
  return <p role="status" className={`${row} text-muted`}><Check size={15} className="text-mint shrink-0 mt-0.5" aria-hidden /><span>{why}</span></p>;
}

// How many call screens are mounted (see the same note in CallLobby: StrictMode and overlapping screen transitions).
let mounted = 0;

type WakeLockLike = { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };

export default function CallRoom() {
  const navigate = useNavigate();
  const status = useCall((s) => s.status);
  const peer = useCall((s) => s.peer);
  const callId = useCall((s) => s.callId);
  const topic = useCall((s) => s.topic);
  const seconds = useCall((s) => s.seconds);
  const muted = useCall((s) => s.muted);
  const speaker = useCall((s) => s.speaker);
  const ended = useCall((s) => s.ended);
  const credit = useCall((s) => s.credit);

  const inCall = status === 'joining' || status === 'live';
  const valid = inCall || (status === 'ended' && !!ended);

  // Anything else (idle, searching again after Next, an error while connecting) belongs to the lobby.
  useEffect(() => { if (!valid) navigate('/community', { replace: true }); }, [valid, navigate]);

  // Leaving this screen (Android back, another route) must never leave audio running.
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      window.setTimeout(() => {
        if (mounted > 0) return;
        const c = useCall.getState();
        if (c.status === 'live' || c.status === 'joining') {
          if (!c.muted) c.toggleMute();                       // stop sending our voice at once
          c.end();
          // The server confirms with `ended` (that is also what credits the call); then free the mic and the socket.
          // If no answer comes, do it anyway.
          let unsub = () => {}; let t = 0;
          const finish = () => { unsub(); window.clearTimeout(t); const n = useCall.getState(); if (mounted === 0 && (n.status === 'ended' || n.status === 'live' || n.status === 'joining')) n.reset(); };
          unsub = useCall.subscribe((n) => { if (n.status !== 'live' && n.status !== 'joining') finish(); });
          t = window.setTimeout(finish, 2500);
        } else if (c.status === 'ended') c.reset();
      }, 0);
    };
  }, []);

  // Keep the screen awake during the call where the browser / WebView supports it.
  useEffect(() => {
    if (!inCall) return;
    const wl = (navigator as unknown as { wakeLock?: WakeLockLike }).wakeLock;
    if (!wl) return;
    let lock: { release: () => Promise<void> } | null = null; let off = false;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      wl.request('screen').then((l) => { if (off) void l.release().catch(() => {}); else lock = l; }).catch(() => { /* not allowed: the call still works */ });
    };
    ask(); document.addEventListener('visibilitychange', ask);
    return () => { off = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => {}); };
  }, [inCall]);

  // End / Next are confirmed by the server. If it never answers, the call engine closes the call itself after 4 s and
  // this screen shows the summary (lib/rtc.ts `end` / `next`): nobody is left stuck, nobody is dropped on the lobby.
  const [pending, setPending] = useState<'' | 'end' | 'next'>('');
  const hangUp = () => { if (pending) return; setPending('end'); useCall.getState().end(); };
  const nextPerson = () => { if (pending) return; setPending('next'); useCall.getState().next(); };

  const [sheet, setSheet] = useState<'' | 'report' | 'block'>('');
  const [safety, setSafety] = useState<'' | 'reported' | 'blocked'>('');
  const afterSafety = (kind: 'reported' | 'blocked') => {
    setSafety(kind); setSheet('');
    const s = useCall.getState().status;
    if (s === 'live' || s === 'joining') { setPending('end'); useCall.getState().end(); }
  };

  const [rating, setRating] = useState(0);
  const [rated, setRated] = useState<'' | 'saving' | 'saved' | 'fail'>('');
  const rate = async (n: number) => {
    if (!ended || rated === 'saving') return;
    setRating(n); setRated('saving');
    const r = await api.callFeedback(ended.callId, n);
    setRated(r ? 'saved' : 'fail');
  };

  const [starter, setStarter] = useState<{ id: string; i: number } | null>(null);

  // Keep the last person on screen while this screen fades out (the store is already cleared by then).
  const who: Peer | null = inCall ? peer : ended?.peer ?? null;
  const shownWho = useRef<Peer | null>(who); if (who) shownWho.current = who;
  const shownEnded = useRef<EndedCall | null>(ended); if (ended) shownEnded.current = ended;
  const p = who ?? shownWho.current;
  if (!p) return <Screen><div /></Screen>;

  const safetyNote = safety === 'reported' ? 'Thanks. We blocked this person for you.' : safety === 'blocked' ? 'Blocked. You will not be matched with them again.' : '';
  const done = inCall ? null : ended ?? shownEnded.current;
  const sheets = (
    <>
      <ReportSheet open={sheet === 'report'} onClose={() => setSheet('')} uid={p.uid} username={p.username} callId={done ? done.callId : callId} onDone={() => afterSafety('reported')} />
      <BlockSheet open={sheet === 'block'} onClose={() => setSheet('')} uid={p.uid} username={p.username} onDone={() => afterSafety('blocked')} />
    </>
  );

  // ---------- summary ----------
  if (done) {
    const nextMatch = () => { const c = useCall.getState(); if (lastFindOptions()) c.next(); else c.reset(); };
    return (
      <Screen footer={
        <div className="flex gap-3">
          <Button variant="ghost" className="!w-auto shrink-0 !px-7" onClick={() => useCall.getState().reset()}>Done</Button>
          <Button className="flex-1 !px-4 whitespace-nowrap" icon={<SkipForward size={18} aria-hidden />} onClick={nextMatch}>Next match</Button>
        </div>}>
        <motion.div {...fadeUp} className="flex flex-col items-center text-center gap-3 pt-6 pb-4">
          <p className="text-[15px] text-muted">Call ended</p>
          <PeerAvatar avatar={p.avatar} username={p.username} size={88} />
          <h1 className="font-display font-extrabold text-[24px] leading-tight break-all">{p.username}</h1>
          <div className="font-display font-extrabold text-[48px] leading-none tabular-nums" aria-label={`Call length ${mmss(done.seconds)}`}>{mmss(done.seconds)}</div>
          <p className="text-[14px] text-muted">{REASON[done.reason] ?? 'The call ended'}</p>
          <CreditLine credit={credit && credit.callId === done.callId ? credit : null} seconds={done.seconds} />

          {safetyNote && <p role="status" className="flex items-start gap-2 text-[14px] text-mint text-left"><Check size={18} className="shrink-0 mt-0.5" aria-hidden /><span>{safetyNote}</span></p>}

          <Card className="w-full mt-2">
            <div className="font-display font-bold text-[16px] mb-1">How was the call?</div>
            <p className="text-[13px] text-muted mb-2">Optional. Only Bolo sees this.</p>
            <div className="flex justify-center gap-1" role="radiogroup" aria-label="Rate this call">
              {[1, 2, 3, 4, 5].map((n) => (
                <motion.button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} disabled={rated === 'saving'} whileTap={{ scale: 0.9 }} transition={spring}
                  onClick={() => { haptic(); void rate(n); }} className={`w-12 h-12 grid place-items-center rounded-full ${n <= rating ? 'text-amber' : 'text-dim'}`}>
                  <Star size={28} fill={n <= rating ? 'currentColor' : 'none'} aria-hidden />
                </motion.button>
              ))}
            </div>
            <p className="text-[13px] min-h-[20px] mt-1" aria-live="polite">
              {rated === 'saving' && <span className="inline-flex items-center gap-1.5 text-muted"><Loader2 size={14} className="animate-spin" aria-hidden />Saving</span>}
              {rated === 'saved' && <span className="text-mint">Thanks for the rating.</span>}
              {rated === 'fail' && <span className="text-rose">Could not save your rating. Tap a star to try again.</span>}
            </p>
          </Card>

          {!safety && (
            <div className="flex flex-wrap justify-center gap-2 mt-1">
              <Chip icon={<Flag size={16} aria-hidden />} onClick={() => setSheet('report')}>Report</Chip>
              <Chip icon={<Ban size={16} aria-hidden />} onClick={() => setSheet('block')}>Block</Chip>
            </div>
          )}
        </motion.div>
        {sheets}
      </Screen>
    );
  }

  // ---------- live call ----------
  const live = status === 'live';
  const lang = p.lang || lastFindOptions()?.lang || 'en';
  const langName = langByCode(lang).name;
  const { topics, native } = startersFor(lang);
  const open = starter ? topics.find((t) => t.id === starter.id) : undefined;
  return (
    <Screen footer={
      <div className="grid grid-cols-3 gap-y-3">
        <ControlButton icon={muted ? <MicOff size={22} aria-hidden /> : <Mic size={22} aria-hidden />} label={muted ? 'Unmute' : 'Mute'} active={muted} onClick={() => useCall.getState().toggleMute()} />
        <ControlButton icon={speaker ? <Volume2 size={22} aria-hidden /> : <Volume1 size={22} aria-hidden />} label={speaker ? 'Speaker' : 'Low'} active={speaker} onClick={() => useCall.getState().toggleSpeaker()} />
        <ControlButton icon={<SkipForward size={22} aria-hidden />} label={pending === 'next' ? 'Finding' : 'Next person'} busy={pending === 'next'} disabled={!!pending} onClick={nextPerson} />
        <ControlButton icon={<Flag size={22} aria-hidden />} label="Report" tone="warn" disabled={!!pending || !!safety} onClick={() => setSheet('report')} />
        <ControlButton icon={<Ban size={22} aria-hidden />} label="Block" tone="warn" disabled={!!pending || !!safety} onClick={() => setSheet('block')} />
        <ControlButton icon={<PhoneOff size={22} aria-hidden />} label={pending === 'end' ? 'Ending' : 'End call'} tone="danger" busy={pending === 'end'} disabled={!!pending} onClick={hangUp} />
      </div>}>
      <div className="flex flex-col items-center text-center gap-3 pt-2 pb-4">
        <div className="flex flex-wrap justify-center gap-2" aria-live="polite">
          {live ? <Pill tone="mint" icon={<span className="w-2 h-2 rounded-full bg-mint" aria-hidden />}>Live</Pill> : <Pill tone="amber" icon={<Loader2 size={14} className="animate-spin" aria-hidden />}>Connecting…</Pill>}
          <Pill icon={<Languages size={14} className="text-cyan" aria-hidden />}>{langName}</Pill>
          {p.level && <Pill>Level {p.level}</Pill>}
        </div>

        <PeerAvatar avatar={p.avatar} username={p.username} size={96} />
        <h1 className="font-display font-extrabold text-[24px] leading-tight break-all">{p.username}</h1>
        <div className="font-display font-extrabold text-[44px] leading-none tabular-nums" role="timer" aria-label="Call time">{mmss(live ? seconds : 0)}</div>

        {safetyNote && <p role="status" className="flex items-start gap-2 text-[14px] text-mint text-left"><Check size={18} className="shrink-0 mt-0.5" aria-hidden /><span>{safetyNote}</span></p>}

        <Card className="w-full">
          <Wave level={remoteLevel} bars={30} height={52} />
          <p className="text-[12px] text-muted mt-1">{live ? p.username : 'Setting up the voice connection'}</p>
          <div className="mt-3 flex items-center justify-center gap-3">
            <span className={`text-[12px] ${muted ? 'text-rose' : 'text-muted'}`}>{muted ? 'You are muted' : 'You'}</span>
            <Wave level={localLevel} bars={12} height={22} color="rgb(var(--mint))" />
          </div>
        </Card>

        {topic && (
          <Card glow className="w-full text-left">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-cyan mb-1"><Swords size={16} aria-hidden />Your shared topic</div>
            <p className="font-display font-bold text-[16px] leading-snug">{topic}</p>
          </Card>
        )}

        <section className="w-full text-left" aria-label="Conversation starters">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-muted mb-2"><Lightbulb size={16} className="text-cyan" aria-hidden />Stuck? Tap an idea</h2>
          <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar">
            {topics.map((t) => <Chip key={t.id} active={starter?.id === t.id} className="shrink-0" onClick={() => setStarter((s) => (s?.id === t.id ? null : { id: t.id, i: 0 }))}>{t.label}</Chip>)}
          </div>
          <AnimatePresence mode="wait">
            {open && starter && (
              <motion.div key={`${starter.id}-${starter.i}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="mt-3 rounded-xl2 hairline bg-surface2 p-4">
                <p className="text-[12px] text-muted mb-1">{native ? 'You could say' : `An idea. Say it in ${langName}`}</p>
                <p className="text-[16px] font-medium leading-snug" lang={native ? lang : 'en'}>{open.lines[starter.i % open.lines.length]}</p>
                {open.lines.length > 1 && <Chip className="mt-3" icon={<RefreshCw size={16} aria-hidden />} onClick={() => setStarter({ id: starter.id, i: starter.i + 1 })}>Another</Chip>}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
      {sheets}
    </Screen>
  );
}
