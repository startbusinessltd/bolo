// Small pieces shared by the level screens: the round level mark, the weak-area chips and the "this level is locked" card.
import { Check, Lock, Map as MapIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import type { LevelStatus, WeakArea } from '@/lib/learning/levels';
import { useLT } from '@/lib/learning/text';
import { Note } from './day-parts';

export function LevelMark({ n, status }: { n: number; status: LevelStatus }) {
  const look = status === 'passed' ? 'bg-mint text-surface' : status === 'current' ? 'grad-btn' : 'bg-ink/10 text-dim';
  return (
    <span aria-hidden className={`w-11 h-11 shrink-0 rounded-full grid place-items-center font-display font-extrabold text-[16px] ${look}`}>
      {status === 'passed' ? <Check size={20} strokeWidth={3.4} /> : status === 'locked' ? <Lock size={18} /> : n}
    </span>
  );
}

export function WeakChips({ weak }: { weak: WeakArea[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5" data-testid="weak-areas">
      {weak.map((w) => <li key={`${w.kind}-${w.key}`} data-weak={w.key} className="px-2.5 py-1 rounded-full bg-amber/15 text-amber text-[13px] font-bold">{w.label}</li>)}
    </ul>
  );
}

/** 403 LEVEL_LOCKED: one clear line and a way back. */
export function LevelLocked() {
  const l = useLT();
  const navigate = useNavigate();
  return (
    <div data-state="level-locked">
      <Note tone="warn" testId="level-locked">
        {l('learning.err.levellocked' as 'learning.err.other')}
        <Button variant="soft" className="mt-3" icon={<MapIcon size={16} />} onClick={() => navigate('/journey/roadmap', { replace: true })} data-testid="level-locked-back">{l('learning.lv.seeAll')}</Button>
      </Note>
    </div>
  );
}
