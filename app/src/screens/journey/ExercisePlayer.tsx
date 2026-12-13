// One practice question at a time (M7-B): choose the meaning, fill the gap, put the words in order, match pairs (MatchGame.tsx), say it, read aloud, listening question.
// The SERVER grades every answer; this screen only sends the choice (for matching: every pair the learner tried) and shows what comes back
// (correct or not yet, the answer, the explanation, the XP the server really credited). Feedback: green/red states with icons, Bolo's reaction, sound + buzz.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useMemo, useRef, useState } from 'react';
import { BoloReact, type BoloMood } from '@/components/engage/BoloReact';
import { FeedbackBar } from '@/components/engage/FeedbackBar';
import { LessonProgress } from '@/components/engage/LessonProgress';
import { pickLine, type LineKind } from '@/components/engage/lines';
import { playResult } from '@/components/engage/sfx';
import { useET } from '@/components/engage/text';
import { Button } from '@/components/ui';
import type { AnswerOut, ExerciseView, ItemView } from '@/lib/learning/day';
import { dayProblem } from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { Note, SpeakPad, SpeakerButton, pronBody, type Heard } from './day-parts';
import { gainedOf } from './engage-state';
import { MatchGame } from './MatchGame';
import { Option } from './parts';
import { RewardLine } from './reward-bits';

const CHOICE = ['mcq_meaning', 'gap_fill', 'listen_pick', 'listen_q'];
type Submit = (ex: ExerciseView, body: Record<string, unknown>) => Promise<AnswerOut>;
/** What the card needs from the player around it: the running streak of first-try rights, and a place to report the graded answer. */
interface Ctl { bump: (ok: boolean) => number; graded: (ex: ExerciseView, res: AnswerOut, shown: string) => void; line: (kind: LineKind) => string }
/** Called once per graded answer: the exercise, the server's answer and the right answer in words (when the server showed it). */
export type OnGraded = (ex: ExerciseView, res: AnswerOut, shown: string) => void;

export function ExercisePlayer({ exercises, lang, submit, onFinish, finishLabel, onGraded, items }: { exercises: ExerciseView[]; lang: string; submit: Submit; onFinish: () => void; finishLabel?: string; onGraded?: OnGraded; items?: ItemView[] }) {
  const l = useLT();
  const et = useET();
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [stats, setStats] = useState({ right: 0, scored: 0, xp: 0, answered: -1 });
  const [combo, setCombo] = useState(0);
  const comboRef = useRef(0);
  const lastLine = useRef<string | null>(null);
  const ex = exercises[i];
  const ctl: Ctl = {
    bump: (ok) => { comboRef.current = ok ? comboRef.current + 1 : 0; setCombo(comboRef.current); return comboRef.current; },
    graded: (e, res, shown) => {
      setStats((s) => ({ right: s.right + (res.correct === true ? 1 : 0), scored: s.scored + (res.correct === null ? 0 : 1), xp: s.xp + gainedOf(res.reward), answered: i }));
      onGraded?.(e, res, shown);
    },
    line: (kind) => { const t = pickLine(kind, et.lang, lastLine.current); lastLine.current = t; return t; },
  };
  if (!ex) return <Button onClick={onFinish} data-testid="ex-finish">{finishLabel ?? l('learning.dayx.ex.finish')}</Button>;
  return (
    <div className="flex flex-col gap-4">
      <div data-testid="ex-progress">
        <LessonProgress current={i + 1} total={exercises.length} done={i + (stats.answered === i ? 1 : 0)} accuracy={stats.scored > 0 ? (stats.right / stats.scored) * 100 : undefined} xp={stats.xp > 0 ? stats.xp : undefined} combo={combo} />
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={ex.id} data-exercise={ex.id} data-kind={ex.kind}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 36 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: -36 }} transition={{ duration: 0.1, ease: 'easeOut' }}>
          {ex.kind === 'match_pairs'
            ? <MatchGame ex={ex} lang={lang} submit={submit} ctl={ctl} items={items} last={i === exercises.length - 1} nextLabel={l('learning.dayx.ex.nextQ')} finishLabel={l('learning.dayx.ex.finish')}
                onNext={() => { if (i + 1 >= exercises.length) onFinish(); else setI(i + 1); }} />
            : <ExerciseCard ex={ex} lang={lang} submit={submit} ctl={ctl}
                last={i === exercises.length - 1}
                onNext={() => { if (i + 1 >= exercises.length) onFinish(); else setI(i + 1); }} />}
        </motion.div>
      </AnimatePresence>
      {stats.scored > 0 && <span className="sr-only">{l('learning.dayx.ex.right', { n: stats.right })}</span>}
    </div>
  );
}

