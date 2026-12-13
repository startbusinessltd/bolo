// /journey/day/:seq/block/:key: runs ONE block of today's lesson: warm-up (revision words), vocabulary, grammar, listening, speaking, role-play, wrap-up.
// The server serves the content (never the answers), grades every answer and marks the block. States: loading, error, not open, running, saving,
// result (honest: marked / not marked / marking could not finish), AI resting, daily limit reached, microphone off or noisy (type instead).
import { CheckCircle2, ChevronRight, Eye, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button } from '@/components/ui';
import { LearningError, newRequestId } from '@/lib/learning-api';
import {
  blockRequestId, dayApi, dayProblem, useWhere, type BlockContentView, type BlockDoneOut, type BlockStarted, type ExerciseView, type ItemView, type PatternView, type ScriptView,
} from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import { newCard, review as srsReview, type Grade } from '@/lib/srs';
import { speak, stopSpeaking } from '@/lib/voice';
import { BoloReact } from '@/components/engage/BoloReact';
import { pickLine } from '@/components/engage/lines';
import { useET } from '@/components/engage/text';
import { ExercisePlayer, type OnGraded } from './ExercisePlayer';
import { readTrack, trackAnswer } from './engage-state';
import { LevelLocked } from './level-parts';
import { RewardLine } from './reward-bits';
import { Note, SpeakerButton, StrengthChip } from './day-parts';
import { ErrorCard, Frame, Loading } from './parts';
import { TutorChat } from './TutorChat';

const BLOCKS = ['warmup', 'vocab', 'speaking', 'listening', 'grammar', 'roleplay', 'wrapup', 'ext'];

