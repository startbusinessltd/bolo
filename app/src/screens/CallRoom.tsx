// The live community call and its summary. All audio and state come from the real call engine (`useCall` in lib/rtc.ts).
// Only the other person's avatar, username, language and level are shown; nothing about either person's real identity.
import { AnimatePresence, motion } from 'framer-motion';
import { Ban, Check, Clock, CloudOff, Flag, Languages, Lightbulb, Loader2, Mic, MicOff, MoreHorizontal, PhoneOff, RefreshCw, SkipForward, Sparkles, Star, Swords, Volume1, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Chip, Pill, Screen, Sheet, Wave, fadeUp, spring } from '@/components/ui';
import { Flag as LangFlag } from '@/components/Flag';
import { api } from '@/lib/api';
import { useLangName } from '@/lib/dataText';
import { lastFindOptions, localLevel, remoteLevel, useCall, type CallCredit, type EndedCall, type Peer } from '@/lib/rtc';
import { haptic } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';
import { BlockSheet, ControlButton, PeerAvatar, ReportSheet, mmss, startersFor } from './parts/CallParts';
import { DAILY_XP_CAP } from './parts/QuizKit';

const REASON: Record<EndedCall['reason'], Key> = {
  you: 'callroom.reason.you',
  peer: 'callroom.reason.peer',
  drop: 'callroom.reason.drop',
  timeout: 'callroom.reason.timeout',
  failed: 'callroom.reason.failed',
  closed: 'callroom.reason.closed',
};

/**
 * What the server said about the finished call. XP is shown only when the server confirmed it; until then the line
 * says where the call is (being saved, or kept on this phone to sync later).
 */
function CreditLine({ credit, seconds }: { credit: CallCredit | null; seconds: number }) {
  const tl = useT();
  if (!credit) return null;
  const row = 'inline-flex items-start gap-2 text-[13px] leading-snug text-left';
  if (credit.state === 'saving') return <p role="status" className={`${row} text-muted`}><Loader2 size={15} className="animate-spin shrink-0 mt-0.5" aria-hidden />{tl('callroom.savingCall')}</p>;
  if (credit.state === 'later') return <p role="status" className={`${row} text-amber`}><CloudOff size={15} className="shrink-0 mt-0.5" aria-hidden /><span>{tl('callroom.savedLater')}</span></p>;
  if (credit.state === 'none') return <p role="status" className={`${row} text-muted`}><span>{tl('callroom.notCounted')}</span></p>;
  // The server says which daily limit applied (`capped`). An older server does not: then the limit is worked out from
  // the fixed rules, as before.
  const said = credit.capped;
  if (credit.gained > 0) return <p role="status" className={`${row} text-mint font-semibold`}><Sparkles size={15} className="shrink-0 mt-0.5" aria-hidden /><span className="tabular-nums">{said?.includes('xp') ? tl('callroom.gainedCapped', { n: credit.gained, cap: DAILY_XP_CAP }) : tl('callroom.gained', { n: credit.gained })}</span></p>;
  const xpLimit = tl('callroom.xpLimit', { cap: DAILY_XP_CAP });
  const callLimit = tl('callroom.callLimit');
  const why = credit.again ? tl('callroom.saved')
    : said ? (said.includes('calls') ? callLimit : said.includes('xp') ? xpLimit : tl('callroom.saved'))
      : seconds < 60 ? tl('callroom.shortCall')
        : credit.todayXp >= DAILY_XP_CAP ? xpLimit : callLimit;
  return <p role="status" className={`${row} text-muted`}><Check size={15} className="text-mint shrink-0 mt-0.5" aria-hidden /><span>{why}</span></p>;
}

// How many call screens are mounted (see the same note in CallLobby: StrictMode and overlapping screen transitions).
let mounted = 0;

type WakeLockLike = { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };

