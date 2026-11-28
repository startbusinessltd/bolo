// Community calls: gate, setup, matching and the proposed match. The live call itself is CallRoom (/community/call).
// Everything here is driven by the real call engine (`useCall` in lib/rtc.ts); nothing is simulated.
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Clock, CloudOff, Languages, Loader2, Lock, MessageCircle, PhoneCall, PhoneOff, RotateCcw, ShieldCheck, ShieldOff, SkipForward, Swords, TriangleAlert, Users, WifiOff, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Chip, IconBadge, Pill, Screen, Segmented, Title, fadeUp, item, stagger } from '@/components/ui';
import { useOldServer, useOnline } from '@/components/Safety';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { CEFR, LANGUAGES, langByCode } from '@/lib/data';
import { lastFindOptions, useCall, type FindOptions, type MatchPref } from '@/lib/rtc';
import { callReady, measuredLevel, useStore } from '@/lib/store';
import { CountdownRing, ERROR_COPY, PeerAvatar, PrefPicker, Radar, RulesSheet, mmss } from './parts/CallParts';

type Level = (typeof CEFR)[number];
const isLevel = (v: string | undefined): v is Level => !!v && (CEFR as readonly string[]).includes(v);

// How many lobbies are mounted. StrictMode mounts twice in dev and a leaving screen overlaps the next one,
// so "the lobby is gone" is decided one tick after unmount, not inside the cleanup itself.
let mounted = 0;

