// /quiz/:id — one screen for the six tap / voice engines: pick a difficulty, play the rounds, see the result.
import { motion } from 'framer-motion';
import { Gamepad2, Info, Play, RotateCcw, WifiOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Aurora, Bar, Button, EmptyState, IconBadge, IconButton, Pill, Screen, Segmented, Sheet, Skeleton, Title, item as itemV, stagger } from '@/components/ui';
import { QUIZ_GAMES, companionById, langByCode, type QuizGame } from '@/lib/data';
import { api, cappedBy, type Difficulty } from '@/lib/api';
import { onOwedSettled, owe, settle, type Settled } from '@/lib/owed';
import { useStore, voiceOf } from '@/lib/store';
import { audioCtx, stopListening, stopSpeaking } from '@/lib/voice';
import { familyOf, loadItems, type QuizItem } from '@/lib/quizbank';
import { DAILY_XP_CAP, DIFFICULTIES, SKILL_LABEL, XP_PER, difficultyFor, markDailyDone, medalRule, medalTitle, quizIcon, ToneButton, type Outcome } from './parts/QuizKit';
import { McqRound, OrderRound, SpellRound } from './parts/QuizRounds';
import { SAY_PASS, SPEAK_PASS, SayRound, SpeakRound } from './parts/QuizVoice';
import { QuizResult, type SaveState } from './parts/QuizResult';

type Stage = 'setup' | 'loading' | 'failed' | 'playing' | 'result';

function rulesFor(game: QuizGame): string[] {
  const n = `${game.rounds} ${game.rounds === 1 ? 'round' : 'rounds'}`;
  switch (game.engine) {
    case 'mcq': return [`${n}, four choices each.`, game.timed ? `${game.timed} seconds a question. Running out of time counts as wrong.` : 'No timer. Read, think, tap.', 'You see the right answer and why after every question.'];
    case 'listen': return [`${n}. Each clip plays once.`, 'You can replay a clip twice.', 'Then pick the right answer.'];
    case 'order': return [`${n}. Tap the words into a sentence.`, 'The capital letter starts it and the final mark ends it. Tap a word in the tray to take it back.', 'Check when every word is placed.'];
    case 'spell': return [`${n}. Hear the word and read the hint.`, 'Tap the letters in order. Hard adds two extra letters.', 'Tap a letter in the row to remove it.'];
    case 'say': return [`${n}. Listen to the line, then record yourself.`, `${SAY_PASS}% of the words matched counts as correct.`, 'One retry per line. A skipped line is not counted.'];
    case 'speak': return [`${n}, up to ${game.timed ?? 60} seconds of speaking each.`, 'Your coach scores it and shows a stronger version.', `A score of ${SPEAK_PASS} or more counts as a win. A round that cannot be recorded or judged is not counted.`];
    default: return [];
  }
}

