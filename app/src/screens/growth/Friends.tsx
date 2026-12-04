// FEAT-032: friends, shared streaks and the weekly joint quest (/friends). Adding a friend is tap only: share your link
// (share sheet) or show your QR code; the friend opens it and taps Accept (/f/:code).
import { motion } from 'framer-motion';
import { Ban, Flame, QrCode, RotateCcw, Share2, ShieldCheck, Trophy, UserMinus, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, Screen, Sheet, Skeleton, item, stagger } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { applyAgeBlock } from '@/lib/age';
import { avatarById } from '@/lib/data';
import { useStore } from '@/lib/store';
import { growthApi, useGrowth, type Friend } from '@/lib/growth/api';
import { qrPath } from '@/lib/growth/qr';
import { shareText } from '@/lib/growth/share';
import { useGT, type GFn } from '@/lib/growth/text';

export function FriendAvatar({ id, name, size = 48 }: { id: string; name: string; size?: number }) {
  const a = avatarById(id);
  return <span aria-hidden className="shrink-0 rounded-full grid place-items-center font-display font-extrabold text-white" style={{ width: size, height: size, background: `linear-gradient(135deg, ${a.from}, ${a.to})`, fontSize: size * 0.4 }}>{(name || 'B').slice(0, 1).toUpperCase()}</span>;
}
export const friendName = (f: { name: string }, g: GFn) => f.name || g('friends.friend');
const days = (n: number, g: GFn) => g(n === 1 ? 'friends.day' : 'friends.days', { n });

function FriendCard({ f, g, onRemove, onBlock }: { f: Friend; g: GFn; onRemove: () => void; onBlock: () => void }) {
  const name = friendName(f, g);
  const today = f.shared.todayMe && f.shared.todayThem ? g('friends.todayBoth') : f.shared.todayMe ? g('friends.todayYou', { name }) : f.shared.todayThem ? g('friends.todayThem', { name }) : g('friends.todayNone');
  return (
    <motion.li variants={item} className="glass rounded-[24px] p-4 flex flex-col gap-3" data-friend={f.id}>
      <div className="flex items-center gap-3">
        <FriendAvatar id={f.avatar} name={name} />
        <div className="flex-1 min-w-0">
          <div className="font-display font-extrabold text-[16px] text-ink truncate">{name}</div>
          <div className="text-[12px] text-muted">{g('friends.streak', { n: f.streak })} · {g('friends.weekXp', { n: f.weekXp })}</div>
        </div>
        <div className="flex flex-col items-center" aria-label={`${g('friends.shared')}: ${days(f.shared.streak, g)}`}>
          <span className={`flex items-center gap-1 font-display font-extrabold text-[20px] ${f.shared.streak > 0 ? 'text-amber' : 'text-muted'}`} data-shared={f.shared.streak}><Flame size={20} aria-hidden />{f.shared.streak}</span>
          <span className="text-[11px] text-muted font-bold">{g('friends.shared')}</span>
        </div>
      </div>
      <p className={`text-[13px] font-semibold ${f.shared.todayMe && f.shared.todayThem ? 'text-mint' : 'text-cyan'}`}>{today}</p>
      <div className="rounded-[18px] bg-surface2 hairline p-3 flex flex-col gap-2" data-quest={f.quest.done ? 'done' : 'open'}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-display font-extrabold text-[14px] text-ink"><Trophy size={16} className="text-amber" aria-hidden />{f.quest.done ? g('friends.questDone') : g('friends.quest')}</span>
          {!f.quest.done && <span className="text-[11px] text-muted font-bold">{g('friends.questEnds', { n: f.quest.endsIn })}</span>}
        </div>
        <span className="text-[12px] text-ink">{g('friends.questDays', { n: f.quest.days, g: f.quest.daysGoal })}</span>
        <Bar value={(f.quest.days / f.quest.daysGoal) * 100} color="rgb(var(--mint))" />
        <span className="text-[12px] text-ink">{g('friends.questXp', { n: f.quest.xp, g: f.quest.xpGoal })}</span>
        <Bar value={(f.quest.xp / f.quest.xpGoal) * 100} color="rgb(var(--amber))" />
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-muted">{g('friends.best', { n: f.shared.best })}</span>
        <span className="flex items-center gap-1 -mr-2">
          <button onClick={onRemove} className="min-h-[44px] px-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-muted" data-act="remove"><UserMinus size={16} aria-hidden />{g('friends.remove')}</button>
          <button onClick={onBlock} className="min-h-[44px] px-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-muted" data-act="block"><Ban size={16} aria-hidden />{g('friends.block')}</button>
        </span>
      </div>
    </motion.li>
  );
}

