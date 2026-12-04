// /leaderboard — weekly and all-time ranking. Shows only avatar, username, level and XP (never a name or number).
import { motion } from 'framer-motion';
import { Crown, EyeOff, Flame, ShieldCheck, Star, Trophy, UserRound, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Bar, Button, EmptyState, Screen, Skeleton, Title, item, stagger } from '@/components/ui';
import { FailBlock, useOldServer } from '@/components/Safety';
import { api, whyFailed, type FailKind, type LeaderRow } from '@/lib/api';
import { haptic, levelFromXp, useStore } from '@/lib/store';
import { translate, translateRich, uiLangFor, type Key, type Params } from '@/lib/i18n';
import { Avatar } from './parts/QuizKit';

type Range = 'week' | 'all';
type Board = { top: LeaderRow[]; me: LeaderRow | null };
const RANGES: { value: Range; label: string }[] = [{ value: 'week', label: 'This week' }, { value: 'all', label: 'All time' }];
const xpText = (n: number) => n.toLocaleString();

function Row({ row, mine, max, pinned = false }: { row: LeaderRow; mine: boolean; max: number; pinned?: boolean }) {
  return (
    <div className={`rounded-xl2 px-3.5 py-3 min-h-[64px] ${mine ? 'bg-cyan/10 border border-cyan/50 ring-2 ring-cyan/25' : 'glass'}`} aria-current={mine ? 'true' : undefined}>
      <div className="flex items-center gap-3">
        <span className={`w-9 text-center font-display font-extrabold text-[22px] leading-none tabular-nums shrink-0 ${mine ? 'text-cyan' : 'text-dim'}`}>{row.rank}</span>
        <Avatar avatar={row.avatar} name={row.username} size={42} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display font-bold text-[15px] truncate">{row.username}</span>
            {mine && <span className="shrink-0 rounded-full bg-cyan text-white px-2 py-0.5 text-[11px] font-bold leading-none">{pinned ? 'Your rank' : 'You'}</span>}
          </div>
          <div className="text-[13px] text-muted">Level {row.level}</div>
        </div>
        <div className="text-right shrink-0"><span className="font-display font-extrabold text-[17px] tabular-nums">{xpText(row.xp)}</span><span className="text-[12px] text-muted font-semibold"> XP</span></div>
      </div>
      <Bar value={max > 0 ? (row.xp / max) * 100 : 0} className="mt-2.5 ml-12 !h-1" />
    </div>
  );
}