export default function CallLobby() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode: FindOptions['mode'] = params.get('mode') === 'challenge' ? 'challenge' : 'talk';

  const username = useStore((s) => s.username);
  const adult = useStore((s) => s.adult);
  const gender = useStore((s) => s.gender);
  const allowCalls = useStore((s) => s.privacy?.allowCalls !== false);
  const learnLang = useStore((s) => s.learnLang);
  const dnaLevel = useStore((s) => measuredLevel(s.dna));   // '' = never measured: no level is assumed for the learner
  const needsUsername = useStore((s) => s.needsUsername);
  const ready = callReady({ username, adult, gender, needsUsername });
  const canOpposite = gender === 'male' || gender === 'female';

  const status = useCall((s) => s.status);
  const error = useCall((s) => s.error);
  const waiting = useCall((s) => s.waiting);
  const peer = useCall((s) => s.peer);
  const callId = useCall((s) => s.callId);
  const expires = useCall((s) => s.expires);
  const accepted = useCall((s) => s.accepted);
  const missed = useCall((s) => s.missed);

  const [lang, setLang] = useState<string>(() => { const l = lastFindOptions()?.lang; return l && LANGUAGES.some((x) => x.code === l) ? l : learnLang; });
  // '' = any level: the default until a level was really measured (or picked here)
  const [level, setLevel] = useState<Level | ''>(() => { const last = lastFindOptions(); return last ? (isLevel(last.level) ? last.level : '') : isLevel(dnaLevel) ? dnaLevel : ''; });
  const [pref, setPref] = useState<MatchPref>(() => { const p = lastFindOptions()?.pref; return p && (p !== 'opposite' || canOpposite) ? p : 'any'; });
  const [rules, setRules] = useState(false);
  // the chosen language first, then the catalogue order (fixed at mount so chips do not jump while picking)
  const [languages] = useState(() => [...LANGUAGES].sort((a, b) => Number(b.code === lang) - Number(a.code === lang)));

  useEffect(() => { if (pref === 'opposite' && !canOpposite) setPref('any'); }, [pref, canOpposite]);

  // Fresh identity from the server (suspension, calls switched off on another device). The store copy is the fallback.
  const [me, setMe] = useState<'loading' | 'ok' | 'fail'>('loading');
  const [meWhy, setMeWhy] = useState<FailKind>('unavailable');
  const [suspendedUntil, setSuspendedUntil] = useState(0);
  const alive = useRef(true);
  const checkMe = useCallback(() => {
    setMe('loading');
    api.me().then((m) => { if (alive.current) { setSuspendedUntil(typeof m.suspendedUntil === 'number' ? m.suspendedUntil : 0); setMe('ok'); } }).catch((e) => { if (alive.current) { setMeWhy(whyFailed(e)); setMe('fail'); } });
  }, []);
  useEffect(() => { alive.current = true; checkMe(); return () => { alive.current = false; }; }, [checkMe]);
  // Three different reasons a search cannot work, never mixed up: this phone is offline, or the server this app talks to
  // is an older one without community calls (the phone's internet is fine then).
  const online = useOnline();
  const oldServer = useOldServer();
  const [rechecked, setRechecked] = useState(false);                  // "Check again" was tapped on the old-server screen
  const suspended = suspendedUntil > Date.now();

  // The call is starting: hand over to the call screen. The search must not be cancelled by this navigation.
  // A finished call whose summary was not closed yet (the app was closed or reloaded mid-call) is shown there too.
  const hasSummary = useCall((s) => s.status === 'ended' && !!s.ended);
  useEffect(() => { if (status === 'joining' || status === 'live' || hasSummary) navigate('/community/call', { replace: true }); }, [status, hasSummary, navigate]);

  // Leaving the lobby (another tab, back button) stops the search and frees the microphone and the socket.
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      window.setTimeout(() => {
        if (mounted > 0) return;
        const c = useCall.getState();
        if (c.status === 'connecting' || c.status === 'queued' || c.status === 'matched') { c.cancel(); c.reset(); }
        else if (c.status === 'idle' || c.status === 'error') c.reset();
        // joining / live / ended belong to the call screen
      }, 0);
    };
  }, []);

  const searching = status === 'connecting' || status === 'queued' || status === 'matched';
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!searching) { setElapsed(0); return; }
    const t0 = Date.now();
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [searching]);

  // A proposed match that fell through (they skipped or did not answer) puts us back in the queue: say so.
  const prev = useRef(status); const skipped = useRef(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (prev.current === 'matched' && status === 'queued') setNote(skipped.current ? '' : 'That match did not go ahead. Still looking.');
    else if (status === 'matched' || !searching) setNote('');
    if (status !== 'matched') skipped.current = false;
    prev.current = status;
  }, [status, searching]);

  // seconds the server gave to answer this match (for the ring)
  const total = useMemo(() => useCall.getState().expires || 15, [callId]); // eslint-disable-line react-hooks/exhaustive-deps

  const options: FindOptions = { lang, level, pref, mode };
  const start = (o: FindOptions = options) => { void useCall.getState().find(o); };
  const retry = () => start(lastFindOptions() ?? options);
  const widen = () => { setPref('any'); const c = useCall.getState(); const o: FindOptions = { ...(lastFindOptions() ?? options), pref: 'any' }; c.cancel(); void c.find(o); };
  const toIdentity = () => navigate('/identity?from=community');

  const heading = mode === 'challenge'
    ? <Title lead="Same topic, two speakers">Speaking <em>challenge</em></Title>
    : <Title lead="Real people, real practice">Talk to a <em>learner</em></Title>;

  // ---------- an older server: no community calls there, so no search is offered ----------
  if (oldServer && !searching && status !== 'joining' && status !== 'live') {
    return (
      <Screen nav footer={<Button icon={<MessageCircle size={18} aria-hidden />} onClick={() => navigate('/tutor')}>Talk to your tutor</Button>}>
        <motion.div {...fadeUp} className="pt-4">
          {heading}
          <Card className="mt-5" role="status">
            <div className="flex items-center gap-3 mb-2"><IconBadge tone="soft"><CloudOff size={18} aria-hidden /></IconBadge><div className="font-display font-bold text-[16px]">Calls are not available yet</div></div>
            <p className="text-[14px] text-muted">Calls with other learners need a newer Bolo server than the one this app is connected to. Your internet is fine, and nothing is wrong with your phone or your profile. Your tutor still works.</p>
          </Card>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Chip icon={me === 'loading' ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <RotateCcw size={16} aria-hidden />} onClick={() => { if (me !== 'loading') { setRechecked(true); checkMe(); } }}>Check again</Chip>
            {rechecked && me === 'fail' && <span className="text-[12px] text-dim" aria-live="polite">Still not available.</span>}
          </div>
        </motion.div>
      </Screen>
    );
  }

  // ---------- locked: profile not ready ----------
  if (!ready) {
    const needs = [{ ok: !!username && !needsUsername, t: needsUsername ? 'A new username (yours now contains your real name)' : 'A username (your real name is never shown)' }, { ok: adult, t: 'Confirm you are 18 or older' }, { ok: !!gender, t: 'Your gender, for matching preferences' }];
    return (
      <Screen nav footer={<Button icon={<ShieldCheck size={18} aria-hidden />} onClick={toIdentity}>Set up my call profile</Button>}>
        <motion.div variants={stagger} initial="hidden" animate="show" className="pb-4">
          <motion.div variants={item} className="pt-4">{heading}</motion.div>
          <motion.div variants={item} className="mt-5">
            <Card>
              <div className="flex items-center gap-3 mb-3"><IconBadge tone="soft"><Lock size={18} aria-hidden /></IconBadge><div className="font-display font-bold text-[16px]">Three quick things first</div></div>
              <p className="text-[14px] text-muted mb-4">Voice calls connect you with other registered learners. To keep them safe we need:</p>
              <ul className="space-y-3">
                {needs.map((n) => (
                  <li key={n.t} className="flex items-start gap-3 text-[14px]">
                    <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${n.ok ? 'bg-mint/15 text-mint' : 'bg-ink/10 text-dim'}`}>{n.ok ? <Check size={14} aria-label="Done" /> : <X size={14} aria-label="Missing" />}</span>
                    <span className={n.ok ? 'text-muted' : 'text-ink'}>{n.t}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </motion.div>
          <motion.p variants={item} className="text-[13px] text-muted mt-4">It takes a few taps. No typing.</motion.p>
        </motion.div>
      </Screen>
    );
  }

  // ---------- calls switched off in Privacy ----------
  if (!allowCalls && !searching && status !== 'joining' && status !== 'live') {
    return (
      <Screen nav footer={<Button onClick={() => navigate('/privacy')}>Open Privacy</Button>}>
        <motion.div {...fadeUp} className="pt-4">
          {heading}
          <Card className="mt-5">
            <div className="flex items-center gap-3 mb-2"><IconBadge tone="soft"><ShieldOff size={18} aria-hidden /></IconBadge><div className="font-display font-bold text-[16px]">Calls are switched off</div></div>
            <p className="text-[14px] text-muted">You turned community calls off. Switch them back on in Privacy to find a speaking partner.</p>
          </Card>
        </motion.div>
      </Screen>
    );
  }

  // ---------- error ----------
  if (status === 'error') {
    const code = error || 'BAD_STATE';
    const copy = ERROR_COPY[code] ?? ERROR_COPY.BAD_STATE;
    const primary = code === 'PROFILE_INCOMPLETE' ? <Button onClick={toIdentity}>Finish profile</Button>
      : code === 'CALLS_OFF' ? <Button onClick={() => navigate('/privacy')}>Open Privacy</Button>
      : code === 'PREF_NEEDS_GENDER' ? <Button onClick={() => { setPref('any'); start({ ...(lastFindOptions() ?? options), pref: 'any' }); }}>Try with Anyone</Button>
      : <Button onClick={retry}>Try again</Button>;
    return (
      <Screen nav footer={<div className="flex gap-3"><Button variant="ghost" onClick={() => useCall.getState().reset()}>Back</Button>{primary}</div>}>
        <motion.div {...fadeUp} className="h-full flex flex-col items-center justify-center text-center gap-4 pb-6" role="alert">
          <div className="w-16 h-16 rounded-full grid place-items-center bg-rose/10 text-rose border border-rose/40"><TriangleAlert size={26} aria-hidden /></div>
          <h1 className="font-display font-extrabold text-[24px] leading-tight">{copy.title}</h1>
          <p className="text-[15px] text-muted max-w-[300px]">{copy.body}</p>
        </motion.div>
      </Screen>
    );
  }

  // ---------- a partner is proposed ----------
  if (status === 'matched' && peer) {
    return (
      <Screen nav footer={
        <div className="flex gap-3">
          <Button variant="ghost" icon={<SkipForward size={18} aria-hidden />} onClick={() => { skipped.current = true; useCall.getState().reject(); }}>Skip</Button>
          <Button disabled={accepted} icon={accepted ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <PhoneCall size={18} aria-hidden />} onClick={() => useCall.getState().accept()}>{accepted ? 'Waiting' : 'Accept'}</Button>
        </div>}>
        <motion.div {...fadeUp} key={callId} className="h-full flex flex-col items-center justify-center text-center gap-4 pb-4">
          <p className="text-[15px] text-muted">Partner found</p>
          <CountdownRing left={expires} total={total}><PeerAvatar avatar={peer.avatar} username={peer.username} size={104} /></CountdownRing>
          <h1 className="font-display font-extrabold text-[26px] leading-tight break-all">{peer.username}</h1>
          <div className="flex flex-wrap justify-center gap-2">
            <Pill icon={<Languages size={14} className="text-cyan" aria-hidden />}>{langByCode(peer.lang || lang).name}</Pill>
            {peer.level && <Pill>Level {peer.level}</Pill>}
            {mode === 'challenge' && <Pill tone="accent" icon={<Swords size={14} aria-hidden />}>Challenge</Pill>}
          </div>
          <p className="text-[14px] text-muted min-h-[40px] max-w-[280px]" aria-live="polite">
            {accepted ? 'Waiting for them…' : expires > 0 ? <>Answer in <span className="text-ink font-semibold tabular-nums">{expires} s</span>. Voice only, usernames only.</> : 'Time is up. Finding someone else…'}
          </p>
        </motion.div>
      </Screen>
    );
  }

  // ---------- searching (and the short hand-over to the call screen) ----------
  if (searching || status === 'joining' || status === 'live') {
    const starting = status === 'joining' || status === 'live';
    const o = lastFindOptions() ?? options;
    return (
      <Screen nav footer={starting ? undefined : <Button variant="ghost" icon={<PhoneOff size={18} aria-hidden />} onClick={() => useCall.getState().cancel()}>Cancel</Button>}>
        <div className="h-full flex flex-col items-center justify-center text-center gap-4 pb-4">
          <Radar />
          <h1 className="font-display font-extrabold text-[24px] leading-tight" aria-live="polite">{starting ? 'Starting your call…' : status === 'connecting' ? 'Getting ready…' : 'Looking for a partner…'}</h1>
          <div className="flex flex-wrap justify-center gap-2">
            <Pill icon={<Languages size={14} className="text-cyan" aria-hidden />}>{langByCode(o.lang).name} · {o.level || 'Any level'}</Pill>
            {!starting && <Pill icon={<Clock size={14} className="text-cyan" aria-hidden />}><span className="tabular-nums">{mmss(elapsed)}</span></Pill>}
            {!starting && waiting > 0 && <Pill icon={<Users size={14} className="text-cyan" aria-hidden />}>{waiting} waiting</Pill>}
          </div>
          <div className="min-h-[96px] flex flex-col items-center gap-3 max-w-[300px]" aria-live="polite">
            {status === 'connecting' && <p className="text-[14px] text-muted">Allow the microphone if your phone asks.</p>}
            {note && <p className="text-[14px] text-muted">{note}</p>}
            <AnimatePresence>
              {status === 'queued' && elapsed >= 20 && (
                <motion.div {...fadeUp} exit={{ opacity: 0 }} className="flex flex-col items-center gap-3">
                  <p className="text-[14px] text-muted">Few learners online right now. Keep waiting{o.pref !== 'any' ? ' or try Anyone' : ''}.</p>
                  {o.pref !== 'any' && <Chip icon={<Users size={16} aria-hidden />} onClick={widen}>Search Anyone</Chip>}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </Screen>
    );
  }

  // ---------- setup (idle; also after a finished call) ----------
  return (
    <Screen nav footer={<Button disabled={suspended || !online} icon={mode === 'challenge' ? <Swords size={18} aria-hidden /> : <PhoneCall size={18} aria-hidden />} onClick={() => start()}>Start matching</Button>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-4">
        <motion.div variants={item} className="pt-4">{heading}</motion.div>

        {mode === 'challenge' && (
          <motion.div variants={item} className="mt-4">
            <Card glow>
              <div className="flex items-center gap-3"><IconBadge><Swords size={18} aria-hidden /></IconBadge>
                <div><div className="font-display font-bold text-[16px]">Multiplayer speaking challenge</div><p className="text-[13px] text-muted">You and a partner get the same topic and talk it through.</p></div>
              </div>
            </Card>
          </motion.div>
        )}

        {missed && (
          <motion.div variants={item} initial="hidden" animate="show" className="mt-4" role="alert">
            <Card><div className="flex gap-3"><Clock size={20} className="text-amber shrink-0 mt-0.5" aria-hidden />
              <div><div className="font-display font-bold text-[15px]">You did not answer in time</div><p className="text-[13px] text-muted">That match was passed on to someone else. Start matching to look again.</p></div>
            </div></Card>
          </motion.div>
        )}

        {!online && (
          <motion.div variants={item} initial="hidden" animate="show" className="mt-4" role="alert">
            <Card><div className="flex gap-3"><WifiOff size={20} className="text-amber shrink-0 mt-0.5" aria-hidden />
              <div><div className="font-display font-bold text-[15px]">Your phone is offline</div><p className="text-[13px] text-muted">Calls need the internet. Start matching works again as soon as you are connected.</p></div>
            </div></Card>
          </motion.div>
        )}

        {suspended && (
          <motion.div variants={item} className="mt-4" role="alert">
            <Card><div className="flex gap-3"><TriangleAlert size={20} className="text-amber shrink-0 mt-0.5" aria-hidden />
              <div><div className="font-display font-bold text-[15px]">Calls are paused</div><p className="text-[13px] text-muted">Calling is paused for 24 hours after several reports. It opens again around {new Date(suspendedUntil).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</p></div>
            </div></Card>
          </motion.div>
        )}

        <motion.section variants={item} className="mt-5" aria-label="Language to practise">
          <h2 className="text-[13px] font-semibold text-muted mb-2">Language to practise</h2>
          <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar">
            {languages.map((l) => <Chip key={l.code} active={l.code === lang} onClick={() => setLang(l.code)} className="shrink-0">{l.name}</Chip>)}
          </div>
        </motion.section>

        <motion.section variants={item} className="mt-5" aria-label="Your speaking level">
          <h2 className="text-[13px] font-semibold text-muted mb-2">Your speaking level</h2>
          <Segmented<Level | ''> id="call-level" value={level} onChange={setLevel} options={CEFR.map((c) => ({ value: c, label: c }))} />
          <div className="mt-2 flex items-center gap-3">
            <Chip active={level === ''} onClick={() => setLevel('')} className="shrink-0">Any level</Chip>
            {level === '' && <p className="text-[12px] text-muted leading-snug">{dnaLevel ? 'You are matched with learners of every level, and no level is shown for you.' : 'Your level is not measured yet, so none is shown. You are matched with learners of every level.'}</p>}
          </div>
        </motion.section>

        <motion.section variants={item} className="mt-5" aria-label="Who to match with">
          <h2 className="text-[13px] font-semibold text-muted mb-2">Match me with</h2>
          <PrefPicker value={pref} onChange={setPref} canOpposite={canOpposite} />
          {!canOpposite && <p className="text-[12px] text-dim mt-2">Opposite gender needs Man or Woman set in your profile.</p>}
        </motion.section>

        <motion.div variants={item} className="mt-5 flex items-start gap-3">
          <ShieldCheck size={18} className="text-mint shrink-0 mt-0.5" aria-hidden />
          <p className="text-[13px] text-muted">Only registered Bolo learners. Only usernames are shown. Be kind.</p>
        </motion.div>
        <motion.div variants={item} className="mt-3 flex flex-wrap items-center gap-2">
          <Chip icon={<ShieldCheck size={16} aria-hidden />} onClick={() => setRules(true)}>Community rules</Chip>
          {me === 'loading' && <span className="inline-flex items-center gap-1.5 text-[12px] text-dim"><Loader2 size={14} className="animate-spin" aria-hidden />Checking your profile</span>}
          {me === 'fail' && online && <span className="text-[12px] text-dim">{meWhy === 'unreachable' ? 'No answer from Bolo just now. You can still try.' : 'Your profile could not be refreshed just now. Your internet is fine; you can still try.'}</span>}
        </motion.div>
      </motion.div>
      <RulesSheet open={rules} onClose={() => setRules(false)} />
    </Screen>
  );
}