export default function CallRoom() {
  const tl = useT();
  const ln = useLangName();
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
  // Less-used live controls (speaker, next person, block) sit in a "More" sheet; it closes when the call is over.
  const [more, setMore] = useState(false);
  useEffect(() => { if (!inCall) setMore(false); }, [inCall]);

  // Keep the last person on screen while this screen fades out (the store is already cleared by then).
  const who: Peer | null = inCall ? peer : ended?.peer ?? null;
  const shownWho = useRef<Peer | null>(who); if (who) shownWho.current = who;
  const shownEnded = useRef<EndedCall | null>(ended); if (ended) shownEnded.current = ended;
  const p = who ?? shownWho.current;
  if (!p) return <Screen><div /></Screen>;

  const safetyNote = safety === 'reported' ? tl('callroom.reported') : safety === 'blocked' ? tl('callroom.blocked') : '';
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
    const shownCredit = credit && credit.callId === done.callId ? credit : null;
    return (
      <Screen footer={
        <div className="flex flex-col gap-2">
          <Button icon={<SkipForward size={18} aria-hidden />} onClick={nextMatch}>{tl('callroom.nextMatch')}</Button>
          {!safety && (
            <div className="flex justify-center gap-2">
              <button onClick={() => { haptic(); setSheet('report'); }} className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-full text-[14px] font-bold text-rose"><Flag size={16} aria-hidden />{tl('callroom.report')}</button>
              <button onClick={() => { haptic(); setSheet('block'); }} className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-full text-[14px] font-bold text-rose"><Ban size={16} aria-hidden />{tl('callroom.block')}</button>
            </div>
          )}
        </div>}>
        <motion.div {...fadeUp} className="flex flex-col items-center text-center gap-4 pt-2 pb-4">
          <div className="self-stretch flex justify-end">
            <motion.button aria-label={tl('callroom.done')} whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); useCall.getState().reset(); }} className="w-11 h-11 rounded-[14px] glass grid place-items-center text-ink"><X size={20} aria-hidden /></motion.button>
          </div>

          {shownCredit?.state === 'saved' && shownCredit.gained > 0 && (
            <span aria-hidden className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full btn-mango font-display font-extrabold text-[16px] tabular-nums"><Sparkles size={16} />+{shownCredit.gained} XP</span>
          )}
          <div>
            <p className="eyebrow">{tl('callroom.ended')}</p>
            <h1 className="font-display font-extrabold text-[28px] leading-tight tracking-tight break-words mt-1">{safety || done.reason === 'failed' ? tl('callroom.callWith', { name: p.username }) : tl('callroom.greatCall', { name: p.username })}</h1>
            <p className="text-[15px] text-muted mt-1">{REASON[done.reason] ? tl(REASON[done.reason]) : tl('callroom.reason.other')}</p>
          </div>
          <PeerAvatar avatar={p.avatar} username={p.username} size={88} />

          <div className="w-full">
            <div className="font-display font-extrabold text-[17px]">{tl('callroom.howWas')}</div>
            <p className="text-[13px] text-muted mt-0.5 mb-2">{tl('callroom.optional')}</p>
            <div className="flex justify-center gap-1" role="radiogroup" aria-label={tl('callroom.rateAria')}>
              {[1, 2, 3, 4, 5].map((n) => (
                <motion.button key={n} role="radio" aria-checked={rating === n} aria-label={tl.plural('callroom.stars', n)} disabled={rated === 'saving'} whileTap={{ scale: 0.9 }} transition={spring}
                  onClick={() => { haptic(); void rate(n); }} className={`w-12 h-12 grid place-items-center rounded-full ${n <= rating ? 'text-amber' : 'text-ink/20'}`}>
                  <Star size={32} fill={n <= rating ? 'currentColor' : 'none'} strokeWidth={2.2} aria-hidden />
                </motion.button>
              ))}
            </div>
            <p className="text-[13px] min-h-[20px] mt-1" aria-live="polite">
              {rated === 'saving' && <span className="inline-flex items-center gap-1.5 text-muted"><Loader2 size={14} className="animate-spin" aria-hidden />{tl('callroom.saving')}</span>}
              {rated === 'saved' && <span className="text-mint">{tl('callroom.rated')}</span>}
              {rated === 'fail' && <span className="text-rose">{tl('callroom.rateFail')}</span>}
            </p>
          </div>

          <div className="glass rounded-[24px] px-6 py-4 flex items-center gap-3">
            <span className="w-11 h-11 rounded-[14px] bg-cyan/10 text-cyan grid place-items-center"><Clock size={22} aria-hidden /></span>
            <div className="text-left">
              <div className="text-[12px] font-semibold text-muted">{tl('callroom.length')}</div>
              <div className="font-display font-extrabold text-[30px] leading-none tabular-nums" aria-label={tl('callroom.lengthAria', { time: mmss(done.seconds) })}>{mmss(done.seconds)}</div>
            </div>
          </div>
          <CreditLine credit={shownCredit} seconds={done.seconds} />

          {safetyNote && <p role="status" className="flex items-start gap-2 text-[14px] text-mint text-left"><Check size={18} className="shrink-0 mt-0.5" aria-hidden /><span>{safetyNote}</span></p>}
        </motion.div>
        {sheets}
      </Screen>
    );
  }

  // ---------- live call ----------
  const live = status === 'live';
  const lang = p.lang || lastFindOptions()?.lang || 'en';
  const langName = ln(lang);
  const { topics, native } = startersFor(lang);
  const open = starter ? topics.find((t) => t.id === starter.id) : undefined;
  return (
    <Screen footer={
      <div className="grid grid-cols-4 items-end">
        <ControlButton icon={muted ? <MicOff size={22} aria-hidden /> : <Mic size={22} aria-hidden />} label={muted ? tl('callroom.unmute') : tl('callroom.mute')} active={muted} onClick={() => useCall.getState().toggleMute()} />
        <ControlButton icon={<Flag size={22} aria-hidden />} label={tl('callroom.report')} tone="warn" disabled={!!pending || !!safety} onClick={() => setSheet('report')} />
        <ControlButton icon={<MoreHorizontal size={22} aria-hidden />} label={tl('callroom.more')} onClick={() => setMore(true)} />
        <ControlButton icon={<PhoneOff size={24} aria-hidden />} label={pending === 'end' ? tl('callroom.ending') : tl('callroom.endCall')} tone="danger" busy={pending === 'end'} disabled={!!pending} onClick={hangUp} />
      </div>}>
      <div className="flex flex-col gap-4 pt-1 pb-4">
        <div className="flex items-center justify-between gap-2" aria-live="polite">
          <span className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full glass font-display font-extrabold text-[15px] tabular-nums" role="timer" aria-label={tl('callroom.timeAria')}>
            <span className={`w-2 h-2 rounded-full ${live ? 'bg-rose animate-pulse' : 'bg-dim'}`} aria-hidden />{mmss(live ? seconds : 0)}
          </span>
          {live ? <Pill tone="mint" icon={<span className="w-2 h-2 rounded-full bg-mint" aria-hidden />}>{tl('callroom.live')}</Pill> : <Pill tone="amber" icon={<Loader2 size={14} className="animate-spin" aria-hidden />}>{tl('callroom.connecting')}</Pill>}
        </div>

        <div className="flex flex-col items-center text-center gap-2.5">
          <div className="relative grid place-items-center p-2">
            <span aria-hidden className={`absolute inset-0 rounded-full border-[3px] ${live ? 'border-mint/50 motion-safe:animate-pulse' : 'border-ink/10'}`} />
            <PeerAvatar avatar={p.avatar} username={p.username} size={112} />
            {p.lang && <span aria-hidden className="absolute bottom-1.5 right-1.5 rounded-full bg-surface p-[3px] shadow-sm"><LangFlag code={p.lang} size={30} /></span>}
          </div>
          <h1 className="font-display font-extrabold text-[24px] leading-tight break-all">{p.username}</h1>
          <p className="text-[14px] font-semibold text-muted flex items-center gap-1.5"><Languages size={15} className="text-cyan" aria-hidden />{langName}{p.level ? ` · ${tl('callroom.level', { n: p.level })}` : ''}</p>
        </div>

        {safetyNote && <p role="status" className="flex items-start gap-2 text-[14px] text-mint text-left"><Check size={18} className="shrink-0 mt-0.5" aria-hidden /><span>{safetyNote}</span></p>}

        <Card className="w-full !p-5 rounded-[24px] text-center">
          <Wave level={remoteLevel} bars={30} height={52} />
          <p className="text-[12px] text-muted mt-1">{live ? p.username : tl('callroom.settingUp')}</p>
          <div className="mt-3 flex items-center justify-end gap-3 rounded-[18px] bg-cyan/10 px-3 py-2">
            <span className={`text-[12px] font-semibold ${muted ? 'text-rose' : 'text-cyan'}`}>{muted ? tl('callroom.youMuted') : tl('callroom.you')}</span>
            <Wave level={localLevel} bars={12} height={22} color="rgb(var(--mint))" />
          </div>
        </Card>

        {topic && (
          <Card glow className="w-full text-left">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-cyan mb-1"><Swords size={16} aria-hidden />{tl('callroom.sharedTopic')}</div>
            <p className="font-display font-bold text-[16px] leading-snug">{topic}</p>
          </Card>
        )}

        <section className="w-full text-left rounded-[24px] p-4 bg-amber/10 border border-amber/30" aria-label={tl('callroom.startersAria')}>
          <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-wide uppercase text-amber mb-3"><Lightbulb size={16} aria-hidden />{tl('callroom.stuck')}</h2>
          <div className="-mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar">
            {topics.map((t) => <Chip key={t.id} active={starter?.id === t.id} className="shrink-0" onClick={() => setStarter((s) => (s?.id === t.id ? null : { id: t.id, i: 0 }))}>{t.label}</Chip>)}
          </div>
          <AnimatePresence mode="wait">
            {open && starter && (
              <motion.div key={`${starter.id}-${starter.i}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="mt-3 rounded-[20px] bg-surface p-4">
                <p className="text-[12px] text-muted mb-1">{native ? tl('callroom.couldSay') : tl('callroom.ideaIn', { lang: langName })}</p>
                <p className="text-[16px] font-bold leading-snug" lang={native ? lang : 'en'}>“{open.lines[starter.i % open.lines.length]}”</p>
                {open.lines.length > 1 && <Chip className="mt-3" icon={<RefreshCw size={16} aria-hidden />} onClick={() => setStarter({ id: starter.id, i: starter.i + 1 })}>{tl('callroom.another')}</Chip>}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
      <Sheet open={more} onClose={() => setMore(false)} title={tl('callroom.moreOptions')}>
        <div className="grid grid-cols-3 gap-2 pt-2 pb-2">
          <ControlButton icon={speaker ? <Volume2 size={22} aria-hidden /> : <Volume1 size={22} aria-hidden />} label={speaker ? tl('callroom.speaker') : tl('callroom.low')} active={speaker} onClick={() => useCall.getState().toggleSpeaker()} />
          <ControlButton icon={<SkipForward size={22} aria-hidden />} label={pending === 'next' ? tl('callroom.finding') : tl('callroom.nextPerson')} busy={pending === 'next'} disabled={!!pending} onClick={() => { setMore(false); nextPerson(); }} />
          <ControlButton icon={<Ban size={22} aria-hidden />} label={tl('callroom.block')} tone="warn" disabled={!!pending || !!safety} onClick={() => { setMore(false); setSheet('block'); }} />
        </div>
      </Sheet>
      {sheets}
    </Screen>
  );
}