export default function BlockRunner() {
  const l = useLT();
  const navigate = useNavigate();
  const { seq: seqP, key = '' } = useParams();
  const seq = Number(seqP);
  const w = useWhere();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'closed' | 'saving' | 'result'>('loading');
  const [problem, setProblem] = useState<ReturnType<typeof dayProblem>>('other');
  const [data, setData] = useState<BlockStarted | null>(null);
  const [result, setResult] = useState<BlockDoneOut | null>(null);
  const [saveFail, setSaveFail] = useState(false);
  const [tries, setTries] = useState(0);
  const t0 = useRef(Date.now());
  const doneId = useRef(newRequestId());
  const last = useRef<{ metrics: Record<string, unknown>; rubricTexts: { promptId: string; text: string }[] } | null>(null);
  const id = w.where?.enrollment.id ?? 0;
  const lang = w.where?.lang ?? 'en';
  const valid = Number.isInteger(seq) && seq > 0 && BLOCKS.includes(key);

  useEffect(() => {
    if (!w.where || !valid) return;
    let on = true;
    setPhase('loading'); t0.current = Date.now();
    dayApi.startBlock(id, seq, key, blockRequestId(id, seq, key, newRequestId)).then(
      (d) => { if (on) { setData(d); setPhase('ready'); } },
      (e) => {
        if (!on) return;
        if (e instanceof LearningError && e.code === 'BLOCK_STARTED_ALREADY' && (e.extra as unknown as BlockStarted).content) { setData(e.extra as unknown as BlockStarted); setPhase('ready'); return; }
        if (e instanceof LearningError && e.code === 'BLOCK_NOT_OPEN') { setPhase('closed'); return; }
        setProblem(dayProblem(e)); setPhase('error');
      });
    return () => { on = false; };
  }, [w.where?.enrollment.id, seq, key, tries]);   // eslint-disable-line react-hooks/exhaustive-deps

  const back = () => { stopSpeaking(); navigate(`/journey/day/${seq}`, { replace: true }); };
  // what the server credited for each answer is added up for the block result and the day screen (only the server's numbers)
  const onGraded: OnGraded = (ex, res, shown) => trackAnswer(id, seq, key, ex.id, res, res.correct === false && shown ? { prompt: [ex.prompt, ex.stem].filter(Boolean).join(' - ') || (ex.kind === 'match_pairs' ? l('learning.dayx.ex.pairs') : ''), answer: shown } : undefined);

  const complete = async (metrics: Record<string, unknown>, rubricTexts: { promptId: string; text: string }[] = [], fresh = false) => {
    last.current = { metrics, rubricTexts };
    if (fresh) doneId.current = newRequestId();
    setPhase('saving'); setSaveFail(false);
    try {
      const r = await dayApi.complete(id, seq, key, { clientRequestId: doneId.current, metrics: { ...metrics, actualSec: Math.min(7200, Math.round((Date.now() - t0.current) / 1000)) }, ...(rubricTexts.length ? { rubricTexts } : {}) });
      setResult(r); setPhase('result');
    } catch (e) { setSaveFail(true); setProblem(dayProblem(e)); setPhase('result'); }
  };

  let body;
  if (!valid) body = <ErrorCard problem="notfound" />;
  else if (w.loading) body = <Loading label={l('learning.dayx.blk.opening')} />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (!w.where && !w.none) body = <Loading />;
  else if (w.none) body = <Note testId="no-path">{l('learning.dayx.noPath')}<Button className="mt-3" onClick={() => navigate('/journey', { replace: true })}>{l('learning.common.back')}</Button></Note>;
  else if (phase === 'loading') body = <Loading label={l('learning.dayx.blk.opening')} />;
  else if (phase === 'error' && problem === 'levellocked') body = <LevelLocked />;
  else if (phase === 'error') body = <ErrorCard problem={problem === 'daily' ? 'rate' : (problem as 'other')} onRetry={() => setTries((n) => n + 1)} extra={<Button variant="ghost" className="!w-auto" onClick={back}>{l('learning.dayx.blk.backDay')}</Button>} />;
  else if (phase === 'closed') body = <div data-state="closed"><Note testId="block-closed">{l('learning.dayx.blk.notOpen')}<Button className="mt-3" onClick={back}>{l('learning.dayx.blk.backDay')}</Button></Note></div>;
  else if (phase === 'saving') body = <Loading label={l('learning.dayx.blk.saving')} />;
  else if (phase === 'result') {
    body = saveFail || !result ? (
      <div data-state="save-fail">
        <ErrorCard problem={problem === 'daily' ? 'rate' : (problem as 'other')} onRetry={() => last.current && void complete(last.current.metrics, last.current.rubricTexts)} extra={<p className="text-[14px] text-muted">{l('learning.dayx.blk.saveFail')}</p>} />
      </div>
    ) : <ResultView result={result} xp={readTrack(id, seq).blocks[key] ?? 0} onRetry={() => last.current && void complete(last.current.metrics, last.current.rubricTexts, true)} onBack={back} />;
  } else if (data) {
    const c = data.content;
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="running" data-block={key}>
        <p className="text-[14px] text-muted">{l(`learning.dayx.blk.hint.${key}` as 'learning.dayx.blk.hint.vocab')}</p>
        {key === 'warmup' && <WarmupView items={c.items ?? []} lang={lang} onDone={(review) => void complete({ review })} />}
        {key === 'vocab' && <StudyView block="vocab" c={c} lang={lang} onGraded={onGraded} submit={(ex, b) => dayApi.answer(id, seq, key, { ...b, clientRequestId: newRequestId() })} onDone={() => void complete({})} />}
        {key === 'grammar' && <StudyView block="grammar" c={c} lang={lang} onGraded={onGraded} submit={(ex, b) => dayApi.answer(id, seq, key, { ...b, clientRequestId: newRequestId() })} onDone={() => void complete({})} />}
        {key === 'listening' && <ListeningView c={c} lang={lang} onGraded={onGraded} submit={(b) => dayApi.answer(id, seq, key, { ...b, clientRequestId: newRequestId() })} onDone={(listening) => void complete({ listening })} />}
        {(key === 'speaking' || key === 'roleplay' || key === 'ext') && (
          <TutorChat enrollmentId={id} seq={seq} blockKey={key as 'speaking'} content={c} lang={lang} onFinish={(r) => void complete({}, r.texts)} />
        )}
        {key === 'wrapup' && <WrapView c={c} onDone={() => void complete({})} />}
      </div>
    );
  } else body = <Loading />;

  return (
    <Frame title={valid ? l(`learning.block.${key}` as 'learning.block.vocab') : l('learning.day.title')} back={back}>
      {body}
    </Frame>
  );
}

