// Result body for /quiz/:id: score, what the server awarded (never invented locally) and a review of every round.
import { motion, useReducedMotion } from 'framer-motion';
import { Award, Check, CloudOff, Minus, RefreshCw, Sparkles, X } from 'lucide-react';
import { Chip, CountUp, IconBadge, Pill, Ring, Skeleton, Swoosh, item as itemV, stagger } from '@/components/ui';
import { BADGES, type QuizGame } from '@/lib/data';
import { useOldServer, useOnline } from '@/components/Safety';
import type { Difficulty } from '@/lib/api';
import type { Medal } from '@/lib/store';
import { DAILY_XP_CAP, MEDALS_A_DAY, MedalDisc, medalTitle, quizIcon, type Outcome } from './QuizKit';

export type SaveState =
  | { state: 'saving' }
  /** `refused`: the server kept the answers for the stats but gave no reward (the game was not registered when it started) */
  | {
      state: 'saved'; gained: number; medal: Medal | null; badges: string[]; refused?: boolean;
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

const headline = (pct: number) => (pct === 100 ? 'Perfect round' : pct >= 90 ? 'Outstanding' : pct >= 75 ? 'Great work' : pct >= 60 ? 'Well done' : pct >= 40 ? 'Good effort' : 'Keep practising');
const badgeTitle = (id: string) => BADGES.find((b) => b.id === id)?.title ?? id;
const badgeIcon = (id: string) => quizIcon(BADGES.find((b) => b.id === id)?.icon ?? '');

export function QuizResult({ game, difficulty, outcomes, correct, total, save, onSendNow }: { game: QuizGame; difficulty: Difficulty; outcomes: Outcome[]; correct: number; total: number; save: SaveState; onSendNow?: () => void }) {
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
      <motion.div variants={itemV} className="relative overflow-hidden glass rounded-xl3 p-5">
        <Swoosh className="opacity-60" />
        <div className="relative flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-muted">{game.title} · {difficulty}</div>
            {blank
              ? <><div className="font-display font-extrabold text-[32px] leading-none tracking-tight mt-2">No score</div><div className="font-display font-bold text-[16px] mt-2">{save.state === 'none' && save.unjudged ? 'Nothing could be judged' : unable > 0 ? 'The rounds could not be played' : 'Nothing was attempted'}</div></>
              : <><div className="font-display font-extrabold text-[52px] leading-none tracking-tight tabular-nums mt-2">{correct}<span className="text-[22px] text-muted font-bold"> / {total}</span></div><div className="font-display font-bold text-[16px] mt-2">{headline(pct)}</div></>}
          </div>
          {blank
            ? <div className="w-[84px] h-[84px] rounded-full grid place-items-center bg-ink/5 hairline text-muted shrink-0" role="img" aria-label="No score"><Minus size={30} /></div>
            : <Ring value={pct} size={84} label="correct"><span className="tabular-nums">{pct}%</span></Ring>}
        </div>
        {unable > 0 && <p className="relative text-[13px] text-muted mt-3">{unable} round{unable === 1 ? '' : 's'} could not be attempted (microphone or speech-to-text not available) and {unable === 1 ? 'was' : 'were'} not counted.</p>}
        {skipped > 0 && <p className="relative text-[13px] text-muted mt-3">{skipped} round{skipped === 1 ? ' was' : 's were'} skipped{game.engine === 'speak' ? '' : ' and not counted'}.</p>}
        {unjudged > 0 && <p className="relative text-[13px] text-amber mt-3">{unjudged} round{unjudged === 1 ? ' was' : 's were'} not judged and not counted: your coach could not be reached.</p>}
      </motion.div>

      <motion.div variants={itemV} className="glass rounded-xl3 p-4" aria-live="polite">
        {save.state === 'saving' && <div className="flex items-center gap-3"><Skeleton className="w-11 h-11 !rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/2" /></div><span className="sr-only">Saving your score</span></div>}
        {save.state === 'later' && (
          <div className="flex items-start gap-3" role="status">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-amber/10 text-amber shrink-0"><CloudOff size={20} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-[15px]">Saved on this phone</div>
              <p className="text-[14px] text-muted leading-snug mt-0.5">{!online ? 'Your phone is offline.' : oldServer ? 'This server cannot save scores yet. Your internet is fine.' : 'Your score has not reached Bolo yet.'} The score is kept on this phone and sent again automatically. XP and medals are added then.</p>
              {onSendNow && <Chip className="mt-3" icon={<RefreshCw size={15} />} onClick={onSendNow}>Send now</Chip>}
            </div>
          </div>
        )}
        {save.state === 'rejected' && (
          <div className="flex items-start gap-3" role="alert">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-amber/10 text-amber shrink-0"><CloudOff size={20} /></div>
            <div><div className="font-display font-bold text-[15px]">Score not saved</div><p className="text-[14px] text-muted leading-snug mt-0.5">The server did not accept this result, so it was not saved and no XP was earned.</p></div>
          </div>
        )}
        {save.state === 'none' && (
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-full grid place-items-center bg-ink/5 text-muted shrink-0"><Minus size={20} /></div>
            <div><div className="font-display font-bold text-[15px]">{save.unjudged ? 'Not judged' : 'Nothing to save'}</div><p className="text-[14px] text-muted leading-snug mt-0.5">{save.unjudged ? 'Your coach could not be reached, so no round was judged. No score was sent and no XP was earned.' : save.unable ? 'The rounds could not be recorded or turned into text, so there was nothing to score. This is not a failed game: no score was sent and no XP was earned.' : 'No round was attempted, so no score was sent and no XP was earned.'}</p></div>
          </div>
        )}
        {save.state === 'saved' && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <IconBadge size={44}><Sparkles size={20} /></IconBadge>
              <div className="flex-1">
                <div className="text-[13px] text-muted">XP earned</div>
                <div className="font-display font-extrabold text-[32px] leading-none text-cyan tabular-nums">+<CountUp to={save.gained} /></div>
              </div>
              {save.gained === 0 && !save.refused && !save.xpCapped && <span className="text-[13px] text-muted max-w-[150px] text-right leading-snug">{correct === 0 ? 'XP comes from correct answers.' : save.again ? 'Already counted.' : 'No XP was added for this round.'}</span>}
            </div>
            {save.xpCapped && (
              <p role="status" className="text-[13px] text-amber leading-snug">
                {save.gained > 0
                  ? `Daily limit reached: you can earn up to ${DAILY_XP_CAP} XP a day, so this round added ${save.gained} of its ${save.due ?? save.gained} XP.`
                  : `Daily limit reached: you have already earned today's ${DAILY_XP_CAP} XP, so this round added none.`} Your score still counts in your stats. XP starts again tomorrow.
              </p>
            )}
            {save.again && save.gained === 0 && correct > 0 && !save.xpCapped && <p role="status" className="text-[13px] text-muted leading-snug">This result had already reached the server, so nothing new was added now. Your XP total is up to date.</p>}
            {save.medalCapped && <p role="status" className="text-[13px] text-amber leading-snug">No medal this time: up to {MEDALS_A_DAY} medals can be won in a day, and you have won them. This score would have been {medalTitle(save.medalCapped)}.</p>}
            {save.refused && <p role="alert" className="text-[13px] text-amber leading-snug">No XP was earned: this game could not be registered with the server when it started, so it does not count for XP or medals. Your answers are still in your stats.</p>}
            {save.medal && (
              <div className="flex items-center gap-3 rounded-xl2 bg-ink/5 hairline p-3">
                <motion.div initial={reduce ? { opacity: 0 } : { scale: 0, rotate: -40, opacity: 0 }} animate={reduce ? { opacity: 1 } : { scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.35 }}>
                  <MedalDisc id={save.medal} size={56} />
                </motion.div>
                <div><div className="font-display font-bold text-[16px]">{medalTitle(save.medal)} medal</div><div className="text-[13px] text-muted">Added to your collection.</div></div>
              </div>
            )}
            {!save.medal && total > 0 && total < 5 && pct >= 60 && <p className="text-[13px] text-muted leading-snug">Medals are given for games with five or more questions.</p>}
            {save.badges.length > 0 && (
              <div>
                <div className="text-[13px] text-muted mb-2 flex items-center gap-1.5"><Award size={14} />New badge{save.badges.length === 1 ? '' : 's'}</div>
                <div className="flex flex-wrap gap-2">{save.badges.map((id) => { const I = badgeIcon(id); return <Pill key={id} tone="accent" icon={<I size={14} />}>{badgeTitle(id)}</Pill>; })}</div>
              </div>
            )}
          </div>
        )}
      </motion.div>

      <motion.div variants={itemV}>
        <h2 className="font-display font-bold text-[16px] mt-3 mb-3">Review</h2>
        <ol className="space-y-2.5">
          {outcomes.map((o, i) => (
            <li key={i} className="glass rounded-xl2 p-4">
              <div className="flex items-start gap-3">
                <span className={`w-7 h-7 rounded-full grid place-items-center shrink-0 ${o.skipped || o.notJudged ? 'bg-ink/10 text-muted' : o.correct ? 'bg-mint/15 text-mint' : 'bg-rose/15 text-rose'}`} role="img" aria-label={o.notJudged ? 'Not judged' : o.skipped ? 'Skipped' : o.correct ? 'Correct' : 'Wrong'}>
                  {o.skipped || o.notJudged ? <Minus size={15} /> : o.correct ? <Check size={15} /> : <X size={15} />}
                </span>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="text-[15px] font-semibold leading-snug">{i + 1}. {o.q}</div>
                  {o.yours && !o.correct && <div className={`text-[14px] leading-snug ${o.notJudged ? 'text-ink/80' : 'text-rose'}`}><span className="text-muted">You: </span>{o.yours}</div>}
                  {o.yours && o.correct && o.score !== undefined && <div className="text-[14px] text-ink/80 leading-snug"><span className="text-muted">You: </span>{o.yours}</div>}
                  {o.answer && <div className="text-[14px] text-mint leading-snug"><span className="text-muted">{o.answerLabel ?? 'Answer'}: </span>{o.answer}</div>}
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
