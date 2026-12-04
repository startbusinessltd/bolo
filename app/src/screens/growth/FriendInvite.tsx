// FEAT-032: an opened friend invite (/f/:code, from a shared link or a scanned QR). Signed out or not set up yet: the
// code is kept and opened from Home later. Tap Accept; nothing to type.
import { motion } from 'framer-motion';
import { Check, UserPlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Aurora, Button, Screen, Skeleton, item, stagger } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useStore } from '@/lib/store';
import { ageRoute } from '@/lib/age';
import { growthApi, pendingInvite, useGrowth, type InvitePreview } from '@/lib/growth/api';
import { useGT, type GrowthKey } from '@/lib/growth/text';
import { FriendAvatar } from './Friends';

const PROBLEM: Record<string, GrowthKey> = { SELF: 'invite.self', BLOCKED: 'invite.blocked', FRIENDS_AGE: 'invite.age', EXPIRED: 'invite.expired', NOT_FOUND: 'invite.notFound', FRIENDS_FULL: 'invite.full', REMOVED: 'invite.removed', UNAVAILABLE: 'invite.unavailable' };
const CODE_RE = /^[A-Za-z0-9-]{6,24}$/;

export default function FriendInvite() {
  const { code = '' } = useParams();
  const token = useStore((s) => s.token);
  const onboarded = useStore((s) => s.onboarded);
  const age = useStore(ageRoute);
  const ok = CODE_RE.test(code);
  // not ready to accept yet: keep the code (Home opens it later) and go where the app would go
  if (!ok) return <Navigate to="/" replace />;
  if (!token || !onboarded || age) { pendingInvite.set(code); return <Navigate to={!token ? '/welcome' : age || '/home'} replace />; }
  return <InviteCard code={code} />;
}

function InviteCard({ code }: { code: string }) {
  const g = useGT();
  const navigate = useNavigate();
  const flags = useGrowth();
  const [pv, setPv] = useState<InvitePreview | null>(null);
  const [problem, setProblem] = useState<GrowthKey | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; pendingInvite.clear(); return () => { alive.current = false; }; }, []);
  useEffect(() => { void flags.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!flags.friends) return;
    growthApi.preview(code).then((r) => { if (!alive.current) return; setPv(r); if (r.problem) setProblem(PROBLEM[r.problem] ?? 'invite.blocked'); else if (r.already) setProblem('invite.already'); },
      (e) => { if (alive.current) setProblem(e instanceof ApiError ? PROBLEM[e.code] ?? 'invite.fail' : 'invite.fail'); });
  }, [code, flags.friends]);

  const accept = async () => {
    setBusy(true);
    try { await growthApi.accept(code); if (alive.current) setDone(true); }
    catch (e) { if (alive.current) setProblem(e instanceof ApiError ? PROBLEM[e.code] ?? 'invite.fail' : 'invite.fail'); }
    finally { if (alive.current) setBusy(false); }
  };

  const off = flags.known && !flags.friends;
  const name = pv?.from.name || '';
  return (
    <Screen back={() => navigate('/home', { replace: true })} title={g('invite.title')}
      footer={done || problem === 'invite.already' ? <Button icon={<Check size={20} />} onClick={() => navigate('/friends', { replace: true })} data-act="open">{g('invite.open')}</Button>
        : problem || off ? <Button variant="ghost" onClick={() => navigate('/home', { replace: true })}>{g('invite.later')}</Button>
          : <div className="flex gap-2.5"><Button variant="ghost" className="flex-1 !px-3" onClick={() => navigate('/home', { replace: true })}>{g('invite.later')}</Button><Button className="flex-1 !px-3" icon={<UserPlus size={20} />} disabled={!pv || busy} onClick={() => void accept()} data-act="accept">{g('invite.accept')}</Button></div>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 pt-4 flex flex-col items-center text-center gap-4">
        {off ? <p className="text-[15px] text-ink" role="alert">{g('invite.off')}</p>
          : !pv && !problem ? <div role="status" className="flex flex-col items-center gap-3 w-full"><Skeleton className="w-20 h-20 !rounded-full" /><Skeleton className="h-5 w-2/3" /></div>
            : (
              <>
                <motion.div variants={item}><FriendAvatar id={pv?.from.avatar || ''} name={name || 'B'} size={84} /></motion.div>
                {done ? <motion.p variants={item} className="font-display font-extrabold text-[22px] text-mint" role="status" data-state="added">{g('invite.added')}</motion.p>
                  : problem ? <motion.p variants={item} className="text-[15px] text-ink max-w-[320px]" role="alert" data-problem={problem}>{g(problem)}</motion.p>
                    : <motion.p variants={item} className="font-display font-extrabold text-[20px] text-ink leading-snug max-w-[320px]">{name ? g('invite.from', { name }) : g('invite.fromAnon')}</motion.p>}
                {!problem && !done && <motion.p variants={item} className="text-[14px] text-muted max-w-[320px]">{g('invite.what')}</motion.p>}
              </>
            )}
      </motion.div>
    </Screen>
  );
}
