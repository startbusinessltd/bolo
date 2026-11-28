import { AnimatePresence, motion } from 'framer-motion';
import { BarChart3, ChevronRight, Eye, Loader2, PhoneCall, ShieldCheck, Trophy, UserRoundPen } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Card, EmptyState, IconBadge, Pill, Screen, Skeleton, Title, Toggle, item, stagger } from '@/components/ui';
import { api, type PublicUser } from '@/lib/api';
import { measuredLevel, useStore, type Privacy as PrivacyPrefs } from '@/lib/store';
import { Avatar } from './parts/IdentityParts';

const ROWS: { key: keyof PrivacyPrefs; label: string; on: string; off: string; icon: ReactNode }[] = [
  { key: 'showLevel', label: 'Show my level', on: 'Call partners see your level', off: 'Your level is hidden from others', icon: <BarChart3 size={18} /> },
  { key: 'allowCalls', label: 'Allow community calls', on: 'You can be matched with learners', off: 'Nobody can be matched with you', icon: <PhoneCall size={18} /> },
  { key: 'onLeaderboard', label: 'Appear on the leaderboard', on: 'Your name and XP are listed', off: 'You are not listed', icon: <Trophy size={18} /> },
];

/** The server keeps at most this many blocked learners per account; a block beyond it is refused with BLOCK_LIST_FULL. */
const BLOCK_LIMIT = 500;

export default function Privacy() {
  const navigate = useNavigate();
  const privacy = useStore((s) => s.privacy);
  const username = useStore((s) => s.username);
  const avatar = useStore((s) => s.avatar);
  const level = useStore((s) => measuredLevel(s.dna));   // '' = never measured: nothing is shown as a level then
  const [savingKey, setSavingKey] = useState<keyof PrivacyPrefs | null>(null);
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState<PublicUser[] | null>(null);   // null = loading
  const [busy, setBusy] = useState<string | null>(null);
  const [blockMsg, setBlockMsg] = useState('');
  const alive = useRef(true);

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

  const change = async (key: keyof PrivacyPrefs, value: boolean) => {
    if (savingKey) return;
    const before = useStore.getState().privacy;
    const next = { ...before, [key]: value };
    useStore.getState().set({ privacy: next });   // optimistic
    setSavingKey(key); setMessage('');
    try { await api.saveMe({ privacy: next }); }
    catch { useStore.getState().set({ privacy: before }); if (alive.current) setMessage('Could not save that change, so it was undone. Please try again.'); }
    finally { if (alive.current) setSavingKey(null); }
  };

  const unblock = async (u: PublicUser) => {
    if (busy) return;
    setBusy(u.uid); setBlockMsg('');
    try { await api.unblock(u.uid); if (alive.current) setBlocked((all) => (all ? all.filter((x) => x.uid !== u.uid) : all)); }
    catch { if (alive.current) setBlockMsg(`Could not unblock ${u.username}. Please try again.`); }
    finally { if (alive.current) setBusy(null); }
  };

  return (
    <Screen back>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pb-8">
        <motion.div variants={item} className="mb-2"><Title lead="You decide what is shared">Your <em>privacy</em></Title></motion.div>

        <motion.div variants={item}>
          <Card glow>
            <div className="flex items-center gap-2 text-[13px] font-semibold text-muted"><Eye size={15} aria-hidden />What others can see</div>
            {username ? (
              <div className="flex items-center gap-3 mt-3">
                <Avatar id={avatar} name={username} size={52} />
                <div className="flex-1 min-w-0">
                  <div className="font-display font-extrabold text-[20px] leading-tight truncate">{username}</div>
                  <div className="text-[13px] text-muted mt-0.5">{!privacy.showLevel ? 'Level hidden' : level ? `Level ${level}` : 'Level not measured yet'}</div>
                </div>
              </div>
            ) : (
              <p className="text-[14px] text-ink mt-3">You have no community name yet, so other learners cannot see you at all.</p>
            )}
            <p className="text-[12px] text-muted mt-3 flex items-start gap-1.5"><ShieldCheck size={14} className="shrink-0 mt-px text-mint" aria-hidden /><span>That is all. Your real name and mobile number are never shown to anyone.</span></p>
          </Card>
        </motion.div>

        <motion.div variants={item}>
          <Card className="flex flex-col gap-3">
            <h2 className="font-display font-bold text-[16px]">Sharing</h2>
            {ROWS.map((r) => (
              <div key={r.key} className="flex items-center gap-3 min-h-[48px]">
                <IconBadge tone="soft" size={40}>{r.icon}</IconBadge>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-semibold">{r.label}</div>
                  <div className="text-[12px] text-muted">{savingKey === r.key ? 'Saving' : privacy[r.key] ? r.on : r.off}</div>
                </div>
                <Toggle on={privacy[r.key]} onChange={(v) => void change(r.key, v)} label={r.label} />
              </div>
            ))}
            <AnimatePresence>
              {message && <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-[13px] text-rose">{message}</motion.p>}
            </AnimatePresence>
          </Card>
        </motion.div>

        <motion.div variants={item}>
          <Card>
            <motion.button whileTap={{ scale: 0.98 }} onClick={() => navigate('/identity?from=profile')} className="w-full flex items-center gap-3 min-h-[48px] text-left">
              <IconBadge tone="soft" size={40}><UserRoundPen size={18} /></IconBadge>
              <span className="flex-1 min-w-0"><span className="block text-[15px] font-semibold">{username ? 'Change name or avatar' : 'Choose a name and avatar'}</span><span className="block text-[12px] text-muted">Your community identity</span></span>
              <ChevronRight size={20} className="text-dim shrink-0" />
            </motion.button>
          </Card>
        </motion.div>

        <motion.div variants={item}>
          <Card className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display font-bold text-[16px]">Blocked users</h2>
              {blocked && blocked.length > 0 && <Pill>{blocked.length}</Pill>}
            </div>
            {blocked === null ? (
              <div className="flex flex-col gap-3" role="status" aria-label="Loading blocked users">
                {[0, 1].map((i) => <div key={i} className="flex items-center gap-3"><Skeleton className="w-11 h-11 !rounded-full" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-11 w-24 !rounded-full" /></div>)}
              </div>
            ) : blocked.length === 0 ? (
              <EmptyState icon={<ShieldCheck size={26} />} title="You have not blocked anyone. Blocked learners can never be matched with you." action="Refresh" onAction={() => void loadBlocks()} />
            ) : (
              <ul className="flex flex-col gap-2">
                {blocked.map((u) => (
                  <li key={u.uid} className="flex items-center gap-3 min-h-[52px]">
                    <Avatar id={u.avatar} name={u.username} size={40} />
                    <span className="flex-1 min-w-0 text-[15px] font-semibold truncate">{u.username}</span>
                    <Button variant="ghost" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" disabled={busy !== null} icon={busy === u.uid ? <Loader2 size={15} className="animate-spin" /> : undefined} onClick={() => void unblock(u)} aria-label={`Unblock ${u.username}`}>Unblock</Button>
                  </li>
                ))}
              </ul>
            )}
            {blocked && blocked.length >= BLOCK_LIMIT && <p role="status" className="text-[13px] text-amber leading-snug">Your block list is full ({BLOCK_LIMIT} learners). To block someone new, unblock someone here first.</p>}
            {blockMsg && <p role="alert" className="text-[13px] text-rose">{blockMsg}</p>}
          </Card>
        </motion.div>
      </motion.div>
    </Screen>
  );
}
