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
import { translate, uiLangFor, type Key, type Params } from '@/lib/i18n';
import { Avatar } from './parts/IdentityParts';

const ROWS: { key: keyof PrivacyPrefs; label: string; on: string; off: string; icon: ReactNode; tint: string }[] = [
  { key: 'showLevel', label: 'Show my level', on: 'Call partners see your level', off: 'Your level is hidden from others', icon: <BarChart3 size={19} />, tint: 'bg-cyan/10 text-cyan' },
  { key: 'allowCalls', label: 'Allow community calls', on: 'You can be matched with learners', off: 'Nobody can be matched with you', icon: <PhoneCall size={19} />, tint: 'bg-mint/15 text-mint' },
  { key: 'onLeaderboard', label: 'Appear on the leaderboard', on: 'Your name and XP are listed', off: 'You are not listed', icon: <Trophy size={19} />, tint: 'bg-amber/15 text-amber' },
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
  const appLang = useStore((s) => uiLangFor(s.explainLang));
  const tm = (k: Key, p?: Params) => translate(appLang, k, p);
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
    setImproveMsg(!ok ? 'Saved on this phone. Bolo will tell its server next time you are online.' : v ? 'Thank you. Usage counting is on again.' : 'Turned off. What Bolo had counted about you is deleted.');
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
      if (alive.current) setMemMsg(v ? 'Kai will remember helpful things from your talks again.' : 'Done. Kai forgot everything and will not remember anything new.');
    } catch { if (alive.current) setMemMsg('Could not change this. Please check your internet and try again.'); }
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
      if (alive.current) setDlMsg('Your file bolo-data.json is downloading. The link works once, for 5 minutes.');
    } catch { if (alive.current) setDlMsg('Could not get your file. Please check your internet and try again.'); }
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
        if (alive.current) setMessage('Could not save that change, so it was undone. Please try again.');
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
    catch { if (alive.current) setBlockMsg(`Could not unblock ${u.username}. Please try again.`); }
    finally { if (alive.current) setBusy(null); }
  };

  return (
    <Screen>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-1 pb-8">
        <motion.div variants={item} className="mb-1.5">
          <motion.button whileTap={{ scale: 0.92 }} onClick={() => { haptic(); goBack(navigate); }} aria-label="Back" className="glass w-11 h-11 rounded-[14px] grid place-items-center shrink-0"><ChevronLeft size={22} /></motion.button>
          <p className="eyebrow mt-5">Settings</p>
          <h1 className="font-display font-extrabold text-[30px] leading-[1.1] tracking-tight mt-1">Your privacy</h1>
          <p className="text-[15px] text-muted mt-1.5">You decide what is shared</p>
        </motion.div>

        {/* what others see */}
        <motion.div variants={item}>
          <div className="grad-btn rounded-[26px] p-4">
            <div className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.08em] uppercase text-white/80"><Eye size={15} aria-hidden />What others can see</div>
            {minor ? (
              <p className="text-[15px] font-semibold mt-3" lang={appLang} data-testid="minor-seen">{tm('minor.privacy.seen')}</p>
            ) : username ? (
              <div className="flex items-center gap-3 mt-3">
                <Avatar id={avatar} name={username} size={52} />
                <div className="flex-1 min-w-0">
                  <div className="font-display font-extrabold text-[20px] leading-tight truncate">{username}</div>
                  <div className="text-[13px] text-white/80 mt-0.5">{!privacy.showLevel ? 'Level hidden' : level ? `Level ${level}` : 'Level not measured yet'}</div>
                </div>
              </div>
            ) : (
              <p className="text-[15px] font-semibold mt-3">You have no community name yet, so other learners cannot see you at all.</p>
            )}
            {!minor && <p className="text-[12px] text-white/85 mt-3 rounded-[14px] bg-white/15 px-3 py-2.5 flex items-start gap-2"><ShieldCheck size={15} className="shrink-0 mt-px" aria-hidden /><span>That is all. Your real name and mobile number are never shown to anyone.</span></p>}
          </div>
        </motion.div>

        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-cyan/10 text-cyan"><Mic size={19} aria-hidden /></span>
              <h2 className="flex-1 font-display font-extrabold text-[15px]">How Bolo uses your voice</h2>
            </div>
            <ul className="flex flex-col gap-1.5 text-[14px] leading-snug list-disc pl-5 marker:text-dim">
              <li>Your voice is processed only to understand you and to answer. It is not saved.</li>
              <li>The text of your lessons, your words, memory, level and settings are saved to your account, so they come back on a new phone.</li>
              <li>Calls with other learners are person to person and are never recorded.</li>
              <li>You can delete your account and everything saved, any time.</li>
            </ul>
            <a href={LEGAL.privacy} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start">Privacy policy<ExternalLink size={15} aria-hidden /></a>
          </div>
        </motion.div>

        {/* DPDP: the full in-app notice and the grievance desk */}
        {([['/privacy-notice', <ScrollText size={19} aria-hidden />, 'notice.row', 'notice.rowSub', 'bg-mint/15 text-mint'], ['/grievance', <MessageSquareWarning size={19} aria-hidden />, 'grievance.row', 'grievance.rowSub', 'bg-rose/10 text-rose']] as const).map(([to, icon, title, sub, tint]) => (
          <motion.div key={to} variants={item}>
            <motion.button whileTap={{ scale: 0.98 }} onClick={() => { haptic(); navigate(to); }} data-testid={`privacy-${to.slice(1)}`} className="glass rounded-[22px] w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left" lang={appLang}>
              <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${tint}`}>{icon}</span>
              <span className="flex-1 min-w-0"><span className="block font-display font-extrabold text-[15px] leading-tight">{tm(title)}</span><span className="block text-[13px] text-muted mt-0.5">{tm(sub)}</span></span>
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
                <h2 id="improve-title" className="font-display font-extrabold text-[15px] leading-tight">Help improve Bolo</h2>
                {minor
                  ? <div className="text-[13px] text-muted mt-0.5" lang={appLang} data-testid="minor-improve">{tm('minor.privacy.improveOff')}</div>
                  : <div className="text-[13px] text-muted mt-0.5">{improveBusy ? 'Saving' : eventsBuildOff() ? 'Off in this version of the app' : improve ? 'On: simple usage is counted' : 'Off: nothing is counted'}</div>}
              </div>
              {minor ? <LockedSwitch label="Help improve Bolo" /> : eventsBuildOff() ? null : <Toggle on={improve} onChange={(v) => { if (!improveBusy) void changeImprove(v); }} label="Help improve Bolo" />}
            </div>
            {!minor && <p className="text-[14px] leading-snug">We count which screens you reach, how long your talks and calls last, and the app version. Never your voice, words, name or number.</p>}
            {!minor && <p className="text-[14px] leading-snug text-muted">Kept 90 days. You can turn this off any time, and turning it off also deletes what was already counted about you.</p>}
            {improveMsg && !minor && <p role="status" className="text-[13px] text-muted leading-snug">{improveMsg}</p>}
            {minor && (
              <div className="rounded-[16px] bg-surface2 px-3.5 py-3 flex flex-col gap-1" lang={appLang} data-testid="minor-parent">
                <p className="text-[14px] leading-snug flex items-start gap-2"><ShieldCheck size={16} className="text-mint shrink-0 mt-[2px]" aria-hidden /><span>{tm('minor.privacy.parent')}</span></p>
                <a href={LEGAL.support} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start"><LifeBuoy size={15} aria-hidden />{tm('minor.privacy.support')}<ExternalLink size={15} aria-hidden /></a>
              </div>
            )}
            <a href={LEGAL.privacy} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start">Privacy policy<ExternalLink size={15} aria-hidden /></a>
          </section>
        </motion.div>

        {/* A8: memory consent and a copy of your data */}
        <motion.h2 variants={item} className="eyebrow px-1 mt-3">Your data</motion.h2>
        <motion.div variants={item}>
          <div className="glass rounded-[22px] min-h-[72px] px-4 py-3 flex items-center gap-3.5" data-testid="memory-switch">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><Brain size={19} aria-hidden /></span>
            <div className="flex-1 min-w-0">
              <div className="font-display font-extrabold text-[15px] leading-tight">Kai remembers me</div>
              <div className="text-[13px] text-muted mt-0.5">{minor ? 'Off in safe mode: nothing is remembered' : memBusy ? 'Saving' : remember ? 'Your tutor remembers helpful things you said (never phone numbers or addresses)' : 'Your tutor remembers nothing between talks'}</div>
            </div>
            {minor ? <LockedSwitch label="Kai remembers me" /> : <Toggle on={remember} onChange={(v) => { if (!memBusy) void changeRemember(v); }} label="Kai remembers me" />}
          </div>
          {memMsg && <p role="status" className="text-[13px] text-muted px-1 mt-1.5">{memMsg}</p>}
        </motion.div>
        <motion.div variants={item}>
          <button onClick={() => { if (!dlBusy) void download(); }} data-testid="download-data" className="glass w-full rounded-[22px] min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-cyan/10 text-cyan">{dlBusy ? <Loader2 size={19} className="animate-spin" aria-hidden /> : <Download size={19} aria-hidden />}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[15px] leading-tight">Download my data</span>
              <span className="block text-[13px] text-muted mt-0.5">One file with everything Bolo keeps about you</span>
            </span>
            <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
          </button>
          {dlMsg && <p role="status" className="text-[13px] text-muted px-1 mt-1.5">{dlMsg}</p>}
        </motion.div>

        <motion.h2 variants={item} className="eyebrow px-1 mt-3">Sharing</motion.h2>
        {ROWS.map((r) => { const locked = minor && MINOR_LOCKED.includes(r.key); return (
          <motion.div key={r.key} variants={item}>
            <div className="glass rounded-[22px] min-h-[72px] px-4 py-3 flex items-center gap-3.5">
              <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${r.tint}`}>{r.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[15px] leading-tight">{r.label}</div>
                {locked
                  ? <div className="text-[13px] text-muted mt-0.5" lang={appLang} data-testid={`minor-locked-${r.key}`}>{tm('minor.privacy.locked')}</div>
                  : <div className="text-[13px] text-muted mt-0.5">{saving.includes(r.key) ? 'Saving' : privacy[r.key] ? r.on : r.off}</div>}
              </div>
              {locked ? <LockedSwitch label={r.label} /> : <Toggle on={privacy[r.key]} onChange={(v) => change(r.key, v)} label={r.label} />}
            </div>
          </motion.div>
        ); })}
        <AnimatePresence>
          {message && <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-[13px] text-rose px-1">{message}</motion.p>}
        </AnimatePresence>

        <motion.h2 variants={item} className="eyebrow px-1 mt-3">Identity</motion.h2>
        <motion.div variants={item}>
          <motion.button whileTap={{ scale: 0.98 }} onClick={() => navigate('/identity?from=profile')} className="glass rounded-[22px] w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><UserRoundPen size={19} /></span>
            <span className="flex-1 min-w-0"><span className="block font-display font-extrabold text-[15px] leading-tight">{minor ? <span lang={appLang}>{tm('minor.privacy.identity')}</span> : username ? 'Change name or avatar' : 'Choose a name and avatar'}</span><span className="block text-[13px] text-muted mt-0.5">Your community identity</span></span>
            <ChevronRight size={20} className="text-dim shrink-0" />
          </motion.button>
        </motion.div>

        <motion.div variants={item} className="mt-3">
          <div className="glass rounded-[22px] p-4 flex flex-col gap-3">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-rose/10 text-rose"><Ban size={19} /></span>
              <h2 className="flex-1 font-display font-extrabold text-[15px]">Blocked users</h2>
              {blocked && blocked.length > 0 && <Pill>{blocked.length}</Pill>}
            </div>
            {blocked === null ? (
              <div className="flex flex-col gap-3" role="status" aria-label="Loading blocked users">
                {[0, 1].map((i) => <div key={i} className="flex items-center gap-3"><Skeleton className="w-11 h-11 !rounded-full" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-11 w-24 !rounded-full" /></div>)}
              </div>
            ) : blocked.length === 0 ? (
              <div className="flex items-center gap-3 rounded-[16px] bg-surface2 pl-3.5 pr-1.5 py-1.5 min-h-[56px]">
                <ShieldCheck size={18} className="text-mint shrink-0" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-bold leading-tight">No one blocked</div>
                  <div className="text-[12px] text-muted leading-snug mt-0.5">Blocked learners can never be matched with you.</div>
                </div>
                <button onClick={() => { haptic(); void loadBlocks(); }} className="min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan shrink-0"><RotateCcw size={15} aria-hidden />Refresh</button>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {blocked.map((u) => (
                  <li key={u.uid} className="flex items-center gap-3 min-h-[56px] rounded-[16px] bg-surface2 pl-2.5 pr-1.5 py-1.5">
                    <Avatar id={u.avatar} name={u.username} size={40} />
                    <span className="flex-1 min-w-0 text-[15px] font-bold truncate">{u.username}</span>
                    <Button variant="ghost" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" disabled={busy !== null} icon={busy === u.uid ? <Loader2 size={15} className="animate-spin" /> : undefined} onClick={() => void unblock(u)} aria-label={`Unblock ${u.username}`}>Unblock</Button>
                  </li>
                ))}
              </ul>
            )}
            {blocked && blocked.length >= BLOCK_LIMIT && <p role="status" className="text-[13px] text-amber leading-snug">Your block list is full ({BLOCK_LIMIT} learners). To block someone new, unblock someone here first.</p>}
            {blockMsg && <p role="alert" className="text-[13px] text-rose">{blockMsg}</p>}
          </div>
        </motion.div>
      </motion.div>
    </Screen>
  );
}
