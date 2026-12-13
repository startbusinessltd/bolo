// Result body for /quiz/:id: score, what the server awarded (never invented locally) and a review of every round.
import { motion, useReducedMotion } from 'framer-motion';
import { Award, Check, CloudOff, Minus, RefreshCw, Trophy, X, Zap } from 'lucide-react';
import { Chip, CountUp, Pill, Skeleton, item as itemV, stagger } from '@/components/ui';
import { BADGES, MEDALS, type QuizGame } from '@/lib/data';
import { useOldServer, useOnline } from '@/components/Safety';
import type { Difficulty } from '@/lib/api';
import type { Medal } from '@/lib/store';
import { DAILY_XP_CAP, MEDALS_A_DAY, MedalDisc, medalTitle, quizIcon, type Outcome } from './QuizKit';
import { useT, type TFn } from '@/lib/i18n';
import { useTd } from '@/lib/dataText';

export type SaveState =
  | { state: 'saving' }
  /** `refused`: the server kept the answers for the stats but gave no reward (the game was not registered when it started) */
  | {
      state: 'saved'; gained: number; medal: Medal | null; badges: string[]; refused?: boolean; noTicket?: boolean;
      /** XP this score is worth by the rules, before the daily limit */
      due?: number;
      /** less than `due` was added because today's XP limit is reached */
      xpCapped?: boolean;
      /** the medal this score would have won, held back by the daily medal limit */
      medalCapped?: Medal | null;
      /** the answer came from a repeated send: 0 XP may only mean the result had been counted already */
      again?: boolean;
    }
  /** the server could not be reached: the result is kept on this phone and sent again (no XP is shown until it answers) */
  | { state: 'later' }
  /** the server answered and refused the result itself */
  | { state: 'rejected' }
  /** nothing was attempted (`unable`: because it could not be) or, with `unjudged`, nothing could be judged: nothing was sent */
  | { state: 'none'; unjudged?: boolean; unable?: boolean };

const headline = (pct: number, t: TFn) => t(pct === 100 ? 'quizresult.perfect' : pct >= 90 ? 'quizresult.outstanding' : pct >= 75 ? 'quizresult.great' : pct >= 60 ? 'quizresult.wellDone' : pct >= 40 ? 'quizresult.goodEffort' : 'quizresult.keepPractising');
const badgeTitle = (id: string) => BADGES.find((b) => b.id === id)?.title ?? id;
const badgeIcon = (id: string) => quizIcon(BADGES.find((b) => b.id === id)?.icon ?? '');
const medalColor = (id: Medal) => MEDALS.find((m) => m.id === id)?.color;
/** A short burst of dots around the result disc (decoration only; skipped with reduced motion). */
const BURST = ['bg-mint', 'bg-amber', 'bg-cyan', 'bg-rose', 'bg-mint', 'bg-amber', 'bg-cyan', 'bg-rose'];

