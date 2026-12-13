// /journey/level/:n: one level. What it needs, its days, progress, what is left, the checkpoint, weak areas, revision, Continue learning.
// Everything shown comes from GET levels; a locked level shows only the lock line and a way back.
import { BookOpen, CheckCircle2, ChevronRight, Circle, Flag, MessageCircle, Play, RotateCcw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button, Card, Pill } from '@/components/ui';
import { learningApi, problemOf } from '@/lib/learning-api';
import { nextPath, levelPct, useLevels, type Level, type LevelDay, type LevelsAnswer } from '@/lib/learning/levels';
import { useLT } from '@/lib/learning/text';
import { haptic } from '@/lib/store';
import { LevelLocked, WeakChips } from './level-parts';
import { ErrorCard, Frame, Loading } from './parts';

const DAY_STATES = ['planned', 'in_progress', 'done', 'credited', 'missed', 'absorbed', 'merged'];

export default function LevelPage() {
  const l = useLT();
  const navigate = useNavigate();
  const n = Number(useParams().n);
  const lv = useLevels(l.lang);
  const x = lv.data?.levels.find((v) => v.n === n) ?? null;
  const back = () => navigate('/journey/roadmap', { replace: true });
  const go = (to: string) => { haptic(); navigate(to); };

  return (
    <Frame title={l('learning.lv.levelN', { n: Number.isInteger(n) ? n : '' })} back={back}
      footer={x && lv.data && x.status === 'current' && nextPath(lv.data, x.n) !== `/journey/level/${x.n}` ? <Button icon={<Play size={18} fill="currentColor" />} onClick={() => go(nextPath(lv.data!, x.n))} data-testid="level-continue">{l('learning.lv.continue')}</Button> : undefined}>
      {lv.state === 'loading' ? <Loading label={l('learning.lv.loading')} />
        : lv.state === 'error' ? <ErrorCard problem={lv.problem ?? 'other'} onRetry={lv.reload} />
        : !lv.data || !x ? <ErrorCard problem="notfound" extra={<Button variant="ghost" className="!w-auto" onClick={back}>{l('learning.common.back')}</Button>} />
        : x.status === 'locked' ? <LevelLocked />
        : <Body d={lv.data} x={x} go={go} reload={lv.reload} />}
    </Frame>
  );
}

function Body({ d, x, go, reload }: { d: LevelsAnswer; x: Level; go: (to: string) => void; reload: () => void }) {
  const l = useLT();
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState('');
  const passed = x.status === 'passed';
  const cp = x.checkpoint.status;
  const teach = async (seq: number) => {
    setBusy(true); setFail('');
    try { await learningApi.uncredit(d.enrollmentId, seq); reload(); }
    catch (e) { setFail(l(`learning.err.${problemOf(e)}` as 'learning.err.other')); setBusy(false); }
  };
  // the revision after a failed checkpoint: the server lists the words and names the block for the tutor talk
  const rev = x.revision ?? null;
  const talk = rev?.talk ?? null;
  const wordsLeft = !rev || rev.items.some((i) => !i.done);

  return (
    <div className="flex flex-col gap-sec pb-4" data-state="ready" data-testid="level-page" data-level={x.n} data-status={x.status}>
      <div>
        <div className="flex items-start justify-between gap-2">
          <h1 className="font-display font-extrabold text-[22px] leading-tight [html[lang=hi]_&]:leading-[1.4]">{x.title}</h1>
          <Pill tone={passed ? 'mint' : cp === 'revision' ? 'amber' : 'accent'}>{l(!passed && cp === 'revision' ? 'learning.lv.status.revision' : `learning.lv.status.${x.status}`)}</Pill>
        </div>
        <div className="flex items-center gap-3 mt-2" data-testid="level-progress">
          <Bar value={levelPct(x)} color="rgb(var(--mint))" className="flex-1" />
          <span className="text-[12.5px] font-bold text-muted tabular-nums whitespace-nowrap">{l('learning.lv.progress', x.progress)}</span>
        </div>
        {passed && <p className="text-[13px] text-muted mt-1.5">{x.checkpoint.best !== null ? l('learning.lv.score', { n: x.checkpoint.best }) : x.source === 'migrated' ? l('learning.lv.migrated') : ''}</p>}
      </div>

      {!passed && (
        <Card className="flex flex-col gap-1.5" data-testid="level-needs">
          <div className="font-display font-extrabold text-[15px]">{l('learning.lv.needTitle')}</div>
          <Need id="lessons" done={x.pending.lessons === 0} title={l('learning.lv.needLessons')} note={x.pending.lessons === 0 ? l('learning.lv.complete') : l('learning.lv.left', { n: x.pending.lessons })} />
          <Need id="speaking" done={x.pending.speaking === 0} title={l('learning.lv.needSpeaking')} note={x.pending.speaking === 0 ? l('learning.lv.complete') : l('learning.lv.left', { n: x.pending.speaking })} />
          <Need id="checkpoint" done={!x.pending.checkpoint} title={l('learning.lv.needCheckpoint', { n: d.passPct })} note={l(x.pending.checkpoint ? 'learning.lv.notPassedYet' : 'learning.lv.complete')} />
        </Card>
      )}

      {!passed && (
        <Card className="flex flex-col gap-2" data-testid="level-checkpoint" data-status={cp}>
          <div className="font-display font-extrabold text-[15px] flex items-center gap-2"><Flag size={16} className="text-amber" aria-hidden />{l('learning.lv.cpTitle')}</div>
          <p className="text-[14px] text-muted leading-snug">{l(`learning.lv.cp.${cp}`)}</p>
          {x.checkpoint.attempts > 0 && (
            <p className="text-[13px] font-bold text-muted">{l('learning.lv.attempts', { n: x.checkpoint.attempts })}{x.checkpoint.best !== null ? ` · ${l('learning.lv.best', { n: x.checkpoint.best })}` : ''}</p>
          )}
          {cp === 'ready' && <Button onClick={() => go(`/journey/level/${x.n}/checkpoint`)} data-testid="level-checkpoint-take">{l('learning.lv.cpTake')}</Button>}
          {cp === 'revision' && (
            <>
              {!!x.weak.length && <WeakChips weak={x.weak} />}
              {!!rev?.items.length && (
                <ul className="flex flex-col" data-testid="revision-items">
                  {rev.items.map((i) => <Need key={i.itemKey} id={i.itemKey} done={i.done} title={[i.text, i.meaning].filter(Boolean).join(' - ') || i.itemKey} note={i.done ? l('learning.lv.complete') : ''} />)}
                </ul>
              )}
              {talk && <Need id="talk" done={!!rev?.talkDone} title={l('learning.lv.tutorTalk')} note={l(rev?.talkDone ? 'learning.lv.complete' : 'learning.lv.notDoneYet')} />}
              <div className="flex gap-2">
                {wordsLeft && <Button variant="soft" className="flex-1 !px-3" icon={<RotateCcw size={16} />} onClick={() => go('/journey/revision')} data-testid="level-revise-words">{l('learning.lv.reviewWords')}</Button>}
                {talk && !rev?.talkDone && <Button variant="soft" className="flex-1 !px-3" icon={<MessageCircle size={16} />} onClick={() => go(`/journey/day/${talk.seq}/block/${talk.block}`)} data-testid="level-revise-talk">{l('learning.lv.tutorTalk')}</Button>}
              </div>
            </>
          )}
        </Card>
      )}

      {cp !== 'revision' && !!x.weak.length && (
        <Card className="flex flex-col gap-2"><div className="font-display font-extrabold text-[15px]">{l('learning.lv.weakTitle')}</div><WeakChips weak={x.weak} /></Card>
      )}

      <Card className="flex flex-col !py-2" data-testid="level-days">
        <div className="font-display font-extrabold text-[15px] py-1">{l('learning.lv.daysTitle')}</div>
        <div className="flex flex-col divide-y divide-ink/10">
          {x.days.map((day) => <DayLine key={day.seq} day={day} busy={busy} onOpen={() => go(`/journey/day/${day.seq}`)} onTeach={() => void teach(day.seq)} />)}
        </div>
      </Card>
      {fail && <p role="alert" className="text-[14px] text-rose">{fail}</p>}
      {x.unverifiedSpeech > 0 && <p className="text-[12.5px] text-muted leading-snug" data-testid="level-unverified">{l('learning.lv.unverified', { n: x.unverifiedSpeech })}</p>}
      {cp !== 'revision' && <Button variant="ghost" icon={<RotateCcw size={16} />} onClick={() => go('/journey/revision')} data-testid="level-revise">{l('learning.lv.revise')}</Button>}
    </div>
  );
}