// ------------------------------------------------------------------ result
function ResultView({ result, xp, onRetry, onBack }: { result: BlockDoneOut; xp: number; onRetry: () => void; onBack: () => void }) {
  const l = useLT();
  const et = useET();
  const line = useMemo(() => pickLine('done', et.lang), [et.lang]);
  const st = result.block.scoreState;
  const obs = Object.entries(result.observations ?? {});
  return (
    <div className="flex flex-col gap-sec pb-4" data-state="result" data-score-state={st}>
      <div className="flex items-center gap-3"><CheckCircle2 size={30} className="text-mint" aria-hidden /><h1 className="font-display font-extrabold text-[22px]">{l('learning.dayx.blk.doneTitle')}</h1></div>
      <div data-testid="block-bolo"><BoloReact mood="proud" line={line} /></div>
      {xp > 0 && <RewardLine reward={{ gained: xp, capped: false, badges: [] }} testId="block-xp" />}
      {st === 'ok' && !!obs.length && (
        <div className="glass rounded-[22px] p-card flex flex-col gap-2.5" data-testid="observations">
          <div className="text-[13px] font-bold text-muted">{l('learning.dayx.blk.marked')}</div>
          {obs.map(([skill, o]) => (
            <div key={skill} className="flex items-center justify-between gap-2"><span className="text-[15px] font-semibold">{l(`learning.skill.${skill}` as 'learning.skill.speaking')}</span><StrengthChip value={o.score} /></div>
          ))}
          <p className="text-[12.5px] text-muted">{l('learning.dayx.sum.estimateNote')}</p>
        </div>
      )}
      {st === 'none' && <Note testId="not-marked">{l('learning.dayx.blk.notMarked')}</Note>}
      {(st === 'partial' || result.retryRubric) && (
        <Note tone="warn" title={l('learning.block.retryRubric')} testId="partial">
          {result.rubricBlocked ? l('learning.dayx.blk.markLimit') : l('learning.dayx.blk.partialBody')}
          {!result.rubricBlocked && <Button variant="soft" className="mt-2" onClick={onRetry}>{l('learning.common.retry')}</Button>}
        </Note>
      )}
      {result.dayCompletable && <Note tone="good" testId="day-ready">{l('learning.dayx.blk.dayReady')}</Note>}
      <Button onClick={onBack} data-testid="back-day">{l('learning.dayx.blk.backDay')}</Button>
    </div>
  );
}