export default function Friends() {
  const g = useGT();
  const flags = useGrowth();
  const minor = useStore((s) => s.ageGate && s.ageBand === '13-17');
  const [list, setList] = useState<Friend[] | null>(null);
  const [fail, setFail] = useState(false);
  const [ageFirst, setAgeFirst] = useState(false);
  const [blocking, setBlocking] = useState<Friend | null>(null);
  const navigate = useNavigate();
  const [link, setLink] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [removing, setRemoving] = useState<Friend | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    setFail(false);
    try { const r = await growthApi.friends(); if (alive.current) { setAgeFirst(false); setList(r.friends); } }
    catch (e) { if (alive.current) { if (e instanceof ApiError && e.code === 'FRIENDS_AGE') setAgeFirst(true); else setFail(true); } }
  }, []);
  useEffect(() => { void flags.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (flags.friends) void load(); }, [flags.friends, load]);

  const getLink = async () => {
    if (link) return link;
    const r = await growthApi.invite();
    if (alive.current) setLink(r.url);
    return r.url;
  };
  const invite = async () => {
    setBusy(true); setNote('');
    try { const url = await getLink(); const r = await shareText(g('friends.inviteText', { url })); if (r === 'copied') setNote(g('friends.linkCopied')); else if (r === 'failed') setNote(g('cert.shareFail')); }
    catch { setNote(g('friends.fail')); }
    finally { if (alive.current) setBusy(false); }
  };
  const showQr = async () => { setNote(''); try { await getLink(); setQrOpen(true); } catch { setNote(g('friends.fail')); } };
  const qr = useMemo(() => (link ? qrPath(link) : null), [link]);
  const remove = async () => {
    if (!removing) return;
    const f = removing; setRemoving(null);
    try { const r = await growthApi.remove(f.id); if (alive.current) setList(r.friends); } catch { setNote(g('friends.fail')); }
  };
  // block = remove (they cannot come back) + the community block list (no invites, no calls)
  const block = async () => {
    if (!blocking) return;
    const f = blocking; setBlocking(null);
    try { const r = await growthApi.remove(f.id); await api.block(f.id); if (alive.current) setList(r.friends.filter((x) => x.id !== f.id)); } catch { setNote(g('friends.fail')); }
  };
  const askAge = () => { applyAgeBlock('AGE_REQUIRED'); navigate('/age'); };

  if (flags.known && !flags.friends) return <Navigate to="/home" replace />;

  return (
    <Screen back title={g('friends.title')}
      footer={<div className="flex gap-2.5">
        <Button variant="ghost" className="!w-auto shrink-0 !px-4" icon={<QrCode size={20} />} onClick={() => void showQr()} aria-label={g('friends.qr')} data-act="qr"><span className="sr-only">{g('friends.qr')}</span></Button>
        <Button className="flex-1" icon={<Share2 size={20} />} onClick={() => void invite()} disabled={busy} data-act="invite">{g('friends.invite')}</Button>
      </div>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        <motion.p variants={item} className="text-[15px] text-muted">{g('friends.sub')}</motion.p>
        {minor && <motion.p variants={item} className="text-[13px] text-cyan font-semibold" data-minor>{g('friends.minor')}</motion.p>}
        {ageFirst ? (
          <div role="alert" className="glass rounded-[24px] p-5 flex flex-col gap-3 items-center text-center" data-age-first>
            <p className="text-[15px] text-ink">{g('friends.ageFirst')}</p>
            <Button variant="soft" onClick={askAge} data-act="age">{g('friends.ageBtn')}</Button>
          </div>
        ) : fail ? (
          <div role="alert" className="glass rounded-[24px] p-5 flex flex-col gap-3 items-center text-center">
            <p className="text-[15px] text-ink">{g('friends.fail')}</p>
            <Button variant="soft" icon={<RotateCcw size={18} />} onClick={() => void load()}>{g('friends.retry')}</Button>
          </div>
        ) : !list ? (
          <div role="status" className="flex flex-col gap-3"><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>
        ) : list.length === 0 ? (
          <motion.div variants={item} className="glass rounded-[24px] p-6 flex flex-col items-center text-center gap-3" data-empty>
            <span className="w-16 h-16 rounded-full grid place-items-center bg-mint/15 text-mint"><Users size={28} /></span>
            <p className="text-[15px] text-ink">{g('friends.empty')}</p>
          </motion.div>
        ) : (
          <ul className="flex flex-col gap-3">{list.map((f) => <FriendCard key={f.id} f={f} g={g} onRemove={() => setRemoving(f)} onBlock={() => setBlocking(f)} />)}</ul>
        )}
        <motion.div variants={item} className="flex gap-2.5 items-start"><ShieldCheck size={18} className="text-mint shrink-0 mt-0.5" aria-hidden /><p className="text-[13px] text-muted">{g('friends.private')}</p></motion.div>
        {note && <p role="status" className="text-[14px] text-amber font-semibold">{note}</p>}
      </motion.div>

      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title={g('friends.qrTitle')}>
        <div className="flex flex-col items-center gap-3 pb-2">
          {qr && <svg viewBox={`0 0 ${qr.n} ${qr.n}`} width={240} height={240} role="img" aria-label={g('friends.qrTitle')} className="rounded-2xl bg-white" shapeRendering="crispEdges" data-qr={link}>
            <rect width={qr.n} height={qr.n} fill="#fff" /><path d={qr.path} fill="#000" />
          </svg>}
          <p className="text-[14px] text-muted text-center max-w-[300px]">{g('friends.qrHelp')}</p>
          <Button variant="ghost" onClick={() => setQrOpen(false)}>{g('friends.cancel')}</Button>
        </div>
      </Sheet>
      <Sheet open={!!removing} onClose={() => setRemoving(null)} title={g('friends.remove')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[15px] text-ink">{removing ? g('friends.removeQ', { name: friendName(removing, g) }) : ''}</p>
          <div className="flex gap-2.5">
            <Button variant="ghost" className="flex-1" onClick={() => setRemoving(null)}>{g('friends.cancel')}</Button>
            <Button variant="danger" className="flex-1" onClick={() => void remove()} data-act="remove-yes">{g('friends.removeYes')}</Button>
          </div>
        </div>
      </Sheet>
      <Sheet open={!!blocking} onClose={() => setBlocking(null)} title={g('friends.block')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[15px] text-ink">{blocking ? g('friends.blockQ', { name: friendName(blocking, g) }) : ''}</p>
          <div className="flex gap-2.5">
            <Button variant="ghost" className="flex-1" onClick={() => setBlocking(null)}>{g('friends.cancel')}</Button>
            <Button variant="danger" className="flex-1" onClick={() => void block()} data-act="block-yes">{g('friends.blockYes')}</Button>
          </div>
        </div>
      </Sheet>
    </Screen>
  );
}
