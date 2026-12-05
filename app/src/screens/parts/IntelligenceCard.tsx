// A8 "My Language Intelligence": one card with the numbers that matter, all from real activity on this account —
// speaking minutes this week (the key number), average scores of the last analysed talks, role-play missions done,
// words saved, and the strongest / weakest skill. Nothing is shown that was not measured.
import { Brain } from 'lucide-react';
import { useMemo } from 'react';
import { Bar } from '@/components/ui';
import { useT, type Key } from '@/lib/i18n';
import { useStore, weekMinutes } from '@/lib/store';

type Skill = 'fluency' | 'grammar' | 'pronunciation';
const LABEL: Record<Skill, Key> = { fluency: 'intel.fluency', grammar: 'progress.skill.grammar', pronunciation: 'progress.skill.pronunciation' };

export function IntelligenceCard() {
  const t = useT();
  const sessions = useStore((s) => s.sessions);
  const words = useStore((s) => s.vocab.length);
  const data = useMemo(() => {
    const minutes = Math.round(weekMinutes(sessions).reduce((a, b) => a + b, 0));
    const scored = sessions.filter((s) => s.scores).slice(0, 5);
    const avg = (k: Skill) => {
      const v = scored.filter((s) => k !== 'pronunciation' || s.measured).map((s) => s.scores?.[k]).filter((n): n is number => typeof n === 'number');
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
    };
    const skills = (['fluency', 'grammar', 'pronunciation'] as Skill[]).map((k) => ({ k, v: avg(k) })).filter((x): x is { k: Skill; v: number } => x.v !== null);
    const missions = sessions.reduce((n, s) => n + (s.missions?.filter(Boolean).length ?? 0), 0);
    const sorted = [...skills].sort((a, b) => b.v - a.v);
    return { minutes, skills, missions, strong: sorted.length > 1 ? sorted[0].k : null, weak: sorted.length > 1 ? sorted[sorted.length - 1].k : null, talks: scored.length };
  }, [sessions]);

  return (
    <div className="glass rounded-[24px] p-4" data-testid="intelligence-card">
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-full bg-violet/15 text-violet grid place-items-center shrink-0"><Brain size={18} aria-hidden /></span>
        <span className="font-display font-extrabold text-[16px]">{t('intel.title')}</span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          { n: data.minutes, label: t('intel.minutes') },
          { n: data.missions, label: t('intel.missions') },
          { n: words, label: t('intel.words') },
        ].map((x) => (
          <div key={x.label} className="rounded-[16px] bg-surface2 py-2.5 px-1">
            <div className="font-display font-extrabold text-[22px] leading-none tabular-nums">{x.n}</div>
            <div className="mt-1 text-[11.5px] font-bold text-muted leading-tight [html[lang=hi]_&]:text-[13px]">{x.label}</div>
          </div>
        ))}
      </div>
      {data.skills.length ? (
        <div className="mt-3 space-y-2">
          <p className="text-[12px] font-bold text-muted">{t('intel.lastTalks', { n: data.talks })}</p>
          {data.skills.map((s) => (
            <div key={s.k} className="flex items-center gap-2.5">
              <span className="w-[104px] shrink-0 text-[13px] font-semibold truncate">{t(LABEL[s.k])}</span>
              <Bar value={s.v} className="flex-1 !h-2" color={s.k === data.weak ? 'rgb(var(--amber))' : 'rgb(var(--mint))'} />
              <span className="w-8 text-right text-[13px] font-extrabold tabular-nums">{s.v}</span>
            </div>
          ))}
          {data.strong && data.weak && (
            <p className="text-[13px] text-muted leading-snug pt-1">{t('intel.strongWeak', { strong: t(LABEL[data.strong]), weak: t(LABEL[data.weak]) })}</p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-muted">{t('intel.noScores')}</p>
      )}
    </div>
  );
}