// ------------------------------------------------------------------ warm-up: recall revision words, then say how it went (the grade feeds the revision plan)
function WarmupView({ items, lang, onDone }: { items: ItemView[]; lang: string; onDone: (review: { itemKey: string; grade: number; card: unknown }[]) => void }) {
  const l = useLT();
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const grades = useRef<{ itemKey: string; grade: number; card: unknown }[]>([]);
  if (!items.length) {
    return (
      <>
        <Note testId="warm-empty">{l('learning.dayx.warm.empty')}</Note>
        <Button onClick={() => onDone([])} data-testid="warm-finish">{l('learning.dayx.ex.finish')}</Button>
      </>
    );
  }
  const it = items[i];
  const grade = (g: Grade) => {
    grades.current.push({ itemKey: it.itemKey, grade: g, card: srsReview(newCard(), g) });
    setShown(false);
    if (i + 1 >= items.length) onDone(grades.current); else setI(i + 1);
  };
  return (
    <div className="flex flex-col gap-sec" data-warm={i}>
      <div>
        <div className="text-[13px] font-bold text-muted mb-1.5" data-testid="card-count">{l('learning.dayx.card.count', { n: i + 1, total: items.length })}</div>
        <Bar value={(i / items.length) * 100} color="rgb(var(--amber))" />
      </div>
      <div className="glass rounded-[24px] p-card flex flex-col gap-3 min-h-[140px]" data-testid="warm-card">
        <div className="text-[13px] font-bold text-muted">{l('learning.dayx.warm.askMeaning')}</div>
        <p className="font-display font-extrabold text-[26px] leading-snug [html[lang=hi]_&]:leading-[1.5]" data-testid="warm-meaning">{it.meaning ?? it.gloss ?? ''}</p>
        {shown && (
          <div className="flex items-center gap-3 border-t border-ink/10 pt-3">
            <p className="flex-1 font-display font-extrabold text-[24px]" data-testid="warm-word">{it.text}</p>
            <SpeakerButton text={it.text} lang={lang} />
          </div>
        )}
      </div>
      {!shown ? (
        <Button icon={<Eye size={18} />} onClick={() => setShown(true)} data-testid="show-word">{l('learning.dayx.warm.show')}</Button>
      ) : (
        <div>
          <p className="text-[14px] text-muted mb-2">{l('learning.dayx.grade.ask')}</p>
          <div className="grid grid-cols-2 gap-2.5">
            {([1, 2, 3, 4] as Grade[]).map((g) => <Button key={g} variant={g === 3 ? 'primary' : 'soft'} onClick={() => grade(g)} data-testid={`grade-${g}`}>{l(`learning.dayx.grade.${g}` as 'learning.dayx.grade.1')}</Button>)}
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ vocabulary and grammar: look at the words / the pattern, then practise
function StudyView({ block, c, lang, submit, onDone, onGraded }: { block: 'vocab' | 'grammar'; c: BlockContentView; lang: string; onGraded: OnGraded; submit: (ex: ExerciseView, b: Record<string, unknown>) => ReturnType<typeof dayApi.answer>; onDone: () => void }) {
  const l = useLT();
  const cards = useMemo(() => [...(c.revision ?? []).map((x) => ({ it: x, rev: true })), ...(c.items ?? []).map((x) => ({ it: x, rev: false }))], [c]);
  const patterns = c.patterns ?? [];
  const [phase, setPhase] = useState<'cards' | 'patterns' | 'practice'>(block === 'vocab' && cards.length ? 'cards' : patterns.length ? 'patterns' : 'practice');
  const [i, setI] = useState(0);
  const [p, setP] = useState(0);
  const exs = c.exercises ?? [];
  const toPractice = () => (exs.length ? setPhase('practice') : onDone());
  const afterCards = () => (patterns.length ? setPhase('patterns') : toPractice());
  if (phase === 'cards') {
    const { it, rev } = cards[i];
    return (
      <div className="flex flex-col gap-sec" data-phase="cards">
        <div>
          <div className="text-[13px] font-bold text-muted mb-1.5" data-testid="card-count">{l('learning.dayx.card.count', { n: i + 1, total: cards.length })}</div>
          <Bar value={(i / cards.length) * 100} color="rgb(var(--amber))" />
        </div>
        <div className="glass rounded-[24px] p-card flex flex-col gap-3" data-testid="word-card">
          {rev && <span className="self-start px-2.5 py-0.5 rounded-full bg-amber/15 text-amber text-[12px] font-extrabold">{l('learning.dayx.card.revision')}</span>}
          <div className="flex items-center gap-3">
            <p className="flex-1 min-w-0 font-display font-extrabold text-[28px] leading-tight" data-testid="word-text">{it.text}</p>
            <SpeakerButton text={it.text} lang={lang} label={l('learning.dayx.card.listen')} />
          </div>
          {it.meaning && <p className="text-[18px] font-semibold text-cyan [html[lang=hi]_&]:leading-[1.5]" data-testid="word-meaning">{it.meaning}</p>}
          {it.example && (
            <div className="border-t border-ink/10 pt-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-[12.5px] font-bold text-muted">{l('learning.dayx.card.example')}</div>
                <p className="text-[16px] leading-snug">{it.example.text}</p>
                {it.example.meaning && <p className="text-[14px] text-muted leading-snug [html[lang=hi]_&]:leading-[1.5]">{it.example.meaning}</p>}
              </div>
              <SpeakerButton text={it.example.text} lang={lang} label={l('learning.dayx.card.listen')} testId="speak-example" />
            </div>
          )}
        </div>
        <Button icon={<ChevronRight size={18} />} onClick={() => (i + 1 >= cards.length ? afterCards() : setI(i + 1))} data-testid="card-next">{i + 1 >= cards.length ? l('learning.dayx.card.practice') : l('learning.dayx.card.next')}</Button>
      </div>
    );
  }
  if (phase === 'patterns') {
    const pt: PatternView = patterns[p];
    return (
      <div className="flex flex-col gap-sec" data-phase="patterns">
        <div className="glass rounded-[24px] p-card flex flex-col gap-3" data-testid="pattern-card">
          {pt.title && <h2 className="font-display font-extrabold text-[20px]">{pt.title}</h2>}
          <p className="rounded-2xl bg-cyan/10 text-cyan font-display font-extrabold text-[18px] px-3 py-2" data-testid="pattern-formula">{pt.formula}</p>
          {pt.explain && <p className="text-[15px] leading-snug [html[lang=hi]_&]:leading-[1.5]">{pt.explain}</p>}
          {pt.examples.map((x) => (
            <div key={x.text} className="flex items-start gap-3"><div className="flex-1 min-w-0"><p className="text-[16px] font-semibold">{x.text}</p>{x.meaning && <p className="text-[14px] text-muted">{x.meaning}</p>}</div><SpeakerButton text={x.text} lang={lang} testId="speak-pattern" /></div>
          ))}
        </div>
        <Button onClick={() => (p + 1 >= patterns.length ? toPractice() : setP(p + 1))} data-testid="pattern-next">{p + 1 >= patterns.length ? l('learning.dayx.card.practice') : l('learning.dayx.card.next')}</Button>
      </div>
    );
  }
  return exs.length
    ? <ExercisePlayer exercises={exs} lang={lang} submit={submit} onGraded={onGraded} onFinish={onDone} finishLabel={l('learning.dayx.ex.finish')} />
    : <><Note testId="no-exercises">{l('learning.dayx.ex.none')}</Note><Button onClick={onDone} data-testid="ex-finish">{l('learning.dayx.ex.finish')}</Button></>;
}

// ------------------------------------------------------------------ listening: play the clip (replays and the text are counted gently), then the questions
function ListeningView({ c, lang, submit, onDone, onGraded }: { c: BlockContentView; lang: string; onGraded: OnGraded; submit: (b: Record<string, unknown>) => ReturnType<typeof dayApi.answer>; onDone: (listening: { questionId: string; replays: number; transcriptOpened: boolean }[]) => void }) {
  const l = useLT();
  const scripts = c.scripts ?? [];
  const [n, setN] = useState(0);
  const collected = useRef<{ questionId: string; replays: number; transcriptOpened: boolean }[]>([]);
  if (!scripts.length) return <><Note testId="no-script">{l('learning.dayx.listen.none')}</Note><Button onClick={() => onDone([])} data-testid="ex-finish">{l('learning.dayx.ex.finish')}</Button></>;
  return (
    <ScriptCard key={scripts[n].id} s={scripts[n]} lang={lang} onGraded={onGraded} slowFirst={!!c.slowFirst} showAfterFirst={!!c.transcriptAfterFirst} submit={submit}
      onQuestion={(q) => collected.current.push(q)}
      onDone={() => { if (n + 1 >= scripts.length) onDone(collected.current); else setN(n + 1); }} />
  );
}

function ScriptCard({ s, lang, slowFirst, showAfterFirst, submit, onQuestion, onDone, onGraded }: {
  s: ScriptView; lang: string; onGraded: OnGraded; slowFirst: boolean; showAfterFirst: boolean; submit: (b: Record<string, unknown>) => ReturnType<typeof dayApi.answer>;
  onQuestion: (q: { questionId: string; replays: number; transcriptOpened: boolean }) => void; onDone: () => void;
}) {
  const l = useLT();
  const [plays, setPlays] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [noAudio, setNoAudio] = useState(false);
  const [text, setText] = useState(false);
  const [opened, setOpened] = useState(false);
  const speed = useRef<'slow' | 'normal'>('normal');
  const seqRef = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSpeaking(); }; }, []);
  const play = async (slow: boolean) => {
    if (playing) return;
    const my = ++seqRef.current; setPlaying(true); setNoAudio(false); speed.current = slow ? 'slow' : 'normal';
    let ok = true;
    for (const line of s.script) { if (my !== seqRef.current || !alive.current) return; ok = (await speak(line.text, { lang, rate: slow ? 0.78 : 1 })) && ok; }
    if (!alive.current) return;
    setPlaying(false); setPlays((p) => p + 1);
    if (!ok) { setNoAudio(true); setText(true); setOpened(true); }
    else if (showAfterFirst && plays === 0) { setText(true); setOpened(true); }
  };
  const ready = plays > 0 || noAudio;
  return (
    <div className="flex flex-col gap-sec" data-script={s.id}>
      <div className="glass rounded-[22px] p-card flex flex-col gap-3 items-center" data-testid="player">
        {s.title && <div className="font-display font-extrabold text-[17px] self-start">{s.title}</div>}
        {slowFirst && plays === 0 && <p className="text-[13px] text-muted self-start" data-testid="slow-first">{l('learning.dayx.listen.slowFirst')}</p>}
        <div className="flex gap-2 w-full">
          <Button icon={<Volume2 size={18} />} className="flex-1" disabled={playing} onClick={() => void play(slowFirst && plays === 0)} data-testid="play">{plays === 0 ? l('learning.assess.listen') : l('learning.block.replay', { n: plays })}</Button>
          <Button variant="soft" className="!w-auto" disabled={playing} onClick={() => void play(true)} data-testid="play-slow">{l('learning.dayx.listen.slow')}</Button>
        </div>
        {noAudio && <p className="text-[13px] text-amber self-start" data-testid="no-audio">{l('learning.dayx.listen.noAudio')}</p>}
        <button onClick={() => { setText((v) => !v); setOpened(true); }} className="min-h-[44px] px-3 text-[14px] font-bold text-cyan self-start" data-testid="toggle-text">{text ? l('learning.dayx.listen.hideText') : l('learning.block.transcript')}</button>
        {text && <div className="self-start text-[15px] leading-snug flex flex-col gap-1" data-testid="transcript">{s.script.map((x, k) => <p key={k}><b>{x.speaker}:</b> {x.text}</p>)}</div>}
        <p className="text-[12.5px] text-muted self-start">{l('learning.dayx.listen.note')}</p>
      </div>
      {ready && !!s.questions.length && (
        <ExercisePlayer exercises={s.questions} lang={lang} onFinish={onDone} onGraded={onGraded}
          submit={(ex, b) => { onQuestion({ questionId: ex.id, replays: Math.max(0, plays - 1), transcriptOpened: opened }); return submit({ ...b, replays: Math.max(0, plays - 1), transcriptOpened: opened, speed: speed.current }); }} />
      )}
      {ready && !s.questions.length && <Button onClick={onDone} data-testid="ex-finish">{l('learning.dayx.ex.finish')}</Button>}
      {!ready && <p className="text-[14px] text-muted text-center">{l('learning.dayx.listen.playFirst')}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ wrap-up
function WrapView({ c, onDone }: { c: BlockContentView; onDone: () => void }) {
  const l = useLT();
  return (
    <div className="flex flex-col gap-sec">
      <p className="text-[15px] leading-snug">{l('learning.dayx.wrap.body')}</p>
      {c.homework?.task && (
        <div className="glass rounded-[22px] p-card" data-testid="homework">
          <div className="font-display font-extrabold text-[15px]">{l('learning.day.homework')}</div>
          <p className="text-[15px] mt-1 leading-snug">{c.homework.task}</p>
          {c.homework.extensionTask && <p className="text-[14px] text-muted mt-1.5">{c.homework.extensionTask}</p>}
        </div>
      )}
      {c.tomorrow?.title && <p className="text-[15px] font-semibold" data-testid="tomorrow">{l('learning.day.tomorrow', { title: c.tomorrow.title })}</p>}
      <Button onClick={onDone} data-testid="wrap-finish">{l('learning.dayx.wrap.finish')}</Button>
    </div>
  );
}
