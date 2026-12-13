// /learn/talk/:unitId — FEAT-021 M7, the unit-end talk with Kai (docs/features/FEAT-021-beginner-path.md, "Real conversation").
// A short voice talk (5 learner turns): Kai speaks slowly (TTS rate 0.8), mostly in the learner's explain language, uses only
// this unit's words (sent as `context` with mode:'beginner'; the server adds beginnerRules) and brings one new word per turn.
// Zero typing: the mic, or tap one of three replies made from the unit's own phrases and words ("I can't speak now" = taps only).
// Honest states: no internet, AI down (degraded answer), today's limit, too many messages, and an older server each say so,
// and the learner can still finish the unit (markUnitTalk; the store keeps no "skipped" flag, so that is the same call).
// A non-English target never shows English as the language being learned: the tap replies come from the unit's lesson
// fills in the target language (built-in English, or this phone's cache / the server for other languages).
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, CloudOff, Mic, MicOff, RotateCcw, ServerCog, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, IconButton, Screen, Sheet, Skeleton } from '@/components/ui';
import { MiniOrb } from '@/components/Orb';
import { ApiError, api, isBudget, isDailyLimit, whyFailed, type ChatReply } from '@/lib/api';
import { companionById } from '@/lib/data';
import { useUiLang } from '@/lib/i18n';
import { useStore, type Turn } from '@/lib/store';
import { audioCtx, ensureMic, listenOnce, speak, stopListening, stopSpeaking, talkSttLang } from '@/lib/voice';
import { SKELETON, getLesson } from '@/lib/course/loader';
import { feedback, POP, praise } from '@/lib/course/feedback';
import { praiseLang } from './parts/LessonSteps';
import type { SkelUnit } from '@/lib/course/types';
import { localeGroup, type LocaleGroup } from './parts/localeGroup';

// UI strings live in src/locales (unitTalk.*), in the app language (= the learner's explain language when it is en or hi).
type Strings = LocaleGroup<'unitTalk'>;

/** Learner replies in one talk. */
export const TALK_TURNS = 5;
/** Kai's speaking speed in the talk (the app's normal speed setting is not used here). */
export const TALK_RATE = 0.8;
const OPENER = '(The unit talk just started. Greet me in one short sentence and teach me the first word of this unit.)';

type Stage = 'loading' | 'intro' | 'talk' | 'done' | 'down' | 'missing';
type Down = 'offline' | 'unreachable' | 'unavailable' | 'limit' | 'budget' | 'busy' | 'old';
type Busy = null | 'thinking' | 'listening' | 'checking';
/** One tap reply: the target-language text and its meaning in the explain language (or English when that was all there was). */
type Item = { text: string; meaning: string };
type Msg = Turn & { words?: { word: string; meaning: string }[] };

