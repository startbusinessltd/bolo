// Phase 4 entry points, each dropped into an existing screen with one line:
//   <GrowthHome />      Home: certificate, goal tracks and friends tiles (+ opens a friend invite kept from before sign-in)
//   <GrowthExplore />   Explore: the goal tracks banner
//   <CertButton />      Level result (/dna): "Get my shareable certificate"
// Each shows only what the server has switched on (GET /api/growth); with everything off they render nothing.
import { motion } from 'framer-motion';
import { Award, ChevronRight, Flame, Target, Users } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { spring } from '@/components/ui';
import { measuredLevel, useStore } from '@/lib/store';
import { growthApi, pendingInvite, useGrowth, type Friend } from '@/lib/growth/api';
import { useGT } from '@/lib/growth/text';
import { friendName } from './Friends';

function Tile({ icon, title, sub, onClick, act }: { icon: ReactNode; title: string; sub: string; onClick: () => void; act: string }) {
  return (
    <motion.button whileTap={{ scale: 0.96 }} transition={spring} onClick={onClick} data-growth={act}
      className="glass rounded-[22px] p-3 flex flex-col items-start gap-2 min-h-[104px] text-left min-w-0">
      <span className="w-10 h-10 rounded-2xl grid place-items-center bg-cyan/10 text-cyan">{icon}</span>
      <span className="text-[13px] font-extrabold leading-tight text-ink">{title}</span>
      <span className="text-[11px] font-semibold leading-tight text-muted line-clamp-2">{sub}</span>
    </motion.button>
  );
}

export function GrowthHome() {
  const g = useGT();
  const navigate = useNavigate();
  const flags = useGrowth();
  const dna = useStore((s) => s.dna);
  const level = measuredLevel(dna);
  const [top, setTop] = useState<Friend | null>(null);
  useEffect(() => { void flags.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!flags.friends) return;
    const code = pendingInvite.get();
    if (code) { navigate(`/f/${code}`); return; }
    let on = true;
    growthApi.friends().then((r) => { if (on) setTop(r.friends.find((f) => f.shared.streak > 0) ?? r.friends[0] ?? null); }, () => { /* the tile still opens the list */ });
    return () => { on = false; };
  }, [flags.friends, navigate]);

  const tiles: ReactNode[] = [];
  if (flags.certs && level) tiles.push(<Tile key="c" act="cert" icon={<Award size={20} />} title={g('cert.homeTitle')} sub={g('cert.homeSub', { level })} onClick={() => navigate('/certificate')} />);
  if (flags.tracks) tiles.push(<Tile key="t" act="tracks" icon={<Target size={20} />} title={g('tracks.homeTitle')} sub={g('tracks.homeSub')} onClick={() => navigate('/tracks')} />);
  if (flags.friends) tiles.push(<Tile key="f" act="friends" icon={top && top.shared.streak > 0 ? <Flame size={20} className="text-amber" /> : <Users size={20} />} title={g('friends.homeTitle')}
    sub={top && top.shared.streak > 0 ? g('friends.homeStreak', { n: top.shared.streak, name: friendName(top, g) }) : g('friends.homeSub')} onClick={() => navigate('/friends')} />);
  if (!tiles.length) return null;
  return (
    <div className="mt-1" data-growth-home>
      <div className="font-display font-extrabold text-[16px] mb-2.5">{g('growth.home')}</div>
      <div className={`grid gap-2.5 ${tiles.length === 3 ? 'grid-cols-3' : tiles.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>{tiles}</div>
    </div>
  );
}

export function GrowthExplore() {
  const g = useGT();
  const navigate = useNavigate();
  const flags = useGrowth();
  useEffect(() => { void flags.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!flags.tracks) return null;
  return (
    <motion.button whileTap={{ scale: 0.98 }} transition={spring} onClick={() => navigate('/tracks')} data-growth="tracks-explore"
      className="w-full glass rounded-[24px] p-4 flex items-center gap-3 text-left min-h-[76px] mt-2">
      <span className="shrink-0 w-12 h-12 rounded-2xl grid place-items-center bg-amber/15 text-amber"><Target size={24} /></span>
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="font-display font-extrabold text-[16px] text-ink">{g('tracks.title')}</span>
        <span className="text-[13px] text-muted">{g('tracks.homeSub')}</span>
      </span>
      <ChevronRight size={18} className="text-muted shrink-0" aria-hidden />
    </motion.button>
  );
}

export function CertButton() {
  const g = useGT();
  const navigate = useNavigate();
  const flags = useGrowth();
  const onboarded = useStore((s) => s.onboarded);
  useEffect(() => { void flags.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!flags.certs || !onboarded) return null;
  return (
    <button onClick={() => navigate('/certificate')} data-growth="cert-dna"
      className="w-full min-h-[52px] rounded-[18px] glass flex items-center justify-center gap-2 px-3 text-[14px] font-bold text-ink">
      <Award size={18} className="text-amber shrink-0" />{g('cert.dnaBtn')}
    </button>
  );
}