export default function Quiz() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const game = QUIZ_GAMES.find((x) => x.id === id);
  const fam = game ? familyOf(game.id) : null;
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const dna = useStore((s) => s.dna);
  const companionId = useStore((s) => s.companionId);
  const language = langByCode(learnLang);

  const [stage, setStage] = useState<Stage>('setup');
  const [difficulty, setDifficulty] = useState<Difficulty>(() => difficultyFor(dna));
  const [items, setItems] = useState<QuizItem[]>([]);
  const [contentLang, setContentLang] = useState('en');
  const [fellBack, setFellBack] = useState(false);
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [tally, setTally] = useState({ correct: 0, total: 0 });
  const [save, setSave] = useState<SaveState>({ state: 'saving' });
  const [confirm, setConfirm] = useState(false);

  // runId doubles as the server idempotency key; `sent` makes sure one finished game is reported exactly once.
  const r = useRef({ alive: true, load: 0, runId: '', sent: '', outcomes: [] as Outcome[], plays: 0, ticket: Promise.resolve(''), hadTicket: true, result: { correct: 0, total: 0, difficulty: 'medium' as Difficulty }, cheered: '', onSettled: null as null | ((s: Settled) => void) }).current;
  useEffect(() => { r.alive = true; return () => { r.alive = false; r.load++; stopListening(false); stopSpeaking(); }; }, [r]);
  // The server's answer for this game: the first one, or a later one when the result had to wait for a connection.
  useEffect(() => onOwedSettled((id, s) => { if (r.alive && id === r.runId && r.sent === id) r.onSettled?.(s); }), [r]);

  if (!game || !fam) {
    return (
      <Screen back title="Quiz">
        <EmptyState icon={<Gamepad2 size={26} />} title="This game is not played here. Pick one from the games hub." action="Back to games" onAction={() => navigate('/games', { replace: true })} />
      </Screen>
    );
  }
  const Icon = quizIcon(game.icon);
  const voice = voiceOf(companionById(companionId));

  const start = async () => {
    if (stage === 'loading') return;
    try { audioCtx(); } catch { /* audio is unlocked on the next tap */ }
    const my = ++r.load;
    const fresh = r.plays > 0;   // a replay asks the coach for new rounds; the first game starts at once from the bank
    setStage('loading'); setConfirm(false);
    const got = await loadItems(game.id, difficulty, game.rounds, { lang: learnLang, langName: language.name, explainName: langByCode(explainLang).name, fresh, timeoutMs: 9000 });
    if (!r.alive || my !== r.load) return;
    // nothing could be written in the learner's language (and English rounds are never swapped in): say so honestly
    if (!got.items.length) { setStage('failed'); return; }
    r.plays += 1; r.outcomes = []; r.runId = `quiz-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // the server only rewards a result that carries the ticket of this start; play goes on while it is fetched ('' = offline)
    r.ticket = api.startGame(game.id, difficulty);
    setItems(got.items); setContentLang(fam === 'speak' ? learnLang : got.lang); setFellBack(got.source === 'bank' && learnLang !== 'en');
    setIndex(0); setOutcomes([]); setTally({ correct: 0, total: 0 }); setSave({ state: 'saving' }); setRun((n) => n + 1); setStage('playing');
  };

  const finish = (all: Outcome[]) => {
    stopListening(false); stopSpeaking();
    // Left out of the total: a round that could not be attempted (no microphone / speech-to-text / audio) and a spoken
    // answer nobody could judge. Only a free-speaking round the learner chose to skip (silence) still counts as a miss.
    const scored = all.filter((o) => !o.notJudged && !o.unable && (fam === 'speak' || !o.skipped));
    const correct = scored.filter((o) => o.correct).length, total = scored.length;
    setOutcomes(all); setTally({ correct, total }); setStage('result');
    // nothing was judged or attempted: no event is sent, so no XP, medal or stats
    if (!scored.some((o) => !o.skipped)) { setSave({ state: 'none', unjudged: all.some((o) => o.notJudged), unable: all.some((o) => o.unable) }); return; }
    if (game.id === 'daily') markDailyDone();
    const my = r.runId;
    if (r.sent === my) return;
    r.sent = my;
    r.result = { correct, total, difficulty };
    setSave({ state: 'saving' });
    // The result is written to this phone first and sent from there (lib/owed.ts): if the server cannot be reached now it
    // is sent again when the connection is back or the app starts next, with the same id and ticket, so it counts once.
    const ticketSoon = Promise.race([r.ticket, new Promise<string>((done) => { window.setTimeout(() => done(''), 8000); })]);
    void ticketSoon.then((ticket) => { r.hadTicket = !!ticket; owe({ id: my, kind: 'quiz', gameId: game.id, skill: game.skill, difficulty, correct, total, ...(ticket ? { ticket } : {}) }); void settle(my); });
  };

  r.onSettled = (s) => {
    const my = r.runId; const { correct, total } = r.result;
    if (s.state === 'later') { setSave({ state: 'later' }); return; }
    if (s.state === 'dropped') { setSave({ state: 'rejected' }); return; }
    {
      const res = s.res;
      // `reason` = the server did not accept this game for rewards: nothing was earned, so no medal or badge is shown
      const refused = res.gained === 0 && !!res.reason;
      // Why less than the score is worth: the server gives no reason, but its rules are fixed (QuizKit), so a shortfall
      // with today's XP at the limit is the daily limit, and a missing medal on a medal score is the daily medal limit.
      // Newer servers say it themselves (`capped`, `due`, `medalDue`); the working-out below is kept for older ones.
      const said = cappedBy(res);
      const due = said?.includes('xp') && typeof res.due === 'number' ? res.due : correct * XP_PER[r.result.difficulty];
      const xpCapped = !refused && (said ? said.includes('xp') : res.gained < due && (res.progress?.todayXp ?? 0) >= DAILY_XP_CAP);
      const dueMedal = medalRule(correct, total, r.result.difficulty);
      const medalCapped = refused ? null : said ? (said.includes('medals') ? res.medalDue ?? dueMedal : null) : !s.again && !res.medal && dueMedal ? dueMedal : null;
      setSave({ state: 'saved', gained: res.gained, medal: refused ? null : res.medal, badges: refused ? [] : res.newBadges, refused, noTicket: refused && !r.hadTicket, due, xpCapped, medalCapped, again: s.again });
      if (refused || (!res.medal && !res.newBadges.length) || r.cheered === my) return;
      r.cheered = my;
      window.setTimeout(() => {
        if (!r.alive || r.runId !== my) return;
        // The overlay adds its `xp` to the local counter when it is closed, but the server total is already in the
        // store. Put the counter back once the overlay is gone, so XP is never invented on the client.
        const unsub = useStore.subscribe((s) => { if (s.pendingCelebration) return; unsub(); if (s.progress && s.xp !== s.progress.xp) s.set({ xp: s.progress.xp }); });
        useStore.getState().celebrate({ kind: 'game', title: res.medal ? `${medalTitle(res.medal)} medal!` : 'New badge unlocked!', sub: `${game.title}: ${correct} of ${total} correct.`, xp: res.gained });
      }, 1400);
    }
  };
  const sendNow = () => { if (save.state !== 'later') return; setSave({ state: 'saving' }); void settle(r.runId).then((s) => { if (s.state === 'dropped') r.onSettled?.(s); }); };

  const onDone = (o: Outcome) => {
    if (stage !== 'playing' || r.outcomes.length !== index) return;   // ignore a double tap on Next
    r.outcomes = [...r.outcomes, o];
    if (index + 1 < items.length) setIndex(index + 1); else finish(r.outcomes);
  };

  const inGame = stage === 'playing' || stage === 'loading';
  const back = () => { if (inGame) setConfirm(true); else if (stage === 'failed') setStage('setup'); else if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1); else navigate('/games', { replace: true }); };
  const quit = () => { r.load++; stopListening(false); stopSpeaking(); setConfirm(false); navigate('/games', { replace: true }); };

  const current = items[index];
  const last = index === items.length - 1;
  const common = { lang: contentLang, voice, last, onDone };
  const footer = stage === 'setup'
    ? <Button icon={<Play size={18} />} onClick={start}>Start</Button>
    : stage === 'failed'
      ? <div className="space-y-3"><Button icon={<RotateCcw size={18} />} onClick={start}>Try again</Button><Button variant="ghost" onClick={() => navigate('/games', { replace: true })}>Back to games</Button></div>
    : stage === 'result'
      ? <div className="space-y-3"><ToneButton tone="mint" onClick={() => navigate('/games', { replace: true })}>Continue</ToneButton><Button variant="ghost" icon={<RotateCcw size={18} />} onClick={start} disabled={save.state === 'saving'}>Play again</Button></div>
      : undefined;
  const words = game.title.split(' '); const tail = words.length > 1 ? words.pop() : undefined;

  return (
    <Screen back={stage === 'playing' ? undefined : back} footer={footer}
      title={stage === 'setup' ? undefined : stage === 'playing'
        // quiz header: close, a thick progress bar and the round count (the close button opens "Quit this game?")
        ? <div className="flex items-center gap-3 p-1 -ml-1"><IconButton label="Back" onClick={back}><X size={22} strokeWidth={2.6} /></IconButton><Bar value={(index / items.length) * 100} color="rgb(var(--mint))" className="flex-1 !h-3" /></div>
        : game.title}
      right={stage === 'playing' ? <span className="min-w-[44px] text-right text-[15px] font-display font-extrabold tabular-nums text-muted pr-1" aria-label={`Round ${index + 1} of ${items.length}`}>{index + 1}<span className="text-dim font-bold">/{items.length}</span></span> : undefined}>
      {stage === 'setup' && (
        <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-4 pb-4">
          <Aurora />
          <motion.div variants={itemV} className="pt-2">
            <div className="flex items-center gap-2 mb-4"><IconBadge size={48}><Icon size={22} strokeWidth={2.2} /></IconBadge><Pill tone="accent">{SKILL_LABEL[game.skill]}</Pill></div>
            <Title lead={game.blurb}>{words.join(' ')}{tail && <> <em>{tail}</em></>}</Title>
          </motion.div>
          <motion.div variants={itemV}>
            <div className="font-display font-bold text-[16px] mb-2.5">Difficulty</div>
            <Segmented id="quiz-difficulty" options={DIFFICULTIES} value={difficulty} onChange={setDifficulty} />
          </motion.div>
          <motion.div variants={itemV} className="glass rounded-xl3 p-4">
            <div className="font-display font-bold text-[16px]">How it works</div>
            <ol className="mt-3 space-y-3">
              {rulesFor(game).map((line, i) => (
                <li key={line} className="flex items-start gap-3 text-[15px] leading-snug"><span className="grad-btn rounded-full w-7 h-7 grid place-items-center font-display font-bold text-[13px] tabular-nums shrink-0">{i + 1}</span><span className="pt-0.5">{line}</span></li>
              ))}
            </ol>
          </motion.div>
          {learnLang !== 'en' && game.id !== 'picture' && (
            <motion.p variants={itemV} className="text-[13px] text-muted leading-snug flex items-start gap-2"><Info size={15} className="shrink-0 mt-0.5" />{fam === 'speak' ? <>Topics are written fresh in {language.name} when your coach is reachable. If not, the topic is shown in English and you still answer in {language.name}.</> : <>Rounds are written fresh in {language.name} by your coach, so this game needs the internet.</>}</motion.p>
          )}
        </motion.div>
      )}

      {stage === 'loading' && (
        <div className="space-y-3 pt-2" role="status" aria-label="Preparing your game">
          <p className="text-[14px] text-muted">Preparing your rounds…</p>
          <Skeleton className="h-8 w-4/5" />
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}
        </div>
      )}

      {stage === 'failed' && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="pt-10 flex flex-col items-center text-center gap-4" role="alert">
          <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/10 text-amber hairline"><WifiOff size={26} /></div>
          <div className="font-display font-extrabold text-[20px] leading-tight">Your {language.name} rounds did not load</div>
          <p className="text-[15px] text-muted leading-snug max-w-[290px]">Your coach writes these rounds fresh in {language.name}, and it did not answer this time. Check your internet, then tap Try again. Nothing was lost.</p>
        </motion.div>
      )}

      {stage === 'playing' && current && (
        <div className="min-h-full flex flex-col pt-2">
          {fellBack && index === 0 && fam === 'speak' && <p className="text-[13px] text-muted leading-snug mb-3 flex items-start gap-2"><Info size={15} className="shrink-0 mt-0.5" />The task is shown in English. Answer in {language.name}.</p>}
          {/* one round at a time: the keyed wrapper remounts the round, so its audio, mic and timers always stop first */}
          <motion.div key={`${run}-${index}`} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }} className="flex-1 flex flex-col">
            {(current.kind === 'mcq' || current.kind === 'listen') && <McqRound item={current} timed={game.engine === 'mcq' ? game.timed : undefined} paused={confirm} {...common} />}
            {current.kind === 'order' && <OrderRound item={current} {...common} />}
            {current.kind === 'spell' && <SpellRound item={current} {...common} />}
            {current.kind === 'say' && <SayRound item={current} {...common} />}
            {current.kind === 'speak' && <SpeakRound item={current} seconds={game.timed ?? 60} difficulty={difficulty} langName={language.name} explainName={langByCode(explainLang).name} level={dna?.level || 'B1'} round={index} rounds={items.length} {...common} />}
          </motion.div>
        </div>
      )}

      {stage === 'result' && <QuizResult game={game} difficulty={r.result.total || r.result.correct ? r.result.difficulty : difficulty} outcomes={outcomes} correct={tally.correct} total={tally.total} save={save} onSendNow={sendNow} />}

      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Quit this game?">
        <p className="text-[15px] text-muted leading-snug">Your answers so far will not be saved, and no XP is earned for an unfinished game.</p>
        <div className="flex gap-3 mt-5">
          <Button variant="ghost" className="flex-1 !px-3" onClick={quit}>Quit</Button>
          <Button className="flex-1 !px-3" onClick={() => setConfirm(false)}>Keep playing</Button>
        </div>
      </Sheet>
    </Screen>
  );
}