const norm = (s: string) => s.toLowerCase().replace(/[\s.,!?¿¡।。！？、"'“”‘’-]+/g, ' ').trim();
const kai = companionById('kai');

/** The unit's words and phrases in the target language (only lessons that load; never English for another language). */
async function unitItems(unit: SkelUnit, lang: string, explain: string): Promise<{ phrases: Item[]; talkWords: Item[]; words: Item[] }> {
  const loads = await Promise.all(unit.lessons.map((l) => getLesson(lang, explain, l.id).catch(() => null)));
  const phrases: Item[] = []; const talkWords: Item[] = []; const words: Item[] = [];
  const talk = new Set(unit.talk.conceptIds);
  for (const r of loads) {
    if (!r || r.status !== 'ok') continue;
    const m = (x: Partial<Record<string, string>>) => x[r.meaningLang] || x.en || '';
    for (const p of r.fill.phrases) phrases.push({ text: p.tiles.join(' '), meaning: m(p.meaning) });
    for (const w of r.fill.words) (talk.has(w.id) ? talkWords : words).push({ text: w.text, meaning: m(w.meaning) });
  }
  return { phrases, talkWords, words };
}

/** What the AI is told about the unit (data, not instructions; the server cleans it and caps it at 1500 characters). */
function contextOf(unit: SkelUnit, it: { phrases: Item[]; talkWords: Item[]; words: Item[] }): string {
  const gl = unit.lessons.flatMap((l) => l.concepts);
  const words = [...it.talkWords, ...it.words];
  const wordPart = words.length ? words.map((w) => `${w.text} (${w.meaning})`).join(', ') : gl.map((c) => c.gloss).join(', ');
  const phrasePart = it.phrases.length ? it.phrases.map((p) => `${p.text} (${p.meaning})`).join(', ') : unit.lessons.flatMap((l) => l.phrases.map((p) => p.gloss)).join(', ');
  return `Unit ${unit.id}: ${unit.titleGloss}. Goal of this talk: ${unit.talk.goalGloss} Words of this unit: ${wordPart}. Phrases of this unit: ${phrasePart}.`.slice(0, 1500);
}

export default function UnitTalk() {
  const { unitId = '' } = useParams();
  const navigate = useNavigate();
  const ui = useUiLang();
  const S: Strings = useMemo(() => localeGroup(ui, 'unitTalk'), [ui]);
  const B = useMemo(() => localeGroup(ui, 'budget'), [ui]);
  const learnLang = useStore((s) => s.learnLang);
  const explainLang = useStore((s) => s.explainLang);
  const reduce = useReducedMotion();
  const unit = useMemo(() => SKELETON.units.find((u) => u.id === unitId), [unitId]);
  const sayLang = explainLang && explainLang !== learnLang ? explainLang : learnLang;   // Kai speaks mostly the explain language

  const [stage, setStage] = useState<Stage>(unit ? 'loading' : 'missing');
  const [down, setDown] = useState<Down>('unavailable');
  const [items, setItems] = useState<{ phrases: Item[]; talkWords: Item[]; words: Item[] }>({ phrases: [], talkWords: [], words: [] });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [aiSuggest, setAiSuggest] = useState<string[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [canMic, setCanMic] = useState(false);
  const [tapOnly, setTapOnly] = useState(false);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const r = useRef({ alive: true, seq: 0, pending: null as Msg[] | null, t0: 0, finished: false, context: '' }).current;
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { r.alive = true; return () => { r.alive = false; r.seq++; stopListening(false); stopSpeaking(); }; }, [r]);

  // load the unit's words, ask whether this server knows beginner mode, and whether voices can be checked
  useEffect(() => {
    if (!unit) return;
    const my = ++r.seq;
    setStage('loading');
    const recordable = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
    const stt = recordable ? api.health().then((h) => h.stt === true).catch(() => false) : Promise.resolve(false);
    // an older server has no /api/course/lesson (404) and no beginner mode; a bad body costs nothing on a new one (400)
    const old = api.courseLesson('en', 'en', 'probe', 8000).then((x) => !x.ok && x.reason === 'OLD_SERVER').catch(() => false);
    void Promise.all([unitItems(unit, learnLang, explainLang), stt, old]).then(([it, sttOk, isOld]) => {
      if (!r.alive || my !== r.seq) return;
      setItems(it); setCanMic(sttOk);
      r.context = contextOf(unit, it);
      if (isOld) { setDown('old'); setStage('down'); return; }
      setStage('intro');
    });
  }, [unit, learnLang, explainLang, r]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'end' }); }, [msgs, busy, reduce]);

  const learnerTurns = msgs.filter((m) => m.role === 'user').length;

  const say = (text: string, lang = sayLang) => speak(text, { lang, voice: useStore.getState().tutorVoice || kai.voice, rate: TALK_RATE });

  /** One tutor turn for `history` (the hidden opener first). On failure the talk stops honestly; Try again resends it. */
  const ask = async (history: Msg[]) => {
    const my = ++r.seq;
    r.pending = history;
    setBusy('thinking'); setNote('');
    let reply: ChatReply;
    try {
      reply = await api.chat([{ role: 'user', content: OPENER }, ...history.map((m) => ({ role: m.role, content: m.content }))], kai, { mode: 'beginner', context: r.context });
      if (!reply || typeof reply.reply !== 'string' || !reply.reply.trim() || reply.degraded === true) throw new Error('degraded');
    } catch (e) {
      if (!r.alive || my !== r.seq) return;
      setBusy(null);
      setDown(isBudget(e) ? 'budget' : isDailyLimit(e) ? 'limit' : e instanceof ApiError && e.status === 429 ? 'busy' : e instanceof ApiError && e.status === 404 ? 'old' : e instanceof ApiError ? whyFailed(e) : 'unavailable');
      setStage('down');
      return;
    }
    if (!r.alive || my !== r.seq) return;
    r.pending = null;
    const words = Array.isArray(reply.newWords) ? reply.newWords.filter((w) => w && typeof w.word === 'string' && w.word.trim()).slice(0, 1) : [];
    const next: Msg[] = [...history, { role: 'assistant', content: reply.reply.trim(), words }];
    setMsgs(next);
    setAiSuggest(Array.isArray(reply.suggestions) ? reply.suggestions.filter((x) => typeof x === 'string') : []);
    setBusy(null);
    const last = history.filter((m) => m.role === 'user').length >= TALK_TURNS;
    if (last) { feedback('finish'); setStage('done'); }   // the finish card shows while Kai says the last line
    await say(reply.reply);
  };

  const send = (text: string) => {
    if (busy === 'thinking' || !text.trim() || learnerTurns >= TALK_TURNS) return;
    stopSpeaking();
    const next: Msg[] = [...msgs, { role: 'user', content: text.trim() }];
    setMsgs(next);
    void ask(next);
  };

  const start = () => {
    try { audioCtx(); } catch { /* sound unlocks on a later tap */ }
    r.t0 = Date.now(); r.finished = false;
    setMsgs([]); setStage('talk');
    void ask([]);
  };

  const record = async () => {
    if (busy) { if (busy === 'listening') stopListening(true); return; }
    const my = ++r.seq;
    const ok = () => r.alive && my === r.seq;
    stopSpeaking(); setNote('');
    if (!(await ensureMic())) { if (ok()) { setTapOnly(true); setNote(S.micOff); } return; }
    if (!ok()) return;
    setBusy('listening');
    const res = await listenOnce({ noSpeechMs: 7000, endSilenceMs: 1000, maxMs: 15000 });
    if (!ok()) return;
    if (!res.blob) { setBusy(null); if (res.reason !== 'cancel') setNote(S.silent); return; }
    setBusy('checking');
    let got = '';
    try { got = (await api.sttStrict(res.blob, talkSttLang(learnLang))).trim(); } catch { if (ok()) { setBusy(null); setTapOnly(true); setNote(S.sttDown); } return; }
    if (!ok()) return;
    setBusy(null);
    if (!got) { setNote(S.silent); return; }
    send(got);
  };

  // three tap replies: the unit's phrases and words, the ones Kai suggested first, the rest rotating turn by turn
  const options = useMemo(() => {
    const pool = [...items.phrases, ...items.talkWords, ...items.words];
    const seen = new Set<string>(); const out: Item[] = [];
    const add = (x: Item) => { const k = norm(x.text); if (!k || seen.has(k) || out.length >= 3) return; seen.add(k); out.push(x); };
    if (pool.length) {
      for (const s of aiSuggest) { const hit = pool.find((p) => norm(p.text) === norm(s)); if (hit) add(hit); }
      for (let i = 0; i < pool.length && out.length < 3; i++) add(pool[(learnerTurns * 2 + i) % pool.length]);
      return out;
    }
    // no lesson of this unit could be had on this phone: Kai's own suggestions, never an English gloss for another language
    const glosses = new Set(unit ? unit.lessons.flatMap((l) => [...l.concepts.map((c) => norm(c.gloss)), ...l.phrases.map((p) => norm(p.gloss))]) : []);
    for (const s of aiSuggest) if (learnLang === 'en' || !glosses.has(norm(s))) add({ text: s.trim(), meaning: '' });
    return out;
  }, [items, aiSuggest, learnerTurns, unit, learnLang]);

  const leave = () => { r.seq++; stopListening(false); stopSpeaking(); setConfirm(false); navigate('/learn', { replace: true }); };
  /** The talk is over (finished, or skipped because Kai could not talk): the unit counts as complete either way. */
  const complete = () => {
    if (r.finished || !unit) return;
    r.finished = true;
    const st = useStore.getState();
    st.markUnitTalk(unit.id);
    if (learnerTurns > 0) {
      st.markActive(Math.max(1, Math.round((Date.now() - (r.t0 || Date.now())) / 1000)));
      const words = msgs.flatMap((m) => m.words ?? []);
      if (words.length) st.addVocab(words.map((w) => ({ word: w.word, meaning: w.meaning })));
    }
    leave();
  };
  const close = () => { if (stage === 'talk' && learnerTurns > 0) setConfirm(true); else leave(); };
  const retry = () => {
    if (down === 'old') return;
    if (r.pending && msgs.length) { setStage('talk'); void ask(r.pending); }
    else start();
  };

  const header = stage !== 'done'   // one 56 px close button on every stage but the finish card (Screen's own back button is smaller)
    ? (
      <div className="flex items-center gap-3 p-1 -ml-1">
        <IconButton label={S.close} onClick={close} size={56}><X size={24} strokeWidth={2.6} /></IconButton>
        {stage !== 'missing' && <div className="flex-1 flex items-center gap-1.5" role="progressbar" aria-label={S.progress} aria-valuemin={0} aria-valuemax={TALK_TURNS} aria-valuenow={learnerTurns}>
          {Array.from({ length: TALK_TURNS }, (_, i) => <span key={i} className={`h-3.5 flex-1 rounded-full ${i < learnerTurns ? 'bg-mint' : 'bg-ink/10'}`} />)}
        </div>}
      </div>
    )
    : undefined;

  const downText: Record<Down, [string, string]> = {
    offline: [S.offlineTitle, S.offlineBody], unreachable: [S.unreachableTitle, S.unreachableBody], unavailable: [S.downTitle, S.downBody],
    limit: [S.limitTitle, S.limitBody], budget: [B.title, B.body], busy: [S.busyTitle, S.busyBody], old: [S.oldTitle, S.oldBody],
  };
  const canRetry = down !== 'old' && down !== 'limit' && down !== 'budget';
  const micShown = canMic && !tapOnly;
  const talkOver = learnerTurns >= TALK_TURNS;

  const footer = stage === 'intro'
    ? <Button onClick={start} icon={<Mic size={18} />} data-act="start">{S.start}</Button>
    : stage === 'done'
      ? <Button onClick={complete} data-act="finish">{S.finish}</Button>
      : stage === 'down'
        ? (
          <div className="space-y-3">
            <Button onClick={complete} data-act="skip">{S.skip}</Button>
            {canRetry && <Button variant="ghost" icon={<RotateCcw size={18} />} onClick={retry} data-act="retry">{S.retry}</Button>}
          </div>
        )
        : stage === 'missing'
          ? <Button variant="ghost" icon={<ArrowLeft size={18} />} onClick={leave} data-act="back">{S.back}</Button>
          : stage === 'talk' && !talkOver
            ? (
              <div className="space-y-2" data-talk-controls>
                {note && <p role="status" className="rounded-2xl border-2 border-amber/40 bg-amber/10 px-4 py-2.5 text-[15px] text-amber flex items-start gap-2.5 leading-snug" data-note><MicOff size={18} className="shrink-0 mt-0.5" />{note}</p>}
                {options.length > 0 && <div className="text-[14px] font-semibold text-muted px-1">{S.pickReply}</div>}
                {options.map((o) => (
                  <button key={o.text} type="button" data-act="option" data-option={o.text} disabled={busy === 'thinking' || busy === 'listening' || busy === 'checking'}
                    onClick={() => { send(o.text); void say(o.text, learnLang); }}
                    className={`w-full min-h-[56px] rounded-2xl glass hairline px-4 py-2 text-left flex flex-col justify-center ${busy ? 'opacity-50' : ''}`}>
                    <span lang={learnLang} className="font-display font-bold text-[18px] leading-tight break-words">{o.text}</span>
                    {o.meaning && <span className="text-[14px] text-muted leading-tight break-words">{o.meaning}</span>}
                  </button>
                ))}
                {canMic && (
                  <div className="flex gap-2 pt-1">
                    {micShown ? (
                      <>
                        <Button className="flex-1 !px-3" icon={<Mic size={18} />} onClick={() => void record()} disabled={busy === 'thinking' || busy === 'checking'} data-act="mic" aria-live="polite">
                          {busy === 'listening' ? S.tapDone : busy === 'checking' ? S.checking : S.speak}
                        </Button>
                        <Button variant="ghost" className="flex-1 !px-3 !text-[15px] leading-tight" icon={<MicOff size={18} />} onClick={() => { stopListening(false); setTapOnly(true); setNote(''); setBusy((b) => (b === 'listening' ? null : b)); }} data-act="cant-speak">{S.cantSpeak}</Button>
                      </>
                    ) : (
                      <Button variant="ghost" icon={<Mic size={18} />} onClick={() => { setTapOnly(false); setNote(''); }} data-act="use-voice">{S.useVoice}</Button>
                    )}
                  </div>
                )}
              </div>
            )
            : undefined;

  const lastKai = [...msgs].reverse().find((m) => m.role === 'assistant');
  const learned = msgs.flatMap((m) => m.words ?? []);

  return (
    <Screen title={header} footer={footer}>
      <div className="min-h-full flex flex-col" data-talk-stage={stage} data-down={stage === 'down' ? down : undefined}>
        {stage === 'loading' && (
          <div className="space-y-4 pt-2" role="status" aria-label={S.loading}>
            <div className="flex items-center gap-3"><MiniOrb image="/img/companions/kai.jpg" size={52}>K</MiniOrb><p className="text-[18px] text-muted">{S.loading}</p></div>
            <Skeleton className="h-16 w-4/5" /><Skeleton className="h-12 w-3/5 ml-auto" />
          </div>
        )}

        {stage === 'intro' && unit && (
          <motion.div initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="pt-8 flex flex-col items-center text-center gap-4">
            <div className="relative"><MiniOrb image="/img/companions/kai.jpg" size={96} ring>K</MiniOrb><span className="absolute -bottom-1 -right-2 text-[34px]" aria-hidden>{unit.emoji}</span></div>
            <h2 className="font-display font-extrabold text-[26px] leading-tight">{S.introTitle}</h2>
            <p className="text-[17px] text-muted leading-snug max-w-[300px]">{S.introBody}</p>
          </motion.div>
        )}

        {(stage === 'talk' || stage === 'done') && (
          <div className="flex flex-col gap-3 pt-1 pb-2" aria-live="polite">
            {msgs.map((m, i) => (
              <motion.div key={i} data-msg={m.role} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
                className={m.role === 'assistant' ? 'flex items-start gap-2.5' : 'flex justify-end'}>
                {m.role === 'assistant' ? (
                  <>
                    <MiniOrb image="/img/companions/kai.jpg" size={40}>K</MiniOrb>
                    <div className="min-w-0 flex-1">
                      <div className="glass hairline rounded-[20px] rounded-tl-md px-4 py-3">
                        <p className="text-[18px] leading-snug break-words">{m.content}</p>
                        {m.words?.map((w) => (
                          <p key={w.word} className="mt-2 text-[15px] leading-snug" data-new-word>
                            <span className="text-muted">{S.newWord}: </span><b lang={learnLang} className="text-[17px]">{w.word}</b>{w.meaning && <span className="text-muted"> · {w.meaning}</span>}
                          </p>
                        ))}
                      </div>
                      {m === lastKai && stage === 'talk' && (
                        <button type="button" onClick={() => void say(m.content)} data-act="replay" aria-label={S.replay}
                          className="mt-1 min-h-[56px] min-w-[56px] px-3 inline-flex items-center gap-2 rounded-full text-cyan font-semibold text-[15px]">
                          <Volume2 size={20} />{S.replay}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div lang={learnLang} className="max-w-[80%] grad-btn rounded-[20px] rounded-tr-md px-4 py-3 font-display font-bold text-[18px] leading-snug break-words">{m.content}</div>
                )}
              </motion.div>
            ))}
            {busy === 'thinking' && (
              <div className="flex items-center gap-2.5" role="status" data-thinking>
                <MiniOrb image="/img/companions/kai.jpg" size={40}>K</MiniOrb>
                <p className="text-[16px] text-muted">{S.thinking}</p>
              </div>
            )}
            {busy === 'listening' && <p role="status" className="text-[16px] font-display font-bold text-cyan text-right">{S.listening}</p>}
            {stage === 'done' && (
              <motion.div initial={reduce ? false : { scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
                className="mt-2 glass hairline rounded-[24px] p-5 flex flex-col items-center text-center gap-2" role="status" data-finish-card>
                <div className="text-[44px]" aria-hidden>{unit?.emoji ?? '🎉'}</div>
                <h2 className="font-display font-extrabold text-[24px] leading-tight">{S.doneTitle}</h2>
                <p className="text-[16px] text-muted leading-snug">{S.doneBody}</p>
                <p className="font-display font-bold text-[18px] text-mint">{praise(praiseLang(ui, explainLang), learnerTurns)}</p>
                {learned.length > 0 && (
                  <div className="w-full text-left mt-1">
                    <div className="text-[14px] font-semibold text-muted mb-1">{S.wordsTitle}</div>
                    <ul className="space-y-1">{learned.map((w) => <li key={w.word} className="text-[16px]"><b lang={learnLang}>{w.word}</b>{w.meaning && <span className="text-muted"> · {w.meaning}</span>}</li>)}</ul>
                  </div>
                )}
              </motion.div>
            )}
            <div ref={endRef} />
          </div>
        )}

        {(stage === 'down' || stage === 'missing') && (
          <motion.div initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="pt-10 flex flex-col items-center text-center gap-4" role="alert">
            <div className="w-16 h-16 rounded-full grid place-items-center bg-amber/10 text-amber hairline">{stage === 'down' && down === 'old' ? <ServerCog size={26} /> : <CloudOff size={26} />}</div>
            <div className="font-display font-extrabold text-[22px] leading-tight">{stage === 'missing' ? S.missingTitle : downText[down][0]}</div>
            {stage === 'down' && <p className="text-[16px] text-muted leading-snug max-w-[300px]">{downText[down][1]}</p>}
            {stage === 'down' && <p className="text-[16px] leading-snug max-w-[300px]" data-still-done>{S.stillDone}</p>}
          </motion.div>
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