function Need({ id, done, title, note }: { id: string; done: boolean; title: string; note: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 min-h-[32px]" data-need={id} data-done={done}>
      {done ? <CheckCircle2 size={18} className="text-mint shrink-0" aria-hidden /> : <Circle size={18} className="text-dim shrink-0" aria-hidden />}
      <span className="flex-1 min-w-0 text-[14px] font-semibold leading-snug">{title}</span>
      <span className={`text-[12.5px] font-bold text-right ${done ? 'text-mint' : 'text-muted'}`}>{note}</span>
    </div>
  );
}

function DayLine({ day, busy, onOpen, onTeach }: { day: LevelDay; busy: boolean; onOpen: () => void; onTeach: () => void }) {
  const l = useLT();
  const done = day.state === 'done' || (day.lessonsDone && day.speakingDone);
  const bits = [
    DAY_STATES.includes(day.state) ? l(`learning.road.state.${day.state}` as 'learning.road.state.planned') : day.state,
    day.lessonsDone && day.state !== 'done' ? l('learning.lv.lessonsDone') : '',
    day.speakingDone && day.state !== 'done' ? l('learning.lv.speakingDone') : '',
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-1" data-seq={day.seq} data-state={day.state}>
      <button onClick={onOpen} data-testid="level-day" className="flex-1 min-w-0 min-h-[52px] py-1.5 flex items-center gap-3 text-left active:bg-ink/[0.04]">
        <span aria-hidden className={`w-8 h-8 shrink-0 rounded-xl grid place-items-center ${done ? 'bg-mint/15 text-mint' : 'bg-cyan/10 text-cyan'}`}>{done ? <CheckCircle2 size={17} /> : <BookOpen size={16} />}</span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-extrabold text-[14px] leading-tight line-clamp-2 [html[lang=hi]_&]:leading-[1.5]">{l('learning.road.dayN', { n: day.dayNo ?? day.seq })}{day.title ? ` · ${day.title}` : ''}</span>
          <span className="block text-[12.5px] text-muted truncate">{bits.join(' · ')}</span>
        </span>
        {day.state !== 'credited' && <ChevronRight size={17} className="text-dim shrink-0" aria-hidden />}
      </button>
      {day.state === 'credited' && <button disabled={busy} onClick={onTeach} data-teach={day.seq} className="shrink-0 min-h-[44px] max-w-[120px] px-1 text-[12.5px] font-bold text-cyan text-right leading-tight">{l('learning.road.teachAnyway')}</button>}
    </div>
  );
}