function ExerciseCard({ ex, lang, submit, onNext, last, ctl }: { ex: ExerciseView; lang: string; submit: Submit; onNext: () => void; last: boolean; ctl: Ctl }) {
  const l = useLT();
  const et = useET();
  const [sending, setSending] = useState(false);
  const [fail, setFail] = useState<string>('');
  const [res, setRes] = useState<AnswerOut | null>(null);
  const [fx, setFx] = useState<{ mood: BoloMood; line: string }>({ mood: 'idle', line: '' });
  const [choice, setChoice] = useState<number | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const started = useMemo(() => Date.now(), []);
  const ms = () => Math.min(3600000, Date.now() - started);
  const sendingRef = useRef(false);

  const options = ex.options ?? [];
  const tokens = ex.tokens ?? [];
  const answerText = (): string => {
    if (!res || res.answer === undefined || res.answer === null) return '';
    if (Array.isArray(res.answer)) return res.answer.map((x) => tokens[x] ?? '').join(' ');
    return options[res.answer] ?? '';
  };
  const isSay = ex.kind === 'say_it' || ex.kind === 'read_aloud';

  const send = async (body: Record<string, unknown>) => {
    if (sendingRef.current) return;
    sendingRef.current = true; setSending(true); setFail('');
    try {
      const out = await submit(ex, { ...body, ms: ms() });
      setRes(out);
      // the right answer in words, for the review list
      const shown = Array.isArray(out.answer) ? out.answer.map((x) => tokens[x] ?? '').join(' ') : typeof out.answer === 'number' ? (options[out.answer] ?? '') : '';
      ctl.graded(ex, out, shown);
      const perfect = (out.reward?.bonus?.perfect ?? 0) > 0;
      if (out.correct === true) {
        const n = ctl.bump(true); const combo = n > 0 && n % 3 === 0;
        playResult(combo ? 'combo' : 'right');
        setFx(combo ? { mood: 'excited', line: ctl.line('combo') } : perfect ? { mood: 'happy', line: ctl.line('perfect') } : { mood: 'happy', line: ctl.line('right') });
      } else if (out.correct === false) {
        ctl.bump(false); playResult('wrong');
        setFx({ mood: 'supportive', line: '' });
      }
    } catch (e) { setFail(dayProblem(e) === 'daily' ? 'daily' : 'fail'); }
    finally { sendingRef.current = false; setSending(false); }
  };

  const tone = res ? (res.correct === true ? 'mint' : res.correct === false ? 'rose' : 'neutral') : 'neutral';
  const title = !res ? '' : res.correct === true ? et('engage.feedback.right') : res.correct === false ? (isSay ? l('learning.dayx.ex.sayTry') : et('engage.feedback.wrong')) : l('learning.dayx.ex.noScore');
  const optionState = (k: number): 'idle' | 'right' | 'wrong' => {
    if (!res || res.correct === null) return 'idle';
    if (res.correct === true) return choice === k ? 'right' : 'idle';
    if (choice === k) return 'wrong';
    return typeof res.answer === 'number' && res.answer === k ? 'right' : 'idle';
  };

  return (
    <div className="flex flex-col gap-4">
      {ex.prompt && <h2 className="font-display font-extrabold text-[20px] leading-snug [html[lang=hi]_&]:leading-[1.5]" data-testid="ex-prompt">{ex.prompt}</h2>}
      {ex.stem && <p className="glass rounded-[20px] p-4 text-[18px] font-display font-bold leading-snug" data-testid="ex-stem">{ex.stem}</p>}

      {CHOICE.includes(ex.kind) && (
        <>
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label={l('learning.assess.chooseOne')}>
            {options.map((o, k) => <Option key={`${ex.id}-${k}`} testId={`opt-${k}`} selected={choice === k} state={optionState(k)} onClick={() => { if (res) return; haptic(); setChoice(k); }} title={o} />)}
          </div>
          {!res && <Button disabled={choice === null || sending} onClick={() => choice !== null && void send({ exerciseId: ex.id, choice })} data-testid="ex-check">{l('learning.dayx.ex.check')}</Button>}
        </>
      )}

      {!res && ex.kind === 'order_words' && (
        <>
          <p className="text-[14px] text-muted">{l('learning.dayx.ex.order')}</p>
          <div className="min-h-[56px] glass rounded-[20px] p-3 flex flex-wrap gap-2" data-testid="order-line" aria-live="polite">
            {order.map((t, k) => <button key={`${t}-${k}`} onClick={() => setOrder(order.filter((_, j) => j !== k))} className="min-h-[44px] px-3 rounded-full bg-cyan/15 text-cyan font-bold">{tokens[t]}</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            {tokens.map((t, k) => (order.includes(k) ? null : <button key={`${t}-${k}`} data-testid={`tok-${k}`} onClick={() => { haptic(); setOrder([...order, k]); }} className="min-h-[44px] px-3 rounded-full glass font-bold">{t}</button>))}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" className="!w-auto" onClick={() => setOrder([])} disabled={!order.length}>{l('learning.dayx.ex.clear')}</Button>
            <Button className="flex-1" disabled={order.length !== tokens.length || sending} onClick={() => void send({ exerciseId: ex.id, order })} data-testid="ex-check">{l('learning.dayx.ex.check')}</Button>
          </div>
        </>
      )}

      {!res && isSay && (
        <>
          {(ex.target || ex.stem) && (
            <div className="glass rounded-[22px] p-4 flex items-center gap-3" data-testid="say-target">
              <p className="flex-1 min-w-0 font-display font-extrabold text-[21px] leading-snug">{ex.target ?? ex.stem}</p>
              <SpeakerButton text={ex.target ?? ex.stem ?? ''} lang={lang} />
            </div>
          )}
          <SpeakPad lang={lang} target={ex.target ?? ''} maxMs={20000} busy={sending} onUse={(h: Heard) => void send({ exerciseId: ex.id, pron: pronBody(h.pron) })} />
          <button disabled={sending} onClick={() => void send({ exerciseId: ex.id })} className="min-h-[44px] px-3 text-[14px] font-bold text-muted self-center" data-testid="ex-skip">{l('learning.dayx.ex.skipSay')}</button>
        </>
      )}

      {sending && <p role="status" className="text-[14px] text-muted text-center">{l('learning.assess.sending')}</p>}
      {fail === 'daily' && <Note tone="warn" role="alert" testId="ex-daily">{l('learning.dayx.err.daily')}</Note>}
      {fail === 'fail' && <Note tone="warn" role="alert" testId="send-fail">{l('learning.assess.sendFail')}</Note>}

      {res && (
        <FeedbackBar tone={tone} title={title}
          bolo={res.correct !== null ? <BoloReact mood={fx.mood} line={fx.line} size={44} /> : undefined}
          action={<Button onClick={() => onNext()} data-testid="ex-next">{last ? l('learning.dayx.ex.finish') : l('learning.dayx.ex.nextQ')}</Button>}>
          <div data-testid="feedback" data-correct={String(res.correct)}>
            {res.correct === false && answerText() && <p className="text-[15px] font-bold" data-testid="shown-answer">{l('learning.dayx.ex.theAnswer', { text: answerText() })}</p>}
            {res.explain && <p className="text-[14px] text-ink/85 mt-1.5 leading-snug">{res.explain}</p>}
            <RewardLine reward={res.reward} />
          </div>
        </FeedbackBar>
      )}
    </div>
  );
}