function Podium({ rows, uid }: { rows: LeaderRow[]; uid: string }) {
  // shown as 2nd, 1st, 3rd so the leader stands in the middle
  const order = [rows[1], rows[0], rows[2]];
  const step = ['h-[76px]', 'h-[104px]', 'h-[60px]'];
  const size = [56, 68, 52];
  return (
    <div className="glass rounded-xl3 px-3 pt-5 pb-0 overflow-hidden grid grid-cols-3 gap-2 items-end" aria-label="Top three">
      {order.map((row, i) => {
        const first = row.rank === 1;
        const mine = !!uid && row.uid === uid;
        return (
          <div key={row.uid} className="flex flex-col items-center text-center min-w-0">
            {first ? <Crown size={22} className="text-amber mb-1" aria-hidden /> : null}
            <div className={`rounded-full p-[3px] ${mine ? 'bg-cyan' : first ? 'bg-amber' : 'bg-ink/15'}`}><Avatar avatar={row.avatar} name={row.username} size={size[i]} /></div>
            <div className="font-display font-bold text-[14px] truncate w-full mt-2">{row.username}</div>
            {/* said in words too: the ring colour alone does not tell a learner (or a screen reader) which of the three they are */}
            {mine && <div className="mt-0.5 rounded-full bg-cyan text-white px-2 py-0.5 text-[11px] font-bold leading-none">You</div>}
            <div className="text-[12px] text-muted">Level {row.level}</div>
            <div className="font-display font-extrabold text-[15px] tabular-nums mt-0.5 mb-2">{xpText(row.xp)}<span className="text-[12px] text-muted font-semibold"> XP</span></div>
            <div className={`w-full ${step[i]} rounded-t-2xl grid place-items-start justify-center pt-2 ${first ? 'bg-amber/20 border-x border-t border-amber/50' : 'bg-ink/10 border-x border-t border-ink/10'}`}>
              <span className={`font-display font-extrabold text-[26px] leading-none tabular-nums ${first ? 'text-amber' : 'text-muted'}`}>{row.rank}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** One number of the learner's own progress (the minor view). */
function Stat({ icon, tint, value, label }: { icon: ReactNode; tint: string; value: string; label: string }) {
  return (
    <div className="glass rounded-xl2 px-3 py-3.5 flex flex-col items-center text-center min-w-0">
      <span className={`w-10 h-10 rounded-full grid place-items-center ${tint}`}>{icon}</span>
      <span className="font-display font-extrabold text-[22px] leading-tight tabular-nums mt-2">{value}</span>
      <span className="text-[12px] text-muted font-semibold leading-tight mt-0.5">{label}</span>
    </div>
  );
}

/** Age gate (FEAT-007), 13-17 safe mode: no list of other learners, only the learner's own progress. */
function MinorBoard() {
  const navigate = useNavigate();
  const appLang = useStore((s) => uiLangFor(s.explainLang));
  const xp = useStore((s) => s.xp);
  const streak = useStore((s) => s.streak);
  const tm = (k: Key, p?: Params) => translate(appLang, k, p);
  return (
    <Screen back footer={<Button icon={<Trophy size={18} aria-hidden />} onClick={() => navigate('/games')}><span lang={appLang}>{tm('minor.board.cta')}</span></Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-3 pb-8" lang={appLang} data-testid="minor-board">
        <motion.div variants={item}><Title lead={tm('minor.board.lead')} className="pt-1 pb-1">{translateRich(appLang, 'minor.board.title')}</Title></motion.div>
        <motion.div variants={item}>
          <div className="glass rounded-xl3 p-4 flex items-start gap-3">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-mint/15 text-mint shrink-0"><ShieldCheck size={20} aria-hidden /></div>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[15px] leading-snug">{tm('minor.safe.badge')}</div>
              <p className="text-[14px] text-muted leading-snug mt-0.5">{tm('minor.board.why')}</p>
            </div>
          </div>
        </motion.div>
        <motion.div variants={item} className="grid grid-cols-3 gap-2.5">
          <Stat icon={<Zap size={19} aria-hidden />} tint="bg-cyan/10 text-cyan" value={xpText(xp)} label={tm('minor.board.xp')} />
          <Stat icon={<Star size={19} aria-hidden />} tint="bg-violet/15 text-violet" value={String(levelFromXp(xp).level)} label={tm('minor.board.level')} />
          <Stat icon={<Flame size={19} aria-hidden />} tint="bg-amber/15 text-amber" value={String(streak)} label={tm('minor.board.streak')} />
        </motion.div>
      </motion.div>
    </Screen>
  );
}

export default function Leaderboard() {
  const minor = useStore((s) => s.ageGate && s.ageBand === '13-17');
  return minor ? <MinorBoard /> : <Board />;
}

function Board() {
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
    <Screen back>
      <Aurora />
      <div className="space-y-3 pb-8">
        <Title lead="Only usernames are shown here" className="pt-1 pb-1">Top <em>learners</em></Title>
        <div className="glass rounded-full p-1 flex gap-1" role="radiogroup" aria-label="Leaderboard period">
          {RANGES.map((o) => {
            const on = o.value === range;
            return (
              <button key={o.value} role="radio" aria-checked={on} onClick={() => { haptic(); setRange(o.value); }}
                className={`flex-1 min-h-[44px] rounded-full px-3 font-display font-bold text-[14px] transition-colors ${on ? 'bg-ink text-bg' : 'text-muted'}`}>{o.label}</button>
            );
          })}
        </div>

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
            <Skeleton className="h-[236px] !rounded-[28px]" />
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
