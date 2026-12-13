// /learn/:lessonId — FEAT-021 M5, the beginner lesson player (docs/features/FEAT-021-beginner-path.md, sections 2-4).
// Loads the lesson (course/loader.ts), plays its steps (parts/LessonSteps.tsx) with no hearts (a wrong answer shows the
// right one and the item comes back later), then saves: stars + time (completeLesson, markActive), the new words into the
// word cards, and XP through a game ticket ('l0-<lessonId>', kept in the outbox when offline, exactly like Quiz).
// Honest states: a lesson that did not load says so in the learner's language name (never English content instead),
// and an older server says it needs an update.
// FEAT-021 M8: the reserved id 'review-mistakes' plays "Fix my mistakes": only the learner's own missed items (newest
// first, at most REVIEW_MAX), from their own lessons. An item got right there is cleared (clearMiss); nothing is lost for
// a wrong one, there are no stars, no XP and no hearts. A finished replay never lowers a lesson's stars (completeLesson
// keeps the best); the finish screen says so when this run was lower.
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, CloudOff, PartyPopper, RotateCcw, ServerCog, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, Button, IconButton, Pill, Screen, Sheet, Skeleton } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { api } from '@/lib/api';
import { companionById } from '@/lib/data';
import { useLangName } from '@/lib/dataText';
import { useUiLang } from '@/lib/i18n';
import { onOwedSettled, owe, settle, type Settled } from '@/lib/owed';
import { dueFixes, dueMisses, useStore, voiceOf, type FixCard } from '@/lib/store';
import { audioCtx, stopListening, stopSpeaking } from '@/lib/voice';
import { getLesson, lessonOf, type LoadResult } from '@/lib/course/loader';
import { feedback, POP, praise } from '@/lib/course/feedback';
import { localeGroup } from './parts/localeGroup';
import { REVIEW_ID, REVIEW_MAX } from './parts/PathParts';
import { BuildStep, PickStep, RecapStep, SayStep, buildSteps, fmt, meaningOf, praiseLang, recapItem, reviewSteps, type LessonCtx, type NoSpeech, type RecapItem, starsFor, type Step, type StepResult, type Strings } from './parts/LessonSteps';

// UI strings live in src/locales (lesson.*), in the app language (= the learner's explain language when it is en or hi).

type Stage = 'loading' | 'failed' | 'old' | 'missing' | 'empty' | 'playing' | 'done';
type OkLoad = Extract<LoadResult, { status: 'ok' }>;
type Xp = { state: 'saving' } | { state: 'saved'; gained: number } | { state: 'later' } | { state: 'none' };
/** A wrong item comes back at most this many more times in one lesson. */
const MAX_RETRIES = 2;
/** FEAT-022: corrected sentences practised in one "Fix my mistakes" round (newest due first). */
const FIX_ROUND = 5;

