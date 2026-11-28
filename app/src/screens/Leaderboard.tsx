// /leaderboard — weekly and all-time ranking. Shows only avatar, username, level and XP (never a name or number).
import { motion } from 'framer-motion';
import { Crown, EyeOff, Trophy, UserRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, EmptyState, Screen, Segmented, Skeleton, Title, item, stagger } from '@/components/ui';
import { FailBlock, useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind, type LeaderRow } from '@/lib/api';
import { useStore } from '@/lib/store';
import { Avatar } from './parts/QuizKit';

type Range = 'week' | 'all';
type Board = { top: LeaderRow[]; me: LeaderRow | null };
const RANGES: { value: Range; label: string }[] = [{ value: 'week', label: 'This week' }, { value: 'all', label: 'All time' }];
const xpText = (n: number) => n.toLocaleString();

function Row({ row, mine, max, pinned = false }: { row: LeaderRow; mine: boolean; max: number; pinned?: boolean }) {
  return (
    <div className={`glass rounded-xl2 px-3.5 pt-3 pb-2.5 ${mine ? '!border-cyan/60' : ''}`} aria-current={mine ? 'true' : undefined}>
      <div className="flex items-center gap-3">
        <span className="w-7 text-center font-display font-bold text-[15px] tabular-nums text-muted shrink-0">{row.rank}</span>
        <Avatar avatar={row.avatar} name={row.username} size={40} />
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-[15px] truncate">{row.username}{mine && <span className="text-cyan font-semibold text-[13px]"> · {pinned ? 'Your rank' : 'You'}</span>}</div>
          <div className="text-[13px] text-muted">Level {row.level}</div>
        </div>
        <div className="text-right shrink-0"><span className="font-display font-extrabold text-[17px] tabular-nums">{xpText(row.xp)}</span><span className="text-[12px] text-muted"> XP</span></div>
      </div>
      <Bar value={max > 0 ? (row.xp / max) * 100 : 0} className="mt-2.5 !h-1" />
    </div>
  );
}

function Podium({ rows, uid }: { rows: LeaderRow[]; uid: string }) {
  // shown as 2nd, 1st, 3rd so the leader stands in the middle
  const order = [rows[1], rows[0], rows[2]];
  const lift = ['pt-7', 'pt-0', 'pt-10'];
  const size = [60, 76, 56];
  return (
    <div className="glass rounded-xl3 px-3 pt-5 pb-4 grid grid-cols-3 gap-2 items-start" aria-label="Top three">
      {order.map((row, i) => (
        <div key={row.uid} className={`flex flex-col items-center text-center min-w-0 ${lift[i]}`}>
          {row.rank === 1 ? <Crown size={20} className="text-cyan mb-1" aria-hidden /> : null}
          <div className={`rounded-full p-[3px] ${row.uid === uid ? 'bg-cyan' : 'bg-ink/15'}`}><Avatar avatar={row.avatar} name={row.username} size={size[i]} /></div>
          <div className="font-display font-extrabold text-[13px] text-cyan mt-2 tabular-nums">#{row.rank}</div>
          <div className="font-display font-bold text-[14px] truncate w-full">{row.username}</div>
          {/* said in words too: the ring colour alone does not tell a learner (or a screen reader) which of the three they are */}
          {!!uid && row.uid === uid && <div className="text-[12px] font-semibold text-cyan leading-tight">You</div>}
          <div className="text-[12px] text-muted">Level {row.level}</div>
          <div className="font-display font-extrabold text-[15px] tabular-nums mt-0.5">{xpText(row.xp)}<span className="text-[12px] text-muted font-medium"> XP</span></div>
        </div>
      ))}
    </div>
  );
}

export default function Leaderboard() {
  const navigate = useNavigate();
  const uid = useStore((s) => s.uid);
  const username = useStore((s) => s.username);
  const hidden = useStore((s) => s.privacy?.onLeaderboard === false);
  const [range, setRange] = useState<Range>('week');
  const [board, setBoard] = useState<Board | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [why, setWhy] = useState<FailKind>('unavailable');
  const oldServer = useOldServer();                                    // no leaderboard there: nothing to join, so no prompt to pick a name
  const seq = useRef(0);

  const load = useCallback((which: Range) => {
    const my = ++seq.current;
    setState('loading');
    api.leaderboard(which).then((b) => {
      if (my !== seq.current) return;
      setBoard({ top: Array.isArray(b?.top) ? b.top : [], me: b?.me ?? null }); setState('ok');
    }).catch((e) => { if (my === seq.current) { setWhy(whyFailed(e)); setState('error'); } });
  }, []);
  useEffect(() => { load(range); return () => { seq.current++; }; }, [load, range]);

  const top = board?.top ?? [];
  const podium = top.length >= 3 ? top.slice(0, 3) : [];
  const list = podium.length ? top.slice(3) : top;
  const max = top.reduce((m, r) => Math.max(m, r.xp), 0);
  const me = board?.me ?? null;
  const meOutside = !!me && !top.some((r) => r.uid === me.uid);

  return (
    <Screen back title="Leaderboard">
      <Aurora />
      <div className="space-y-3 pb-8">
        <Title lead="Only usernames are shown here" className="pt-1 pb-1">Top <em>learners</em></Title>
        <Segmented id="leaderboard-range" options={RANGES} value={range} onChange={setRange} />

        {!username && !oldServer && (
          <div className="glass rounded-xl3 p-4 flex items-center gap-3">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-cyan/15 text-cyan shrink-0"><UserRound size={20} /></div>
            <p className="flex-1 text-[14px] text-muted leading-snug">Pick a username to appear on the leaderboard.</p>
            <Button variant="soft" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" onClick={() => navigate('/identity?from=profile')}>Choose</Button>
          </div>
        )}
        {!!username && hidden && !oldServer && (
          <div className="glass rounded-xl3 p-4 flex items-center gap-3">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-ink/5 text-muted shrink-0"><EyeOff size={20} /></div>
            <p className="flex-1 text-[14px] text-muted leading-snug">You are hidden from the leaderboard. You can change this in privacy.</p>
            <Button variant="soft" className="!w-auto !min-h-[44px] !px-4 !text-[14px]" onClick={() => navigate('/privacy')}>Privacy</Button>
          </div>
        )}

        {state === 'loading' && (
          <div className="space-y-3" role="status" aria-label="Loading the leaderboard">
            <Skeleton className="h-[190px] !rounded-[28px]" />
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[72px]" />)}
          </div>
        )}

        {state === 'error' && <FailBlock kind={why} what="The leaderboard" onRetry={() => load(range)} />}

        {state === 'ok' && top.length === 0 && (
          <EmptyState icon={<Trophy size={26} />} title={range === 'week' ? 'Nobody has earned XP this week yet. Play a game and be the first.' : 'No learners are listed yet. Play a game and be the first.'} action="Go to games" onAction={() => navigate('/games')} />
        )}

        {state === 'ok' && top.length > 0 && (
          <motion.div key={range} variants={stagger} initial="hidden" animate="show" className="space-y-2.5">
            {podium.length > 0 && <motion.div variants={item}><Podium rows={podium} uid={uid} /></motion.div>}
            {list.map((row) => <motion.div key={row.uid} variants={item}><Row row={row} mine={!!uid && row.uid === uid} max={max} /></motion.div>)}
            {meOutside && me && (
              <motion.div variants={item} className="sticky bottom-2 pt-2">
                <div className="rounded-xl2 bg-bg"><Row row={me} mine pinned max={Math.max(max, me.xp)} /></div>
              </motion.div>
            )}
          </motion.div>
        )}
      </div>
    </Screen>
  );
}
