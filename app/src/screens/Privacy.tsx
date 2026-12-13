import { AnimatePresence, motion } from 'framer-motion';
import { Ban, BarChart3, Brain, ChevronLeft, Download, ChevronRight, ExternalLink, Eye, HeartHandshake, LifeBuoy, Loader2, Lock, MessageSquareWarning, Mic, PhoneCall, RotateCcw, ScrollText, ShieldCheck, Trophy, UserRoundPen } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Pill, Screen, Skeleton, Toggle, goBack, item, stagger } from '@/components/ui';
import { api, type PublicUser } from '@/lib/api';
import { Capacitor } from '@capacitor/core';
import { LEGAL, apiUrl } from '@/lib/config';
import { eventsBuildOff, eventsEnabled, setEventsConsent, syncEventsConsent } from '@/lib/events';
import { haptic, measuredLevel, useStore, type Privacy as PrivacyPrefs } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';
import { Avatar } from './parts/IdentityParts';

const ROWS: { key: keyof PrivacyPrefs; label: Key; on: Key; off: Key; icon: ReactNode; tint: string }[] = [
  { key: 'showLevel', label: 'priv.row.level', on: 'priv.row.levelOn', off: 'priv.row.levelOff', icon: <BarChart3 size={19} />, tint: 'bg-cyan/10 text-cyan' },
  { key: 'allowCalls', label: 'priv.row.calls', on: 'priv.row.callsOn', off: 'priv.row.callsOff', icon: <PhoneCall size={19} />, tint: 'bg-mint/15 text-mint' },
  { key: 'onLeaderboard', label: 'priv.row.board', on: 'priv.row.boardOn', off: 'priv.row.boardOff', icon: <Trophy size={19} />, tint: 'bg-amber/15 text-amber' },
];

/** Age gate (FEAT-007) safe mode: these switches are fixed off for a 13-17 account (the server enforces it). */
const MINOR_LOCKED: (keyof PrivacyPrefs)[] = ['allowCalls', 'onLeaderboard'];

/** A switch drawn off and greyed out: it cannot be changed, and the line next to it says why. */
function LockedSwitch({ label }: { label: string }) {
  return (
    <button role="switch" aria-checked={false} aria-disabled="true" disabled aria-label={label} className="w-[52px] h-[44px] shrink-0 grid place-items-center opacity-50 cursor-not-allowed">
      <span className="relative block w-[52px] h-[32px] rounded-full bg-ink/15">
        <span className="absolute top-[3px] left-[3px] w-[26px] h-[26px] rounded-full bg-white shadow grid place-items-center text-dim"><Lock size={13} aria-hidden /></span>
      </span>
    </button>
  );
}

/** The server keeps at most this many blocked learners per account; a block beyond it is refused with BLOCK_LIST_FULL. */
const BLOCK_LIMIT = 500;