export default function Lesson() {
  const { lessonId = '' } = useParams();
  const navigate = useNavigate();
  const ui = useUiLang();
  const S = useMemo(() => localeGroup(ui, 'lesson'), [ui]);
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const reduce = useReducedMotion();
  const language = useLangName()(learnLang);
  const voice = voiceOf(companionById('kai'));   // Kai guides every lesson (the learner's chosen tutor voice, if any)
  const review = lessonId === REVIEW_ID;

  const [stage, setStage] = useState<Stage>('loading');
  const [load, setLoad] = useState<OkLoad | null>(null);
  /** every lesson this run plays from, by lesson id (one, or several in "Fix my mistakes") */
  const [loads, setLoads] = useState<Record<string, OkLoad>>({});
  /** "Fix my mistakes": the missed items being practised */
  const [items, setItems] = useState<{ l: string; i: string }[]>([]);
  /** FEAT-022: the corrected sentences from talks being practised in this round */
  const [fixItems, setFixItems] = useState<FixCard[]>([]);
  const [fix, setFix] = useState({ fixed: 0, total: 0, left: 0 });
  const [reason, setReason] = useState('');
  const [queue, setQueue] = useState<Step[]>([]);
  const [pos, setPos] = useState(0);
  const [noSpeech, setNoSpeech] = useState<NoSpeech | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [xp, setXp] = useState<Xp>({ state: 'saving' });
  const [result, setResult] = useState({ stars: 0, perfect: false, words: 0, best: 0 });
  const [answers, setAnswers] = useState(0);
  const [tryN, setTryN] = useState(0);

  // run state that must not wait for a render: the double-tap guards, misses, the ticket and the start time
  const r = useRef({ alive: true, load: 0, runId: '', finished: false, missed: new Set<string>(), firstWrong: new Set<string>(), retries: {} as Record<string, number>, ticket: Promise.resolve(''), t0: 0, stepDone: -1, cheered: '', fixRes: {} as Record<string, StepResult> }).current;
  useEffect(() => { r.alive = true; return () => { r.alive = false; r.load++; stopListening(false); stopSpeaking(); }; }, [r]);

  // load the lesson (again on Try again)
  useEffect(() => {
    const my = ++r.load;
    setStage('loading');
    // speaking is scored only where this phone can record and the server can turn speech into text
    const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
    // offline (FEAT-022 Part 5): no server check, the lesson opens at once from the saved fill as "Listen and repeat"
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    const stt = canRecord && online ? Promise.race([api.health().then((h) => h.stt === true).catch(() => false), new Promise<boolean>((done) => { window.setTimeout(() => done(false), 6000); })]) : Promise.resolve(false);
    const fail = (res: LoadResult) => {
      if (res.status === 'missing') setStage('missing');
      else if (res.status === 'old-server') setStage('old');
      else if (res.status === 'failed') { setReason(res.reason); setStage('failed'); }
    };
    const begin = (first: OkLoad, all: Record<string, OkLoad>, steps: Step[], sttOk: boolean) => {
      setLoad(first); setLoads(all);
      setQueue(steps);
      setPos(0); setAnswers(0); setNoSpeech(sttOk ? null : 'none');
      r.finished = false; r.missed = new Set(); r.firstWrong = new Set(); r.retries = {}; r.fixRes = {}; r.stepDone = -1; r.t0 = Date.now();
      r.runId = `l0-${lessonId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      r.ticket = review || !online ? Promise.resolve('') : api.startGame(`l0-${lessonId}`, 'easy');   // "Fix my mistakes" earns no XP; offline: no ticket, the result is owed
      setStage('playing');
    };

    if (review) {
      // FEAT-022: only what is DUE (FSRS): missed lesson items, then sentences Kai corrected in talks
      const misses = dueMisses(useStore.getState().course).slice(0, REVIEW_MAX);
      const fixes = dueFixes(useStore.getState().fixes).slice(0, FIX_ROUND);
      if (!misses.length && !fixes.length) { setStage('empty'); return; }
      setFixItems(fixes);
      const fixSteps = (lesson: string): Step[] => fixes.map((f) => ({ kind: 'fix', id: f.id, key: `fix-${f.id}`, lesson, wrong: f.wrong, right: f.right, note: f.note }));
      if (!misses.length) {
        // corrections only: no lesson is needed, the first lesson's skeleton just carries the shared lesson context
        const base = lessonOf('u01l1');
        void stt.then((sttOk) => {
          if (!r.alive || my !== r.load || !base) return;
          const pseudo: OkLoad = { status: 'ok', fill: { lessonId: 'u01l1', lang: learnLang, status: 'reviewed', words: [], phrases: [] }, skel: base.skel, unit: base.unit, draft: false, meaningLang: explainLang };
          setItems([]);
          begin(pseudo, { u01l1: pseudo }, [...fixSteps('u01l1'), { kind: 'recap', key: 'recap' }], sttOk);
        });
        return;
      }
      const ids = [...new Set(misses.map((m) => m.l))];
      void Promise.all([Promise.all(ids.map((id) => getLesson(learnLang, explainLang, id))), stt]).then(([results, sttOk]) => {
        if (!r.alive || my !== r.load) return;
        const ok: Record<string, OkLoad> = {};
        let bad: LoadResult | null = null;
        const st = useStore.getState();
        results.forEach((res, k) => {
          if (res.status === 'ok') ok[ids[k]] = res;
          else if (res.status === 'missing') misses.filter((m) => m.l === ids[k]).forEach((m) => st.clearMiss(m.l, m.i));   // a lesson that no longer exists
          else bad = bad ?? res;
        });
        const has = (m: { l: string; i: string }) => !!ok[m.l] && (ok[m.l].fill.words.some((w) => w.id === m.i) || ok[m.l].fill.phrases.some((p) => p.id === m.i));
        // an item that is no longer in its lesson can never be practised: let it go
        misses.filter((m) => ok[m.l] && !has(m)).forEach((m) => st.clearMiss(m.l, m.i));
        const list = misses.filter(has);
        const lessonSteps = reviewSteps(list.map((m) => ({ lesson: m.l, id: m.i, fill: ok[m.l].fill }))).filter((s) => s.kind !== 'recap');
        const first = list[0]?.l ?? ids.find((id) => ok[id]);
        const steps: Step[] = [...lessonSteps, ...(first ? fixSteps(first) : [])];
        if (!steps.length || !first) { if (bad) fail(bad); else setStage('empty'); return; }
        steps.push({ kind: 'recap', key: 'recap' });
        setItems(list.map((m) => ({ l: m.l, i: m.i })));
        begin(ok[first], ok, steps, sttOk);
      });
      return;
    }

    void Promise.all([getLesson(learnLang, explainLang, lessonId), stt]).then(([res, sttOk]) => {
      if (!r.alive || my !== r.load) return;
      if (res.status !== 'ok') { fail(res); return; }
      begin(res, { [lessonId]: res }, buildSteps(res.skel, res.fill), sttOk);
    });
  }, [learnLang, explainLang, lessonId, review, tryN, r]);

  // the server's answer for this lesson's XP: now, or later when it had to wait for a connection
  const onSettled = useRef<(s: Settled) => void>(() => undefined);
  useEffect(() => onOwedSettled((id, s) => { if (r.alive && id === r.runId) onSettled.current(s); }), [r]);

  // one context per lesson played from (the step's own lesson in "Fix my mistakes")
  const ctxs = useMemo(() => {
    const LS: Strings = review ? { ...S, recapTitle: S.reviewRecap } : S;
    const stopSpeech = (why: NoSpeech) => { stopListening(false); setNoSpeech((n) => n ?? why); };
    const out: Record<string, LessonCtx> = {};
    for (const [id, ld] of Object.entries(loads)) {
      out[id] = { fill: ld.fill, skel: ld.skel, unit: ld.unit, lang: learnLang, meaningLang: ld.meaningLang, explain: explainLang, voice, L: LS, noSpeech, stopSpeech, count: answers };
    }
    return out;
  }, [loads, review, learnLang, explainLang, voice, S, noSpeech, answers]);

  const step = queue[pos];
  const ctx: LessonCtx | null = load ? (ctxs[(step && step.kind !== 'recap' && step.lesson) || load.skel.id] ?? null) : null;
  const recapItems = useMemo(() => {
    if (!review) return undefined;
    const own = items.map((m) => (ctxs[m.l] ? recapItem(ctxs[m.l], m.i) : null)).filter((x): x is RecapItem => !!x);
    const any = Object.values(ctxs)[0];
    // FEAT-022: the corrected sentences, the right version with Kai's note
    return any ? [...own, ...fixItems.map((f): RecapItem => ({ ctx: any, id: f.id, text: f.right, meaning: f.note || f.wrong }))] : own;
  }, [review, items, fixItems, ctxs]);

  const finish = () => {
    if (!load || r.finished) return;            // double tap on Finish
    r.finished = true;
    stopListening(false); stopSpeaking();
    const st = useStore.getState();
    const secs = Math.max(1, Math.round((Date.now() - r.t0) / 1000));
    if (review) {
      // "Fix my mistakes" (FEAT-022): every item moves on in its FSRS schedule: right = later (and gone once well
      // learned), wrong = again soon. Corrected sentences: passed = good, gave up = again, not checkable = tomorrow.
      const fixed = items.filter((m) => !r.missed.has(m.i));
      items.forEach((m) => st.gradeMiss(m.l, m.i, r.missed.has(m.i) ? 1 : 3));
      let fixesRight = 0;
      fixItems.forEach((f) => { const res = r.fixRes[f.id]; if (res === 'passed') fixesRight++; st.gradeFix(f.id, res === 'passed' ? 3 : res === 'gave-up' ? 1 : 0); });
      st.markActive(secs);
      feedback('finish');
      const after = useStore.getState();
      setFix({ fixed: fixed.length + fixesRight, total: items.length + fixItems.length, left: dueMisses(after.course).length + dueFixes(after.fixes).length });
      setStage('done');
      return;
    }
    const misses = r.missed.size;
    const stars = starsFor(misses); const perfect = misses === 0;
    const before = st.course.done[lessonId]?.stars ?? 0;   // a replay never lowers the stars (completeLesson keeps the best)
    st.completeLesson(lessonId, { stars, perfect, secs });
    st.markActive(secs);
    // the new words go into the existing word cards (spaced review)
    st.addVocab(load.fill.words.map((w) => ({ word: w.text, meaning: [w.roman, meaningOf(ctx!, w.id)].filter(Boolean).join(' · ') })));
    feedback('finish');
    setResult({ stars, perfect, words: load.fill.words.length, best: before > stars ? before : 0 });
    setStage('done');
    // XP: one tap item (picture or sentence) = one question; right the first time = correct
    const total = load.fill.words.length + load.fill.phrases.length;
    const correct = total - r.firstWrong.size;
    const my = r.runId;
    setXp({ state: 'saving' });
    const sub = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · ${fmt(S.newWords, { n: load.fill.words.length })}: ${load.fill.words.map((w) => w.text).join(', ')}`;
    const cheer = (gained: number) => {
      if (r.cheered === my) return; r.cheered = my;
      if (!r.alive || r.runId !== my) return;
      // like Quiz: the overlay adds its XP locally on close only when there is no server progress; keep the counter honest
      const unsub = useStore.subscribe((s) => { if (s.pendingCelebration) return; unsub(); if (s.progress && s.xp !== s.progress.xp) s.set({ xp: s.progress.xp }); });
      useStore.getState().celebrate({ kind: 'lesson', title: perfect ? `${S.doneTitle} ${S.perfect}` : S.doneTitle, sub, xp: gained });
    };
    onSettled.current = (s) => {
      if (s.state === 'done') { setXp(s.res.gained > 0 ? { state: 'saved', gained: s.res.gained } : { state: 'none' }); cheer(s.res.gained); }
      else if (s.state === 'later') { setXp({ state: 'later' }); cheer(0); }
      else { setXp({ state: 'none' }); cheer(0); }
    };
    const ticketSoon = Promise.race([r.ticket, new Promise<string>((done) => { window.setTimeout(() => done(''), 8000); })]);
    void ticketSoon.then((ticket) => {
      owe({ id: my, kind: 'quiz', gameId: `l0-${lessonId}`, skill: 'vocabulary', difficulty: 'easy', correct, total, ...(ticket ? { ticket } : {}) });
      void settle(my);
    });
  };

  const onDone = (res: StepResult) => {
    if (!step || r.stepDone === pos) return;       // double tap on Continue
    r.stepDone = pos;
    stopSpeaking();
    const id = step.kind === 'recap' ? '' : step.id;
    if (step.kind === 'fix') { r.fixRes[id] = res; if (res !== 'unscored') setAnswers((n) => n + 1); setPos(pos + 1); return; }
    const first = (step.kind === 'pick' || step.kind === 'build') ? step.retry === 0 : true;
    if (res === 'wrong' || res === 'gave-up') {
      if (!review && !r.missed.has(id)) useStore.getState().noteMiss(lessonId, id);   // in "Fix my mistakes" it is already noted
      r.missed.add(id);
      if (res === 'wrong' && first) r.firstWrong.add(id);
    }
    if (res !== 'unscored') setAnswers((n) => n + 1);
    let next = queue;
    // no hearts: a wrong picture or sentence comes back before the recap
    if (res === 'wrong' && (step.kind === 'pick' || step.kind === 'build') && (r.retries[id] ?? 0) < MAX_RETRIES) {
      r.retries[id] = (r.retries[id] ?? 0) + 1;
      const again: Step = { ...step, key: `${step.key}-again${r.retries[id]}`, retry: r.retries[id] };
      const recapAt = next.findIndex((s) => s.kind === 'recap');
      next = [...next.slice(0, recapAt), again, ...next.slice(recapAt)];
      setQueue(next);
    }
    setPos(pos + 1);
  };

  const leave = () => { r.load++; stopListening(false); stopSpeaking(); setConfirm(false); navigate('/learn', { replace: true }); };
  const close = () => { if (stage === 'playing') setConfirm(true); else leave(); };

  const header = stage === 'playing' || stage === 'loading'
    ? (
      <div className="flex items-center gap-3 p-1 -ml-1">
        <IconButton label={S.close} onClick={close} size={56}><X size={24} strokeWidth={2.6} /></IconButton>
        <div className="flex-1" role="progressbar" aria-label={S.progress} aria-valuemin={0} aria-valuemax={queue.length || 1} aria-valuenow={pos}>
          <Bar value={queue.length ? (pos / queue.length) * 100 : 0} color="rgb(var(--mint))" className="!h-3.5" />
        </div>
        {review ? <span data-review-pill><Pill tone="mint">{S.reviewPill}</Pill></span> : load?.draft && <Pill tone="amber">{S.draft}</Pill>}
      </div>
    )
    : undefined;

  const footer = stage === 'failed'
    ? <div className="space-y-3"><Button icon={<RotateCcw size={18} />} onClick={() => setTryN((n) => n + 1)} data-act="retry">{S.retry}</Button><Button variant="ghost" icon={<ArrowLeft size={18} />} onClick={leave} data-act="back">{S.back}</Button></div>
    : stage === 'old' || stage === 'missing' || stage === 'empty'
      ? <Button variant="ghost" icon={<ArrowLeft size={18} />} onClick={leave} data-act="back">{S.back}</Button>
      : stage === 'done'
        ? <Button onClick={leave} data-act="done">{S.next}</Button>
        : undefined;

  return (
    <Screen title={header} footer={footer} back={stage === 'failed' || stage === 'old' || stage === 'missing' || stage === 'empty' ? leave : undefined}>
      <div className="min-h-full flex flex-col" data-lesson-stage={stage}>
        {stage === 'loading' && (
          <div className="space-y-4 pt-2" role="status" aria-label={S.loading}>
            <div className="flex items-center gap-3"><MiniOrb image="/img/companions/kai.jpg" size={52}>K</MiniOrb><p className="text-[18px] text-muted">{S.loading}</p></div>
            <Skeleton className="h-10 w-3/4" />
            <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>
          </div>
        )}

        {(stage === 'failed' || stage === 'old' || stage === 'missing') && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="pt-6 flex flex-col items-center text-center gap-3" role="alert">
            <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/10 text-amber hairline">{stage === 'old' ? <ServerCog size={26} /> : <CloudOff size={26} />}</div>
            <div className="font-display font-extrabold text-[22px] leading-tight">{stage === 'old' ? S.oldTitle : stage === 'missing' ? S.missingTitle : fmt(S.failedTitle, { lang: language })}</div>
            {stage !== 'missing' && <p className="text-[16px] text-muted leading-snug max-w-[300px]">{fmt(stage === 'old' ? S.oldBody : reason === 'LIMIT' ? S.limitBody : S.failedBody, { lang: language })}</p>}
          </motion.div>
        )}

        {stage === 'empty' && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="pt-6 flex flex-col items-center text-center gap-3" role="status" data-review-empty>
            <div className="w-16 h-16 rounded-full grid place-items-center bg-mint/10 text-mint hairline"><PartyPopper size={26} aria-hidden /></div>
            <div className="font-display font-extrabold text-[22px] leading-tight">{S.reviewEmpty}</div>
          </motion.div>
        )}

        {stage === 'playing' && ctx && step && (
          <>
            {/* one step at a time: the keyed wrapper remounts it, so its audio and microphone always stop first */}
            <motion.div key={`${step.key}-${pos}`} data-step={step.kind} data-item={step.kind === 'recap' ? '' : step.id}
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}
              className="flex-1 flex flex-col pt-1" onPointerDown={() => { try { audioCtx(); } catch { /* unlocked on a later tap */ } }}>
              {step.kind === 'pick' && <PickStep ctx={ctx} step={step} onDone={onDone} />}
              {step.kind === 'build' && <BuildStep ctx={ctx} step={step} onDone={onDone} />}
              {(step.kind === 'say' || step.kind === 'fix') && <SayStep ctx={ctx} step={step} onDone={onDone} />}
              {step.kind === 'recap' && <RecapStep ctx={ctx} onDone={finish} busy={r.finished} items={recapItems} />}
            </motion.div>
          </>
        )}

        {stage === 'done' && review && (
          <div className="pt-3 flex flex-col items-center text-center gap-3" role="status" data-review-fixed={fix.fixed} data-review-total={fix.total} data-review-left={fix.left}>
            <motion.div initial={reduce ? false : { scale: 0 }} animate={{ scale: 1 }} transition={POP}
              className="w-20 h-20 rounded-full grid place-items-center bg-mint/15 text-mint hairline"><PartyPopper size={36} aria-hidden /></motion.div>
            <h2 className="font-display font-extrabold text-[28px] leading-tight">{fmt(S.reviewDone, { n: fix.fixed, t: fix.total })}</h2>
            <p className="text-[18px] text-muted leading-snug max-w-[300px]">{fix.left ? fmt(S.reviewLeft, { n: fix.left }) : S.reviewAll}</p>
            <div className="w-full glass rounded-[22px] p-3.5 flex items-center gap-3 text-left">
              <MiniOrb image="/img/companions/kai.jpg" size={52}>K</MiniOrb>
              <p className="flex-1 min-w-0 font-display font-bold text-[20px] leading-snug">{praise(praiseLang(ui, explainLang), fix.fixed + fix.total)}</p>
            </div>
          </div>
        )}

        {stage === 'done' && !review && (
          <div className="pt-3 flex flex-col items-center text-center gap-3" role="status" data-stars={result.stars}>
            <div className="flex items-end gap-2" role="img" aria-label={fmt(S.stars, { n: result.stars })}>
              {[1, 2, 3].map((n) => (
                <motion.span key={n} initial={reduce ? false : { scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...POP, delay: reduce ? 0 : 0.15 * n }}
                  className={n <= result.stars ? 'text-amber' : 'text-ink/15'} style={{ marginBottom: n === 2 ? 14 : 0 }}>
                  <Star size={n === 2 ? 72 : 58} fill="currentColor" strokeWidth={1.5} />
                </motion.span>
              ))}
            </div>
            <h2 className="font-display font-extrabold text-[28px] leading-tight">{result.perfect ? S.perfect : S.doneTitle}</h2>
            {result.best > 0 && <p className="text-[16px] font-display font-bold text-amber" data-best={result.best}>{fmt(S.best, { n: result.best })}</p>}
            <p className="text-[18px] text-muted">{fmt(S.newWords, { n: result.words })}</p>
            <div className="w-full glass rounded-[22px] p-3.5 flex items-center gap-3 text-left">
              <MiniOrb image="/img/companions/kai.jpg" size={52}>K</MiniOrb>
              <p className="flex-1 min-w-0 font-display font-bold text-[20px] leading-snug">{praise(praiseLang(ui, explainLang), result.stars + result.words)}</p>
            </div>
            <p className="text-[16px] font-display font-bold tabular-nums" data-xp={xp.state}>
              {xp.state === 'saving' ? S.xpSaving : xp.state === 'saved' ? <span className="text-amber">{fmt(S.xpGained, { n: xp.gained })}</span> : xp.state === 'later' ? S.xpLater : S.xpNone}
            </p>
          </div>
        )}
      </div>

      <Sheet open={confirm} onClose={() => setConfirm(false)} title={S.leaveTitle}>
        <p className="text-[16px] text-muted leading-snug">{S.leaveBody}</p>
        <div className="flex gap-3 mt-5">
          <Button variant="ghost" className="flex-1 !px-3" onClick={leave} data-act="leave">{S.leave}</Button>
          <Button className="flex-1 !px-3" onClick={() => setConfirm(false)}>{S.stay}</Button>
        </div>
      </Sheet>
    </Screen>
  );
}
