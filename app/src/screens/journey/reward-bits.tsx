// Small pieces that show what the SERVER really gave: "+N XP" (only when N > 0), the daily-limit note (only when the server said capped) and the
// "badge unlocked" row (only for badge ids the server sent). Never an estimate.
import { Award, Zap } from 'lucide-react';
import { useET, type ETFn } from '@/components/engage/text';
import type { EngageKey } from '@/locales/engage';
import { BADGES } from '@/lib/data';
import { td } from '@/lib/dataText';
import type { Reward } from '@/lib/learning/day';
import { prettyName } from '@/lib/learning/day';

/** A badge id in words: our own labels first, then the classic badge titles, else a plain-word version of the id. */
export function badgeName(id: string, et: ETFn): string {
  const mine = et(`engage.badge.${id}` as EngageKey);
  if (mine) return mine;
  const title = BADGES.find((b) => b.id === id)?.title;
  return title ? td(et.lang, title) : prettyName(id);
}

export function RewardLine({ reward, testId = 'reward' }: { reward?: Reward | null; testId?: string }) {
  const et = useET();
  if (!reward) return null;
  const gained = Math.max(0, Math.floor(reward.gained || 0));
  const badges = Array.isArray(reward.badges) ? reward.badges : [];
  if (!gained && !reward.capped && !badges.length) return null;
  return (
    <div data-testid={testId} className="mt-2 flex flex-col gap-1.5">
      {gained > 0 && (
        <span data-testid="reward-xp" data-gained={gained} aria-label={et('engage.progress.xpAria', { n: gained })} className="self-start inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber/15 text-amber font-bold text-[14px] tabular-nums">
          <Zap aria-hidden size={14} strokeWidth={2.6} />{et('engage.done.xpGained', { n: gained })}
        </span>
      )}
      {reward.capped && <p data-testid="reward-capped" className="text-[13px] text-muted leading-snug">{et('engage.done.capped')}</p>}
      {badges.map((b) => (
        <span key={b} data-testid="badge-toast" data-badge={b} role="status" className="self-start inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan/15 text-cyan font-bold text-[13px]">
          <Award aria-hidden size={15} strokeWidth={2.4} />{et('engage.done.badgeNamed', { name: badgeName(b, et) })}
        </span>
      ))}
    </div>
  );
}
