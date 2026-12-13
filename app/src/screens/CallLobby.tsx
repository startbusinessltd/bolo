// Community calls: gate, setup, matching and the proposed match. The live call itself is CallRoom (/community/call).
// Everything here is driven by the real call engine (`useCall` in lib/rtc.ts); nothing is simulated.
import { AnimatePresence, motion } from 'framer-motion';
import { AtSign, Check, Clock, CloudOff, Languages, Lightbulb, Loader2, Lock, MessageCircle, PhoneCall, PhoneOff, RotateCcw, ShieldCheck, ShieldOff, SkipForward, Swords, TriangleAlert, UserRound, Users, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Chip, Img, Pill, Screen, Segmented, Title, fadeUp, item, stagger } from '@/components/ui';
import { useOldServer, useOnline } from '@/components/Safety';
import { api, whyFailed, type FailKind } from '@/lib/api';
import { CEFR, LANGUAGES, companionById } from '@/lib/data';
import { useLangName } from '@/lib/dataText';
import { lastFindOptions, useCall, type FindOptions, type MatchPref } from '@/lib/rtc';
import { callReady, haptic, measuredLevel, useStore } from '@/lib/store';
import { NameSheet } from './parts/NameSheet';
import ExchangeEntryCard from './exchange/EntryCard';
import { translate, translateRich, uiLangOf, type Key, type Params } from '@/lib/i18n';
import { CallBlocked, CountdownRing, ERROR_COPY, PeerAvatar, PrefPicker, Radar, RulesSheet, mmss, startersFor } from './parts/CallParts';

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
  // Age gate (FEAT-007): with it on, the server's band decides (only 18+ can be matched); gate off = exactly as before.
  const grown = useStore((s) => (s.ageGate ? s.ageBand === '18+' : s.adult));
  const minor = useStore((s) => s.ageGate && s.ageBand === '13-17');
  const ageNeeded = useStore((s) => s.ageGate && s.ageNeeded);
  const companionId = useStore((s) => s.companionId);
  const appLang = useStore(uiLangOf);
  const ln = useLangName();
  const tm = (k: Key, p?: Params) => translate(appLang, k, p);
  const tr = (k: Key, p?: Record<string, ReactNode>) => translateRich(appLang, k, p);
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
  const [banned, setBanned] = useState(false);
  const alive = useRef(true);
  const checkMe = useCallback(() => {
    setMe('loading');
    api.me().then((m) => { if (alive.current) { setSuspendedUntil(typeof m.suspendedUntil === 'number' ? m.suspendedUntil : 0); setBanned((m as { banned?: unknown }).banned === true); setMe('ok'); } }).catch((e) => { if (alive.current) { setMeWhy(whyFailed(e)); setMe('fail'); } });
  }, []);
  useEffect(() => { alive.current = true; checkMe(); return () => { alive.current = false; }; }, [checkMe]);
  // Three different reasons a search cannot work, never mixed up: this phone is offline, or the server this app talks to
  // is an older one without community calls (the phone's internet is fine then).
  const online = useOnline();
  const oldServer = useOldServer();
  const [rechecked, setRechecked] = useState(false);                  // "Check again" was tapped on the old-server screen
  const suspended = suspendedUntil > Date.now();
  // the server just refused a search as paused / banned: refresh the end date (the refusal itself is final, never retried)
  useEffect(() => { if (status === 'error' && (error === 'SUSPENDED' || error === 'BANNED')) checkMe(); }, [status, error, checkMe]);
  const leaveBlocked = () => { useCall.getState().reset(); navigate('/home', { replace: true }); };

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
  const [note, setNote] = useState<Key | ''>('');
  useEffect(() => {
    if (prev.current === 'matched' && status === 'queued') setNote(skipped.current ? '' : 'lobby.noteFellThrough');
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
  // the name is already set by the sheet below: the identity screen opens at its next step (gender, 18+)
  const toIdentity = () => (username && !needsUsername ? navigate('/identity?from=community&step=1') : setNameOpen(true));
  // first visit without a public name: Bolo offers one (one tap to keep it). Not for a minor (no public name under 18).
  // With the age check on, only a confirmed 18+ gets a public name (the band may not be known yet on the first paint).
  const nameAllowed = useStore((s) => !s.ageGate || s.ageBand === '18+');
  const [nameOpen, setNameOpen] = useState(() => !username && !minor && nameAllowed);

  const heading = mode === 'challenge'
    ? <Title lead={tm('lobby.challenge.lead')}>{tr('lobby.challenge.title')}</Title>
    : <Title lead={tm('lobby.talk.lead')}>{tr('lobby.title')}</Title>;
  const setMode = (m: FindOptions['mode']) => navigate({ search: m === 'challenge' ? '?mode=challenge' : '' }, { replace: true });

  // ---------- age gate: the age is still needed (the age screen asks it) ----------
  if (ageNeeded) return <Navigate to="/age" replace />;

  // ---------- age gate: 13-17 (safe mode): the Connect tab is a call with the AI tutor, never with strangers ----------
  if (minor) {
    const tutor = companionById(companionId);
    const callTutor = () => { haptic(20); navigate('/live'); };
    return (
      <Screen nav footer={<Button icon={<PhoneCall size={18} aria-hidden />} onClick={callTutor}><span lang={appLang}>{tm('minor.calls.callNow', { name: tutor.name })}</span></Button>}>
        <motion.div variants={stagger} initial="hidden" animate="show" className="pt-4 pb-4" lang={appLang} data-testid="minor-calls">
          <motion.div variants={item}><Title lead={tm('minor.calls.lead')}>{translateRich(appLang, 'minor.calls.title')}</Title></motion.div>
          <motion.div variants={item}>
            <Card className="mt-6 !p-5 flex flex-col items-center text-center gap-3" onClick={callTutor} data-testid="minor-kai-call">
              <span className="w-24 h-24 rounded-full overflow-hidden bg-amber/30 ring-[4px] ring-amber"><Img src={tutor.image} className="w-full h-full object-cover" /></span>
              <div className="font-display font-bold text-[20px] leading-snug">{tm('minor.calls.callNow', { name: tutor.name })}</div>
              <p className="text-[14px] text-muted leading-snug">{tm('minor.calls.callSub')}</p>
              <span className="w-16 h-16 rounded-full grid place-items-center btn-mint text-white" aria-hidden><PhoneCall size={26} /></span>
            </Card>
          </motion.div>
          <motion.div variants={item}>
            <Card className="mt-3 !p-4" role="status">
              <div className="flex items-center gap-3 mb-2"><Tile tone="mint"><ShieldCheck size={20} aria-hidden /></Tile><div className="font-display font-bold text-[16px] leading-snug">{tm('minor.safe.badge')}</div></div>
              <p className="text-[13px] text-muted leading-relaxed">{tm('minor.calls.body')}</p>
              <p className="text-[13px] text-dim leading-snug mt-1.5">{tm('minor.calls.later')}</p>
            </Card>
          </motion.div>
          <motion.div variants={item} className="mt-3 flex justify-center">
            <Chip icon={<MessageCircle size={16} aria-hidden />} onClick={() => navigate('/tutor')}><span lang={appLang}>{tm('minor.calls.kaiCta', { name: tutor.name })}</span></Chip>
          </motion.div>
        </motion.div>
      </Screen>
    );
  }

  // ---------- an older server: no community calls there, so no search is offered ----------
  if (oldServer && !searching && status !== 'joining' && status !== 'live') {
    return (
      <Screen nav footer={<Button icon={<MessageCircle size={18} aria-hidden />} onClick={() => navigate('/tutor')}>{tm('lobby.old.tutorCta')}</Button>}>
        <motion.div {...fadeUp} className="pt-4">
          {heading}
          <Card className="mt-6 !p-5" role="status">
            <div className="flex items-center gap-3 mb-3"><Tile tone="cyan"><CloudOff size={22} aria-hidden /></Tile><div className="font-display font-bold text-[17px]">{tm('lobby.old.title')}</div></div>
            <p className="text-[14px] text-muted leading-relaxed">{tm('lobby.old.body')}</p>
          </Card>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Chip icon={me === 'loading' ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <RotateCcw size={16} aria-hidden />} onClick={() => { if (me !== 'loading') { setRechecked(true); checkMe(); } }}>{tm('lobby.old.checkAgain')}</Chip>
            {rechecked && me === 'fail' && <span className="text-[12px] text-dim" aria-live="polite">{tm('lobby.old.still')}</span>}
          </div>
        </motion.div>
      </Screen>
    );
  }

  // ---------- calls paused or turned off by moderation: nothing to start, nothing to retry ----------
  const refusedAs = status === 'error' ? error : '';
  const blocked: 'banned' | 'paused' | '' = banned || refusedAs === 'BANNED' ? 'banned' : suspended || refusedAs === 'SUSPENDED' ? 'paused' : '';
  if (blocked && !searching && status !== 'joining' && status !== 'live') {
    return (
      <Screen nav>
        <motion.div {...fadeUp} className="min-h-full flex flex-col justify-center pb-6">
          <CallBlocked kind={blocked} until={suspendedUntil} onOk={leaveBlocked} />
        </motion.div>
      </Screen>
    );
  }

  // ---------- locked: profile not ready (the safety intro) ----------
  if (!ready) {
    const needs = [
      { ok: !!username && !needsUsername, t: needsUsername ? tm('lobby.needs.newUsername') : tm('lobby.needs.username'), icon: <AtSign size={22} aria-hidden />, tone: 'cyan' as const },
      { ok: grown, t: tm('lobby.needs.adult'), icon: <ShieldCheck size={22} aria-hidden />, tone: 'violet' as const },
      { ok: !!gender, t: tm('lobby.needs.gender'), icon: <Users size={22} aria-hidden />, tone: 'amber' as const },
    ];
    return (
      <Screen nav footer={<div className="pb-3"><Button icon={<ShieldCheck size={18} aria-hidden />} onClick={toIdentity}>{tm('lobby.setupCta')}</Button></div>}>
        <NameSheet open={nameOpen && nameAllowed && !minor} onClose={() => setNameOpen(false)} grown={grown} tm={tm} />
        <motion.div variants={stagger} initial="hidden" animate="show" className="pt-2 pb-4">
          <motion.div variants={item} className="relative h-[200px] rounded-xl3 overflow-hidden bg-cyan/10">
            <Img src="/img/scenes/cafe.jpg" className="absolute inset-0 w-full h-full object-cover" />
            <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-black/0 via-black/10 to-black/70" />
            {/* you, Kai (only helps you) and your partner */}
            <div aria-hidden className="absolute inset-x-0 bottom-16 flex justify-center items-center -space-x-2">
              <span className="w-[52px] h-[52px] rounded-full grid place-items-center bg-cyan text-white ring-[3px] ring-white"><UserRound size={24} /></span>
              <span className="w-[46px] h-[46px] rounded-full overflow-hidden bg-amber/30 ring-[3px] ring-amber z-10"><Img src={companionById('kai').image} className="w-full h-full object-cover" /></span>
              <span className="w-[52px] h-[52px] rounded-full grid place-items-center bg-violet text-white ring-[3px] ring-white"><Users size={22} /></span>
            </div>
            <div className="absolute left-4 right-4 bottom-4 flex items-center gap-2 text-white">
              <span className="w-10 h-10 rounded-full bg-white/20 backdrop-blur grid place-items-center"><Lock size={18} aria-hidden /></span>
              <span className="text-[14px] font-semibold">{tm('lobby.voiceOnly')}</span>
            </div>
          </motion.div>
          <motion.div variants={item} className="mt-6 text-center">
            <h1 className="font-display font-extrabold text-[28px] leading-tight tracking-tight">{tm('lobby.locked.title')}</h1>
            <p className="text-[15px] text-muted mt-2 leading-relaxed">{tm('lobby.locked.body')}</p>
          </motion.div>
          <motion.ul variants={item} className="mt-6 space-y-4">
            {needs.map((n) => (
              <li key={n.t} className="flex items-center gap-3.5">
                <Tile tone={n.ok ? 'mint' : n.tone}>{n.ok ? <Check size={22} aria-label={tm('lobby.done')} /> : <span aria-label={tm('lobby.missing')} role="img">{n.icon}</span>}</Tile>
                <span className={`flex-1 text-[15px] font-semibold leading-snug ${n.ok ? 'text-muted' : 'text-ink'}`}>{n.t}</span>
                {n.ok && <span className="text-[12px] font-semibold text-mint">{tm('lobby.done')}</span>}
              </li>
            ))}
          </motion.ul>
          <motion.p variants={item} className="text-[13px] text-dim mt-6 text-center">{tm('lobby.locked.noTyping')}</motion.p>
        </motion.div>
      </Screen>
    );
  }

  // ---------- calls switched off in Privacy ----------
  if (!allowCalls && !searching && status !== 'joining' && status !== 'live') {
    return (
      <Screen nav footer={<Button onClick={() => navigate('/privacy')}>{tm('lobby.openPrivacy')}</Button>}>
        <motion.div {...fadeUp} className="pt-4">
          {heading}
          <Card className="mt-6 !p-5">
            <div className="flex items-center gap-3 mb-3"><Tile tone="rose"><ShieldOff size={22} aria-hidden /></Tile><div className="font-display font-bold text-[17px]">{tm('lobby.off.title')}</div></div>
            <p className="text-[14px] text-muted leading-relaxed">{tm('lobby.off.body')}</p>
          </Card>
        </motion.div>
      </Screen>
    );
  }

  // ---------- error ----------
  if (status === 'error') {
    const code = error || 'BAD_STATE';
    const copy = ERROR_COPY[code] ?? ERROR_COPY.BAD_STATE;
    const primary = code === 'PROFILE_INCOMPLETE' ? <Button onClick={toIdentity}>{tm('lobby.err.finish')}</Button>
      : code === 'CALLS_OFF' ? <Button onClick={() => navigate('/privacy')}>{tm('lobby.openPrivacy')}</Button>
      : code === 'PREF_NEEDS_GENDER' ? <Button onClick={() => { setPref('any'); start({ ...(lastFindOptions() ?? options), pref: 'any' }); }}>{tm('lobby.err.tryAnyone')}</Button>
      : <Button onClick={retry}>{tm('lobby.err.tryAgain')}</Button>;
    return (
      <Screen nav footer={<div className="flex gap-3"><Button variant="ghost" onClick={() => useCall.getState().reset()}>{tm('lobby.back')}</Button>{primary}</div>}>
        <motion.div {...fadeUp} className="h-full flex flex-col items-center justify-center text-center gap-4 pb-6" role="alert">
          <div className="w-20 h-20 rounded-[26px] grid place-items-center bg-rose/10 text-rose"><TriangleAlert size={32} aria-hidden /></div>
          <h1 className="font-display font-extrabold text-[26px] leading-tight tracking-tight">{copy.title}</h1>
          <p className="text-[15px] text-muted max-w-[310px] leading-relaxed">{copy.body}</p>
        </motion.div>
      </Screen>
    );
  }

  // ---------- a partner is proposed ----------
  if (status === 'matched' && peer) {
    const peerLang = peer.lang || lang;
    const { topics, native } = startersFor(peerLang);
    return (
      <Screen nav footer={
        <div className="flex gap-3">
          <Button variant="ghost" className="flex-1" icon={<SkipForward size={18} aria-hidden />} onClick={() => { skipped.current = true; useCall.getState().reject(); }}>{tm('lobby.skip')}</Button>
          <motion.button disabled={accepted} onPointerDown={() => haptic()} onClick={() => useCall.getState().accept()}
            className={`flex-[2] min-h-[56px] rounded-full px-6 flex items-center justify-center gap-2 font-display font-bold text-[16px] btn-mint ${accepted ? 'opacity-60 cursor-not-allowed' : ''}`}>
            {accepted ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <PhoneCall size={18} aria-hidden />}{accepted ? tm('lobby.waiting') : tm('lobby.accept')}
          </motion.button>
        </div>}>
        <motion.div {...fadeUp} key={callId} className="min-h-full flex flex-col gap-5 pt-4 pb-4">
          <div className="flex flex-col items-center text-center gap-3">
            <span className="eyebrow">{tm('lobby.found')}</span>
            <CountdownRing left={expires} total={total}><PeerAvatar avatar={peer.avatar} username={peer.username} size={108} /></CountdownRing>
            <h1 className="font-display font-extrabold text-[30px] leading-tight tracking-tight break-all">{peer.username}</h1>
            <div className="flex flex-wrap justify-center gap-2">
              <Pill icon={<Languages size={14} className="text-cyan" aria-hidden />}>{ln(peerLang)}</Pill>
              {peer.level && <Pill>{tm('lobby.level', { level: peer.level })}</Pill>}
              {mode === 'challenge' && <Pill tone="amber" icon={<Swords size={14} aria-hidden />}>{tm('lobby.challengePill')}</Pill>}
            </div>
          </div>

          <Card className="!p-5 flex items-center gap-3">
            <Tile tone={accepted ? 'mint' : expires > 0 && expires <= 5 ? 'amber' : 'cyan'}>{accepted ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <Clock size={22} aria-hidden />}</Tile>
            <p className="flex-1 text-[14px] text-muted leading-snug" aria-live="polite">
              {accepted ? tm('lobby.waitingThem') : expires > 0 ? <>{tr('lobby.answerIn', { time: <span className="text-ink font-semibold tabular-nums">{expires} s</span> })}</> : tm('lobby.timeUp')}
            </p>
          </Card>

          <TipCard label={native ? tm('lobby.tip.sayFirst') : tm('lobby.tip.sayIn', { lang: ln(peerLang) })} line={topics[0].lines[0]} lang={native ? peerLang : 'en'} />
        </motion.div>
      </Screen>
    );
  }

  // ---------- searching (and the short hand-over to the call screen) ----------
  if (searching || status === 'joining' || status === 'live') {
    const starting = status === 'joining' || status === 'live';
    const o = lastFindOptions() ?? options;
    const { topics, native } = startersFor(o.lang);
    return (
      <Screen nav>
        <div className="min-h-full flex flex-col gap-4 pt-2 pb-4">
          <div className="min-h-[44px]">
            {!starting && (
              <motion.button whileTap={{ scale: 0.95 }} onClick={() => { haptic(); useCall.getState().cancel(); }} className="min-h-[44px] px-4 rounded-full glass inline-flex items-center gap-2 font-display font-bold text-[15px] text-ink">
                <PhoneOff size={16} className="text-rose" aria-hidden />{tm('lobby.cancel')}
              </motion.button>
            )}
          </div>
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-4">
            <Radar />
            <h1 className="font-display font-extrabold text-[26px] leading-tight tracking-tight" aria-live="polite">{starting ? tm('lobby.starting') : status === 'connecting' ? tm('lobby.gettingReady') : tm('lobby.looking')}</h1>
            <div className="flex flex-wrap justify-center gap-2">
              <Pill icon={<Languages size={14} className="text-cyan" aria-hidden />}>{ln(o.lang)} · {o.level || tm('lobby.anyLevel')}</Pill>
              {!starting && <Pill icon={<Clock size={14} className="text-cyan" aria-hidden />}><span className="tabular-nums">{mmss(elapsed)}</span></Pill>}
              {!starting && waiting > 0 && <Pill tone="mint" icon={<Users size={14} aria-hidden />}>{tm('lobby.waitingCount', { n: waiting })}</Pill>}
            </div>
            <div className="min-h-[72px] flex flex-col items-center gap-3 max-w-[300px]" aria-live="polite">
              {status === 'connecting' && <p className="text-[14px] text-muted">{tm('lobby.allowMic')}</p>}
              {note && <p className="text-[14px] text-muted">{tm(note)}</p>}
              <AnimatePresence>
                {status === 'queued' && elapsed >= 20 && (
                  <motion.div {...fadeUp} exit={{ opacity: 0 }} className="flex flex-col items-center gap-3">
                    <p className="text-[14px] text-muted">{o.pref !== 'any' ? tm('lobby.fewOnlineAnyone') : tm('lobby.fewOnline')}</p>
                    {o.pref !== 'any' && <Chip icon={<Users size={16} aria-hidden />} onClick={widen}>{tm('lobby.searchAnyone')}</Chip>}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          {!starting && <TipCard label={native ? tm('lobby.tip.startWith') : tm('lobby.tip.sayIn', { lang: ln(o.lang) })} line={topics[0].lines[0]} lang={native ? o.lang : 'en'} />}
        </div>
      </Screen>
    );
  }

  // ---------- setup (idle; also after a finished call) ----------
  const modes = [
    { id: 'talk' as const, title: tm('lobby.mode.talk'), desc: tm('lobby.mode.talkDesc'), icon: <Users size={24} aria-hidden />, tone: 'cyan' as const },
    { id: 'challenge' as const, title: tm('lobby.mode.challenge'), desc: tm('lobby.mode.challengeDesc'), icon: <Swords size={24} aria-hidden />, tone: 'amber' as const },
  ];
  const steps = [
    { n: 1, t: tm('lobby.step.pick'), tone: 'cyan' as const },
    { n: 2, t: tm('lobby.voiceOnly'), tone: 'amber' as const },
    { n: 3, t: tm('lobby.step.report'), tone: 'mint' as const },
  ];
  return (
    <Screen nav footer={<Button disabled={suspended || !online} icon={mode === 'challenge' ? <Swords size={18} aria-hidden /> : <PhoneCall size={18} aria-hidden />} onClick={() => start()}>{tm('lobby.startMatching')}</Button>}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-4">
        <motion.div variants={item} className="pt-4">
          <h1 className="font-display font-extrabold text-[30px] leading-[1.1] tracking-tight">{tm('lobby.setup.title')}</h1>
          <p className="text-[15px] text-muted mt-2 flex items-center gap-2"><ShieldCheck size={16} className="text-mint shrink-0" aria-hidden />{tm('lobby.talk.lead')}</p>
        </motion.div>

        <motion.div variants={item} className="mt-5 flex flex-col gap-3" role="radiogroup" aria-label={tm('lobby.kindAria')}>
          {modes.map((m) => {
            const on = mode === m.id;
            return (
              <motion.button key={m.id} role="radio" aria-checked={on} whileTap={{ scale: 0.98 }} onClick={() => { haptic(); setMode(m.id); }}
                className={`w-full rounded-[24px] p-4 flex items-center gap-4 text-left border-2 transition-colors ${on ? `bg-surface shadow-sm ${m.tone === 'amber' ? 'border-amber' : 'border-cyan'}` : 'bg-ink/[0.03] border-ink/10'}`}>
                <Tile tone={m.tone} size={52}>{m.icon}</Tile>
                <span className="flex-1 min-w-0">
                  <span className="block font-display font-extrabold text-[17px] leading-tight">{m.title}</span>
                  <span className="block text-[13px] text-muted mt-1 leading-snug">{m.desc}</span>
                </span>
                <span aria-hidden className={`w-6 h-6 rounded-full border-[2.5px] grid place-items-center shrink-0 ${on ? (m.tone === 'amber' ? 'border-amber' : 'border-cyan') : 'border-ink/20'}`}>
                  {on && <span className={`w-2.5 h-2.5 rounded-full ${m.tone === 'amber' ? 'bg-amber' : 'bg-cyan'}`} />}
                </span>
              </motion.button>
            );
          })}
        </motion.div>

        {missed && (
          <motion.div variants={item} initial="hidden" animate="show" className="mt-4" role="alert">
            <Notice tone="amber" icon={<Clock size={20} aria-hidden />} title={tm('lobby.missed.title')}>{tm('lobby.missed.body')}</Notice>
          </motion.div>
        )}

        {!online && (
          <motion.div variants={item} initial="hidden" animate="show" className="mt-4" role="alert">
            <Notice tone="amber" icon={<WifiOff size={20} aria-hidden />} title={tm('lobby.offline.title')}>{tm('lobby.offline.body')}</Notice>
          </motion.div>
        )}

        <motion.div variants={item} className="mt-5">
          <Card className="!p-5 space-y-5">
            <section aria-label={tm('lobby.langLabel')}>
              <h2 className="eyebrow mb-2.5">{tm('lobby.langLabel')}</h2>
              <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar">
                {languages.map((l) => <Chip key={l.code} active={l.code === lang} onClick={() => setLang(l.code)} className="shrink-0">{ln(l.code)}</Chip>)}
              </div>
            </section>

            <section aria-label={tm('lobby.levelLabel')}>
              <h2 className="eyebrow mb-2.5">{tm('lobby.levelLabel')}</h2>
              <Segmented<Level | ''> id="call-level" value={level} onChange={setLevel} options={CEFR.map((c) => ({ value: c, label: c }))} />
              <div className="mt-2 flex items-center gap-3">
                <Chip active={level === ''} onClick={() => setLevel('')} className="shrink-0">{tm('lobby.anyLevel')}</Chip>
                {level === '' && <p className="text-[12px] text-muted leading-snug">{dnaLevel ? tm('lobby.anyLevel.measured') : tm('lobby.anyLevel.unmeasured')}</p>}
              </div>
            </section>

            <section aria-label={tm('lobby.matchAria')}>
              <h2 className="eyebrow mb-2.5">{tm('lobby.matchLabel')}</h2>
              <PrefPicker value={pref} onChange={setPref} canOpposite={canOpposite} />
              {!canOpposite && <p className="text-[12px] text-dim mt-2">{tm('lobby.oppositeNeeds')}</p>}
            </section>
          </Card>
        </motion.div>

        <motion.div variants={item} className="mt-5"><ExchangeEntryCard /></motion.div>

        <motion.section variants={item} className="mt-6" aria-label={tm('lobby.howItWorks')}>
          <h2 className="eyebrow mb-2.5">{tm('lobby.howItWorks')}</h2>
          <div className="grid grid-cols-3 gap-2">
            {steps.map((s) => (
              <div key={s.n} className="glass rounded-[20px] px-2 py-4 flex flex-col items-center gap-2 text-center">
                <Tile tone={s.tone} size={36}><span className="font-display font-extrabold text-[15px]">{s.n}</span></Tile>
                <span className="text-[12px] font-bold leading-snug">{s.t}</span>
              </div>
            ))}
          </div>
        </motion.section>

        <motion.div variants={item} className="mt-5 flex items-start gap-3">
          <ShieldCheck size={18} className="text-mint shrink-0 mt-0.5" aria-hidden />
          <p className="text-[13px] text-muted">{tm('lobby.safety')}</p>
        </motion.div>
        <motion.div variants={item} className="mt-3 flex flex-wrap items-center gap-2">
          <Chip icon={<ShieldCheck size={16} aria-hidden />} onClick={() => setRules(true)}>{tm('lobby.rules')}</Chip>
          {me === 'loading' && <span className="inline-flex items-center gap-1.5 text-[12px] text-dim"><Loader2 size={14} className="animate-spin" aria-hidden />{tm('lobby.checkingProfile')}</span>}
          {me === 'fail' && online && <span className="text-[12px] text-dim">{meWhy === 'unreachable' ? tm('lobby.meFail.unreachable') : tm('lobby.meFail.other')}</span>}
        </motion.div>
      </motion.div>
      <RulesSheet open={rules} onClose={() => setRules(false)} />
    </Screen>
  );
}

type Tone = 'cyan' | 'violet' | 'mint' | 'amber' | 'rose';
const TILE: Record<Tone, string> = { cyan: 'bg-cyan/10 text-cyan', violet: 'bg-violet/15 text-cyan', mint: 'bg-mint/15 text-mint', amber: 'bg-amber/15 text-amber', rose: 'bg-rose/10 text-rose' };

/** Soft tinted squircle for an icon or a step number. */
function Tile({ tone, size = 44, children }: { tone: Tone; size?: number; children: ReactNode }) {
  return <span className={`grid place-items-center shrink-0 rounded-[14px] ${TILE[tone]}`} style={{ width: size, height: size }}>{children}</span>;
}

/** A status card (missed, offline, paused) with a tinted icon tile. */
function Notice({ tone, icon, title, children }: { tone: Tone; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card className="flex gap-3 items-start">
      <Tile tone={tone}>{icon}</Tile>
      <div className="min-w-0"><div className="font-display font-bold text-[15px]">{title}</div><p className="text-[13px] text-muted leading-snug mt-0.5">{children}</p></div>
    </Card>
  );
}

/** A fixed conversation starter (no AI on calls), shown while waiting so the first line is ready. */
function TipCard({ label, line, lang }: { label: string; line: string; lang: string }) {
  return (
    <div className="rounded-[24px] p-4 bg-amber/10 border border-amber/30 flex gap-3 items-start">
      <Tile tone="amber" size={40}><Lightbulb size={20} aria-hidden /></Tile>
      <div className="min-w-0">
        <div className="text-[12px] font-extrabold tracking-wide uppercase text-amber">{label}</div>
        <p className="text-[16px] font-bold leading-snug mt-1" lang={lang}>“{line}”</p>
      </div>
    </div>
  );
}