export function QuizResult({ game, difficulty, outcomes, correct, total, save, onSendNow }: { game: QuizGame; difficulty: Difficulty; outcomes: Outcome[]; correct: number; total: number; save: SaveState; onSendNow?: () => void }) {
  const t = useT();
  const td = useTd();
  const reduce = useReducedMotion();
  const online = useOnline(); const oldServer = useOldServer();
  const pct = total ? Math.round((correct / total) * 100) : 0;
  const unable = outcomes.filter((o) => o.unable).length;
  const skipped = outcomes.filter((o) => o.skipped && !o.unable).length;
  // Nothing was attempted or judged: there is no score, so the headline is not "0 / 2, 0% correct".
  const blank = total === 0 || save.state === 'none';
  const unjudged = outcomes.filter((o) => o.notJudged).length;

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-3 pb-4">
      <motion.div variants={itemV} className="glass rounded-xl3 border-2 px-5 pt-7 pb-5 text-center">
        {/* the disc: the medal (in its own colour) once the server gave one, otherwise a trophy toned by the score */}
        <div className="relative mx-auto w-[104px] h-[104px] grid place-items-center">
          {!blank && pct >= 60 && !reduce && BURST.map((c, i) => {
            const a = (i / BURST.length) * Math.PI * 2;
            return <motion.span key={i} aria-hidden className={`absolute w-2.5 h-2.5 rounded-full ${c}`} initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }} animate={{ x: Math.cos(a) * 70, y: Math.sin(a) * 70, opacity: [0, 1, 0], scale: 1 }} transition={{ duration: 0.9, delay: 0.25, ease: 'easeOut' }} />;
          })}
          <motion.div initial={reduce ? { opacity: 0 } : { scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }}>
            {blank
              ? <div className="w-[96px] h-[96px] rounded-full grid place-items-center bg-ink/5 border-2 border-ink/10 text-muted" role="img" aria-label={t('quiz.noScore')}><Minus size={36} /></div>
              : save.state === 'saved' && save.medal
                ? <div className="rounded-full p-1.5 border-[3px]" style={{ borderColor: medalColor(save.medal) }}><MedalDisc id={save.medal} size={84} /></div>
                : <div aria-hidden className={`w-[96px] h-[96px] rounded-full grid place-items-center border-2 border-b-[6px] ${pct >= 60 ? 'bg-mint/15 border-mint/50 text-mint' : 'bg-cyan/15 border-cyan/40 text-cyan'}`}><Trophy size={44} strokeWidth={2.2} /></div>}
          </motion.div>
        </div>
        <div className="text-[13px] text-muted mt-4">{td(game.title)} · <span className="capitalize">{t(`quiz.diff.${difficulty}`)}</span></div>
        {blank
          ? <><div className="font-display font-extrabold text-[34px] leading-none tracking-tight mt-2">{t('quiz.noScore')}</div><div className="font-display font-bold text-[16px] text-muted mt-2">{save.state === 'none' && save.unjudged ? t('quizresult.nothingJudged') : unable > 0 ? t('quizresult.notPlayed') : t('quizresult.nothingAttempted')}</div></>
          : <>
            <div className="font-display font-extrabold text-[26px] leading-tight tracking-tight mt-1">{headline(pct, t)}</div>
            <div className="font-display font-extrabold text-[64px] leading-none tracking-tight tabular-nums mt-3"><CountUp to={correct} duration={0.8} /><span className="text-[26px] text-muted font-bold"> / {total}</span></div>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Pill tone={pct >= 60 ? 'mint' : 'neutral'} icon={<Check size={14} strokeWidth={3} />}>{t('quizresult.pctCorrect', { n: pct })}</Pill>
              {save.state === 'saved' && save.medal && <Pill tone="amber">{t('quizresult.medal', { medal: td(medalTitle(save.medal)) })}</Pill>}
            </div>
          </>}
        {unable > 0 && <p className="text-[13px] text-muted mt-4">{t.plural('quizresult.unable', unable)}</p>}
        {skipped > 0 && <p className="text-[13px] text-muted mt-3">{game.engine === 'speak' ? t.plural('quizresult.skipped', skipped) : t.plural('quizresult.skippedNc', skipped)}</p>}
        {unjudged > 0 && <p className="text-[13px] text-amber mt-3">{t.plural('quizresult.unjudged', unjudged)}</p>}
      </motion.div>

      <motion.div variants={itemV} className="glass rounded-xl3 border-2 p-4" aria-live="polite">
        {save.state === 'saving' && <div className="flex items-center gap-3"><Skeleton className="w-12 h-12 !rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/2" /></div><span className="sr-only">{t('quizresult.saving')}</span></div>}
        {save.state === 'later' && (
          <div className="flex items-start gap-3" role="status">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-amber/10 text-amber shrink-0"><CloudOff size={20} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[15px]">{t('quizresult.savedPhone')}</div>
              <p className="text-[14px] text-muted leading-snug mt-0.5">{!online ? t('quizresult.offline') : oldServer ? t('quizresult.oldServer') : t('quizresult.notReached')} {t('quizresult.keptPhone')}</p>
              {onSendNow && <Chip className="mt-3" icon={<RefreshCw size={15} />} onClick={onSendNow}>{t('quizresult.sendNow')}</Chip>}
            </div>
          </div>
        )}
        {save.state === 'rejected' && (
          <div className="flex items-start gap-3" role="alert">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-amber/10 text-amber shrink-0"><CloudOff size={20} /></div>
            <div><div className="font-display font-bold text-[15px]">{t('quizresult.notSaved')}</div><p className="text-[14px] text-muted leading-snug mt-0.5">{t('quizresult.notSavedBody')}</p></div>
          </div>
        )}
        {save.state === 'none' && (
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-ink/5 text-muted shrink-0"><Minus size={20} /></div>
            <div><div className="font-display font-bold text-[15px]">{save.unjudged ? t('quiz.notJudged') : t('quizresult.nothingToSave')}</div><p className="text-[14px] text-muted leading-snug mt-0.5">{save.unjudged ? t('quizresult.noneUnjudged') : save.unable ? t('quizresult.noneUnable') : t('quizresult.noneSkipped')}</p></div>
          </div>
        )}
        {save.state === 'saved' && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {/* XP earned: the mango pill, with exactly what the server added */}
              <div className="shrink-0 inline-flex items-center gap-2.5 h-14 pl-2 pr-5 rounded-full bg-amber/10 border-2 border-b-4 border-amber/50">
                <span aria-hidden className="w-10 h-10 rounded-full grid place-items-center bg-amber/20 text-amber"><Zap size={20} fill="currentColor" /></span>
                <span className="font-display font-extrabold text-[24px] leading-none text-amber tabular-nums">+<CountUp to={save.gained} /> <span className="text-[15px]">XP</span></span>
              </div>
              <div className="flex-1 text-[13px] text-muted">{t('quizresult.xpEarned')}</div>
              {save.gained === 0 && !save.refused && !save.xpCapped && <span className="text-[13px] text-muted max-w-[150px] text-right leading-snug">{correct === 0 ? t('quizresult.xpFromCorrect') : save.again ? t('quizresult.alreadyCounted') : t('quizresult.noXpAdded')}</span>}
            </div>
            {save.xpCapped && (
              <p role="status" className="text-[13px] text-amber leading-snug">
                {save.gained > 0
                  ? t('quizresult.capPartial', { cap: DAILY_XP_CAP, gained: save.gained, due: save.due ?? save.gained })
                  : t('quizresult.capNone', { cap: DAILY_XP_CAP })} {t('quizresult.capTail')}
              </p>
            )}
            {save.again && save.gained === 0 && correct > 0 && !save.xpCapped && <p role="status" className="text-[13px] text-muted leading-snug">{t('quizresult.again')}</p>}
            {save.medalCapped && <p role="status" className="text-[13px] text-amber leading-snug">{t('quizresult.medalCapped', { n: MEDALS_A_DAY, medal: td(medalTitle(save.medalCapped)) })}</p>}
            {save.refused && <p role="alert" className="text-[13px] text-amber leading-snug">{save.noTicket
              ? t('quizresult.noTicket')
              : t('quizresult.tooFast')}</p>}
            {save.medal && (
              <div className="flex items-center gap-3 rounded-2xl border-2 bg-ink/5 p-3" style={{ borderColor: medalColor(save.medal) }}>
                <motion.div initial={reduce ? { opacity: 0 } : { scale: 0, rotate: -40, opacity: 0 }} animate={reduce ? { opacity: 1 } : { scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.35 }}>
                  <MedalDisc id={save.medal} size={56} />
                </motion.div>
                <div><div className="font-display font-bold text-[16px]">{t('quizresult.medal', { medal: td(medalTitle(save.medal)) })}</div><div className="text-[13px] text-muted">{t('quizresult.collection')}</div></div>
              </div>
            )}
            {!save.medal && total > 0 && total < 5 && pct >= 60 && <p className="text-[13px] text-muted leading-snug">{t('quizresult.medalsFive')}</p>}
            {save.badges.length > 0 && (
              <div>
                <div className="text-[13px] text-muted mb-2 flex items-center gap-1.5"><Award size={14} />{t.plural('quizresult.newBadge', save.badges.length)}</div>
                <div className="flex flex-wrap gap-2">{save.badges.map((id) => { const I = badgeIcon(id); return <Pill key={id} tone="accent" icon={<I size={14} />}>{td(badgeTitle(id))}</Pill>; })}</div>
              </div>
            )}
          </div>
        )}
      </motion.div>

      <motion.div variants={itemV}>
        <h2 className="font-display font-bold text-[16px] mt-3 mb-3">{t('quizresult.review')}</h2>
        <ol className="space-y-2.5">
          {outcomes.map((o, i) => (
            <li key={i} className="glass rounded-2xl border-2 p-4">
              <div className="flex items-start gap-3">
                <span className={`w-8 h-8 rounded-full grid place-items-center shrink-0 ${o.skipped || o.notJudged ? 'bg-ink/10 text-muted' : o.correct ? 'bg-mint/20 text-mint' : 'bg-rose/20 text-rose'}`} role="img" aria-label={o.notJudged ? t('quiz.notJudged') : o.skipped ? t('quizresult.skippedMark') : o.correct ? t('quizresult.correctMark') : t('quizresult.wrongMark')}>
                  {o.skipped || o.notJudged ? <Minus size={16} strokeWidth={3} /> : o.correct ? <Check size={16} strokeWidth={3} /> : <X size={16} strokeWidth={3} />}
                </span>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="text-[15px] font-semibold leading-snug">{i + 1}. {o.q}</div>
                  {o.yours && !o.correct && <div className={`text-[14px] leading-snug ${o.notJudged ? 'text-ink/80' : 'text-rose'}`}><span className="text-muted">{t('quizresult.you')} </span>{o.yours}</div>}
                  {o.yours && o.correct && o.score !== undefined && <div className="text-[14px] text-ink/80 leading-snug"><span className="text-muted">{t('quizresult.you')} </span>{o.yours}</div>}
                  {o.answer && <div className="text-[14px] text-mint leading-snug"><span className="text-muted">{o.answerLabel ?? t('quizresult.answer')}: </span>{o.answer}</div>}
                  <div className="text-[13px] text-muted leading-snug">{o.why}</div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </motion.div>
    </motion.div>
  );
}