export default function Privacy() {
  const navigate = useNavigate();
  const privacy = useStore((s) => s.privacy);
  const username = useStore((s) => s.username);
  const avatar = useStore((s) => s.avatar);
  const level = useStore((s) => measuredLevel(s.dna));   // '' = never measured: nothing is shown as a level then
  // Age gate (FEAT-007): a 13-17 account is in safe mode. Gate off (or 18+) = exactly as before.
  const minor = useStore((s) => s.ageGate && s.ageBand === '13-17');
  const t = useT();
  const appLang = t.lang;
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState<PublicUser[] | null>(null);   // null = loading
  const [busy, setBusy] = useState<string | null>(null);
  const [blockMsg, setBlockMsg] = useState('');
  const alive = useRef(true);
  // "Help improve Bolo" (product events, N3): DPDP opt-in, off until the learner says yes (the switch also writes the consent); off stops them on this phone and on the account, and deletes what was counted
  const [improve, setImprove] = useState(eventsEnabled);
  const [improveBusy, setImproveBusy] = useState(false);
  const [improveMsg, setImproveMsg] = useState('');
  useEffect(() => { void syncEventsConsent().then((v) => { if (alive.current) setImprove(v); }); }, []);
  const changeImprove = async (v: boolean) => {
    setImprove(v); setImproveMsg(''); setImproveBusy(true);
    const ok = await setEventsConsent(v);
    if (!alive.current) return;
    setImproveBusy(false);
    setImprove(eventsEnabled());
    setImproveMsg(!ok ? t('priv.savedPhone') : v ? t('priv.countOn') : t('priv.countOff'));
  };

  // A8 "Kai remembers me": the server's switch is the truth (read on open); off also clears this phone's list
  const remember = useStore((s) => s.settings.remember === true);   // DPDP opt-in: off until the learner says yes
  const [memBusy, setMemBusy] = useState(false);
  const [memMsg, setMemMsg] = useState('');
  useEffect(() => { if (!minor) api.memory().then((r) => { if (alive.current && typeof r.off === 'boolean') useStore.getState().setSettings({ remember: !r.off }); }).catch(() => {}); }, [minor]);
  const changeRemember = async (v: boolean) => {
    setMemBusy(true); setMemMsg('');
    try {
      await api.memorySwitch(v);
      const st = useStore.getState();
      st.setSettings({ remember: v });
      if (!v) st.set({ memory: [], forgotten: [...st.forgotten, ...st.memory].slice(-50) });
      if (alive.current) setMemMsg(v ? t('priv.memOn') : t('priv.memOff'));
    } catch { if (alive.current) setMemMsg(t('priv.memFail')); }
    if (alive.current) setMemBusy(false);
  };
  // A8 "Download my data": the server's file. In the phone app it opens in the phone's browser through a one-time link.
  const [dlBusy, setDlBusy] = useState(false);
  const [dlMsg, setDlMsg] = useState('');
  const download = async () => {
    haptic(); setDlBusy(true); setDlMsg('');
    try {
      const { path } = await api.exportLink();
      const url = apiUrl(path);
      if (Capacitor.isNativePlatform()) window.open(url, '_blank');
      else { const a = document.createElement('a'); a.href = url; a.download = 'bolo-data.json'; document.body.appendChild(a); a.click(); a.remove(); }
      if (alive.current) setDlMsg(t('priv.dlOk'));
    } catch { if (alive.current) setDlMsg(t('priv.dlFail')); }
    if (alive.current) setDlBusy(false);
  };

  const loadBlocks = useCallback(async () => {
    setBlocked(null);
    const list = await api.blocks();   // resolves to [] when the call fails
    if (alive.current) setBlocked(list);
  }, []);
  useEffect(() => {
    alive.current = true;
    void api.me().catch(() => null);   // refresh from the server; the saved local values stay if it fails
    void loadBlocks();
    return () => { alive.current = false; };
  }, [loadBlocks]);

  // Quick taps are saved one after the other (a queue): every tap shows at once, each is sent in order with the
  // newest values, and a save that fails undoes only its own switch.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef<Record<string, number>>({});
  const [saving, setSaving] = useState<string[]>([]);
  const change = (key: keyof PrivacyPrefs, value: boolean) => {
    const was = useStore.getState().privacy[key];
    if (was === value) return;
    useStore.getState().set({ privacy: { ...useStore.getState().privacy, [key]: value } });   // optimistic
    setMessage('');
    pending.current[key] = (pending.current[key] || 0) + 1;
    setSaving(Object.keys(pending.current).filter((k) => pending.current[k] > 0));
    queue.current = queue.current.then(async () => {
      try { await api.saveMe({ privacy: useStore.getState().privacy }); }
      catch {
        const now = useStore.getState().privacy;
        useStore.getState().set({ privacy: { ...now, [key]: was } });
        if (alive.current) setMessage(t('priv.saveFail'));
      } finally {
        pending.current[key] -= 1;
        if (alive.current) setSaving(Object.keys(pending.current).filter((k) => pending.current[k] > 0));
      }
    });
  };

  const unblock = async (u: PublicUser) => {
    if (busy) return;
    setBusy(u.uid); setBlockMsg('');
    try { await api.unblock(u.uid); if (alive.current) setBlocked((all) => (all ? all.filter((x) => x.uid !== u.uid) : all)); }
    catch { if (alive.current) setBlockMsg(t('priv.unblockFail', { name: u.username })); }
    finally { if (alive.current) setBusy(null); }
  };

  return (
    <Screen>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-1 pb-8">
        <motion.div variants={item} className="mb-1.5">
          <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label={t('priv.back')} className="glass w-11 h-11 rounded-[14px] grid place-items-center shrink-0"><ChevronLeft size={22} /></motion.button>
          <p className="eyebrow mt-5">{t('priv.settings')}</p>
          <h1 className="font-display font-extrabold text-[30px] leading-[1.1] tracking-tight mt-1">{t('priv.title')}</h1>
          <p className="text-[15px] text-muted mt-1.5">{t('priv.lead')}</p>
        </motion.div>

        {/* what others see */}
        <motion.div variants={item}>
          <div className="grad-btn rounded-[26px] p-4">
            <div className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.08em] uppercase text-white/80"><Eye size={15} aria-hidden />{t('priv.seen')}</div>
            {minor ? (
              <p className="text-[15px] font-semibold mt-3" lang={appLang} data-testid="minor-seen">{t('minor.privacy.seen')}</p>
            ) : username ? (
              <div className="flex items-center gap-3 mt-3">
                <Avatar id={avatar} name={username} size={52} />
                <div className="flex-1 min-w-0">
                  <div className="font-display font-extrabold text-[20px] leading-tight truncate">{username}</div>
                  <div className="text-[13px] text-white/80 mt-0.5">{!privacy.showLevel ? t('priv.levelHidden') : level ? t('priv.level', { level }) : t('priv.levelNone')}</div>
                </div>
              </div>
            ) : (
              <p className="text-[15px] font-semibold mt-3">{t('priv.noName')}</p>
            )}
            {!minor && <p className="text-[12px] text-white/85 mt-3 rounded-[14px] bg-white/15 px-3 py-2.5 flex items-start gap-2"><ShieldCheck size={15} className="shrink-0 mt-px" aria-hidden /><span>{t('priv.thatsAll')}</span></p>}
          </div>
        </motion.div>

        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-cyan/10 text-cyan"><Mic size={19} aria-hidden /></span>
              <h2 className="flex-1 font-display font-extrabold text-[15px]">{t('priv.voice')}</h2>
            </div>
            <ul className="flex flex-col gap-1.5 text-[14px] leading-snug list-disc pl-5 marker:text-dim">
              <li>{t('priv.voice1')}</li>
              <li>{t('priv.voice2')}</li>
              <li>{t('priv.voice3')}</li>
              <li>{t('priv.voice4')}</li>
            </ul>
            <a href={LEGAL.privacy} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start">{t('priv.policy')}<ExternalLink size={15} aria-hidden /></a>
          </div>
        </motion.div>

        {/* DPDP: the full in-app notice and the grievance desk */}
        {([['/privacy-notice', <ScrollText size={19} aria-hidden />, 'notice.row', 'notice.rowSub', 'bg-mint/15 text-mint'], ['/grievance', <MessageSquareWarning size={19} aria-hidden />, 'grievance.row', 'grievance.rowSub', 'bg-rose/10 text-rose']] as const).map(([to, icon, title, sub, tint]) => (
          <motion.div key={to} variants={item}>
            <motion.button whileTap={{ scale: 0.98 }} onClick={() => { haptic(); navigate(to); }} data-testid={`privacy-${to.slice(1)}`} className="glass rounded-[22px] w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left" lang={appLang}>
              <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${tint}`}>{icon}</span>
              <span className="flex-1 min-w-0"><span className="block font-display font-extrabold text-[15px] leading-tight">{t(title)}</span><span className="block text-[13px] text-muted mt-0.5">{t(sub)}</span></span>
              <ChevronRight size={20} className="text-dim shrink-0" aria-hidden />
            </motion.button>
          </motion.div>
        ))}

        {/* consent for product usage counting (FEAT-003, N3) */}
        <motion.div variants={item}>
          <section aria-labelledby="improve-title" className="glass rounded-[22px] p-4 flex flex-col gap-2.5" data-testid="improve-card">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><HeartHandshake size={19} aria-hidden /></span>
              <div className="flex-1 min-w-0">
                <h2 id="improve-title" className="font-display font-extrabold text-[15px] leading-tight">{t('priv.improve')}</h2>
                {minor
                  ? <div className="text-[13px] text-muted mt-0.5" lang={appLang} data-testid="minor-improve">{t('minor.privacy.improveOff')}</div>
                  : <div className="text-[13px] text-muted mt-0.5">{improveBusy ? t('priv.saving') : eventsBuildOff() ? t('priv.improveBuildOff') : improve ? t('priv.improveOn') : t('priv.improveOff')}</div>}
              </div>
              {minor ? <LockedSwitch label={t('priv.improve')} /> : eventsBuildOff() ? null : <Toggle on={improve} onChange={(v) => { if (!improveBusy) void changeImprove(v); }} label={t('priv.improve')} />}
            </div>
            {!minor && <p className="text-[14px] leading-snug">{t('priv.count1')}</p>}
            {!minor && <p className="text-[14px] leading-snug text-muted">{t('priv.count2')}</p>}
            {improveMsg && !minor && <p role="status" className="text-[13px] text-muted leading-snug">{improveMsg}</p>}
            {minor && (
              <div className="rounded-[16px] bg-surface2 px-3.5 py-3 flex flex-col gap-1" lang={appLang} data-testid="minor-parent">
                <p className="text-[14px] leading-snug flex items-start gap-2"><ShieldCheck size={16} className="text-mint shrink-0 mt-[2px]" aria-hidden /><span>{t('minor.privacy.parent')}</span></p>
                <a href={LEGAL.support} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start"><LifeBuoy size={15} aria-hidden />{t('minor.privacy.support')}<ExternalLink size={15} aria-hidden /></a>
              </div>
            )}
            <a href={LEGAL.privacy} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start">{t('priv.policy')}<ExternalLink size={15} aria-hidden /></a>
          </section>
        </motion.div>

        {/* A8: memory consent and a copy of your data */}
        <motion.h2 variants={item} className="eyebrow px-1 mt-3">{t('priv.data')}</motion.h2>
        <motion.div variants={item}>
          <div className="glass rounded-[22px] min-h-[72px] px-4 py-3 flex items-center gap-3.5" data-testid="memory-switch">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><Brain size={19} aria-hidden /></span>
            <div className="flex-1 min-w-0">
              <div className="font-display font-extrabold text-[15px] leading-tight">{t('priv.kai')}</div>
              <div className="text-[13px] text-muted mt-0.5">{minor ? t('priv.kaiMinor') : memBusy ? t('priv.saving') : remember ? t('priv.kaiOn') : t('priv.kaiOff')}</div>
            </div>
            {minor ? <LockedSwitch label={t('priv.kai')} /> : <Toggle on={remember} onChange={(v) => { if (!memBusy) void changeRemember(v); }} label={t('priv.kai')} />}
          </div>
          {memMsg && <p role="status" className="text-[13px] text-muted px-1 mt-1.5">{memMsg}</p>}
        </motion.div>
        <motion.div variants={item}>
          <button onClick={() => { if (!dlBusy) void download(); }} data-testid="download-data" className="glass w-full rounded-[22px] min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-cyan/10 text-cyan">{dlBusy ? <Loader2 size={19} className="animate-spin" aria-hidden /> : <Download size={19} aria-hidden />}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[15px] leading-tight">{t('priv.download')}</span>
              <span className="block text-[13px] text-muted mt-0.5">{t('priv.downloadSub')}</span>
            </span>
            <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
          </button>
          {dlMsg && <p role="status" className="text-[13px] text-muted px-1 mt-1.5">{dlMsg}</p>}
        </motion.div>

        <motion.h2 variants={item} className="eyebrow px-1 mt-3">{t('priv.sharing')}</motion.h2>
        {ROWS.map((r) => { const locked = minor && MINOR_LOCKED.includes(r.key); return (
          <motion.div key={r.key} variants={item}>
            <div className="glass rounded-[22px] min-h-[72px] px-4 py-3 flex items-center gap-3.5">
              <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${r.tint}`}>{r.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[15px] leading-tight">{t(r.label)}</div>
                {locked
                  ? <div className="text-[13px] text-muted mt-0.5" lang={appLang} data-testid={`minor-locked-${r.key}`}>{t('minor.privacy.locked')}</div>
                  : <div className="text-[13px] text-muted mt-0.5">{saving.includes(r.key) ? t('priv.saving') : t(privacy[r.key] ? r.on : r.off)}</div>}
              </div>
              {locked ? <LockedSwitch label={t(r.label)} /> : <Toggle on={privacy[r.key]} onChange={(v) => change(r.key, v)} label={t(r.label)} />}
            </div>
          </motion.div>
        ); })}
        <AnimatePresence>
          {message && <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-[13px] text-rose px-1">{message}</motion.p>}
        </AnimatePresence>

        <motion.h2 variants={item} className="eyebrow px-1 mt-3">{t('priv.identity')}</motion.h2>
        <motion.div variants={item}>
          <motion.button whileTap={{ scale: 0.98 }} onClick={() => navigate('/identity?from=profile')} className="glass rounded-[22px] w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><UserRoundPen size={19} /></span>
            <span className="flex-1 min-w-0"><span className="block font-display font-extrabold text-[15px] leading-tight">{minor ? <span lang={appLang}>{t('minor.privacy.identity')}</span> : username ? t('priv.changeName') : t('priv.chooseName')}</span><span className="block text-[13px] text-muted mt-0.5">{t('priv.identitySub')}</span></span>
            <ChevronRight size={20} className="text-dim shrink-0" />
          </motion.button>
        </motion.div>

        <motion.div variants={item} className="mt-3">
          <div className="glass rounded-[22px] p-4 flex flex-col gap-3">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-rose/10 text-rose"><Ban size={19} /></span>
              <h2 className="flex-1 font-display font-extrabold text-[15px]">{t('priv.blocked')}</h2>
              {blocked && blocked.length > 0 && <Pill>{blocked.length}</Pill>}
            </div>
            {blocked === null ? (
              <div className="flex flex-col gap-3" role="status" aria-label={t('priv.blockedLoading')}>
                {[0, 1].map((i) => <div key={i} className="flex items-center gap-3"><Skeleton className="w-11 h-11 !rounded-full" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-11 w-24 !rounded-full" /></div>)}
              </div>
            ) : blocked.length === 0 ? (
              <div className="flex items-center gap-3 rounded-[16px] bg-surface2 pl-3.5 pr-1.5 py-1.5 min-h-[56px]">
                <ShieldCheck size={18} className="text-mint shrink-0" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-bold leading-tight">{t('priv.noBlocked')}</div>
                  <div className="text-[12px] text-muted leading-snug mt-0.5">{t('priv.noBlockedSub')}</div>
                </div>
                <button onClick={() => { haptic(); void loadBlocks(); }} className="min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan shrink-0"><RotateCcw size={15} aria-hidden />{t('priv.refresh')}</button>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {blocked.map((u) => (
                  <li key={u.uid} className="flex items-center gap-3 min-h-[56px] rounded-[16px] bg-surface2 pl-2.5 pr-1.5 py-1.5">
                    <Avatar id={u.avatar} name={u.username} size={40} />
                    <span className="flex-1 min-w-0 text-[15px] font-bold truncate">{u.username}</span>
                    <Button variant="ghost" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" disabled={busy !== null} icon={busy === u.uid ? <Loader2 size={15} className="animate-spin" /> : undefined} onClick={() => void unblock(u)} aria-label={t('priv.unblockName', { name: u.username })}>{t('priv.unblock')}</Button>
                  </li>
                ))}
              </ul>
            )}
            {blocked && blocked.length >= BLOCK_LIMIT && <p role="status" className="text-[13px] text-amber leading-snug">{t('priv.full', { n: BLOCK_LIMIT })}</p>}
            {blockMsg && <p role="alert" className="text-[13px] text-rose">{blockMsg}</p>}
          </div>
        </motion.div>
      </motion.div>
    </Screen>
  );
}
