// Learning Studio: Writing Coach. Pick a task (or write freely), write or dictate (zero typing is always possible),
// then Bolo checks it: score, level, up to 5 fixes, a better version to listen to, one tip and new words to save.
import { AnimatePresence, motion } from 'framer-motion';
import { BookmarkPlus, Check, ChevronDown, Loader2, Mic, PenLine, RefreshCw, Sparkles, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, Pill, Screen, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { langName } from '@/lib/data';
import { useUiLang } from '@/lib/i18n';
import { haptic, useStore } from '@/lib/store';
import { markDone } from '@/lib/studio/progress';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';

const MAX = 600;
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;

type TaskId = 'intro' | 'hr-email' | 'leave' | 'hometown' | 'strengths' | 'friend' | 'free';
const TASKS: { id: TaskId; en: string; hi: string; prompt: { en: string; hi: string } }[] = [
  { id: 'intro', en: 'Introduce yourself', hi: 'अपना परिचय दें', prompt: { en: 'Write 4–5 lines: your name, where you are from, what you study or do, and one hobby.', hi: '4–5 लाइन लिखें: आपका नाम, आप कहाँ से हैं, क्या पढ़ते या करते हैं, और एक शौक़।' } },
  { id: 'hr-email', en: 'Email to HR asking about your application', hi: 'HR को ईमेल: आवेदन के बारे में पूछें', prompt: { en: 'Write a short, polite email to HR asking about the status of your job application.', hi: 'HR को छोटा, विनम्र ईमेल लिखें और अपनी जॉब एप्लिकेशन की स्थिति पूछें।' } },
  { id: 'leave', en: 'Leave application to your teacher', hi: 'टीचर को छुट्टी की अर्ज़ी', prompt: { en: 'Write a leave application to your teacher for two days, with the reason.', hi: 'अपने टीचर को दो दिन की छुट्टी के लिए अर्ज़ी लिखें, कारण के साथ।' } },
  { id: 'hometown', en: 'Describe your hometown', hi: 'अपने शहर/गाँव के बारे में', prompt: { en: 'Describe your hometown: where it is, what it is famous for, and what you like there.', hi: 'अपने शहर या गाँव के बारे में लिखें: कहाँ है, किस लिए मशहूर है, आपको क्या पसंद है।' } },
  { id: 'strengths', en: 'Your strengths for a job', hi: 'नौकरी के लिए आपकी खूबियाँ', prompt: { en: 'Write 3 strengths you bring to a job, with a small example for each.', hi: 'नौकरी के लिए अपनी 3 खूबियाँ लिखें, हर एक का छोटा उदाहरण दें।' } },
  { id: 'friend', en: 'A message to a friend', hi: 'दोस्त को एक मैसेज', prompt: { en: 'Write a friendly message inviting a friend to meet this weekend.', hi: 'दोस्त को इस वीकेंड मिलने के लिए एक दोस्ताना मैसेज लिखें।' } },
];

const TXT = {
  en: {
    title: 'Writing Coach', pick: 'PICK A TASK', free: 'Free writing', freePrompt: 'Write anything in English: a few lines about your day, a plan, an idea.', // i18n-ok: own en/hi table, picked by the app language
    placeholder: 'Write here, or tap the mic and speak…', speak: 'Speak to write', listening: 'Listening… tap to stop', thinking: 'Writing it down…', // i18n-ok: own en/hi table, picked by the app language
    micOff: 'The mic is off. Allow it in your browser, or type instead.', missed: 'I did not catch that. Try again.',
    check: 'Check my writing', checking: 'Checking…', tooShort: 'Write at least a few words first.',
    offline: 'Could not check right now. Check your internet and try again.', retry: 'Try again',
    score: 'Score', level: 'Level', fixes: 'FIXES', noFixes: 'No mistakes found. Well done!', better: 'A BETTER VERSION', listen: 'Listen', stop: 'Stop',
    tip: 'TIP', rewrite: 'Rewrite it', save: 'Save new words', saved: 'Words saved', reference: 'Better version (for reference)', rewriteHint: 'Now write it again in your own words.',
  },
  hi: {
    title: 'लेखन कोच', pick: 'एक काम चुनें', free: 'खुला लेखन', freePrompt: 'अंग्रेज़ी में कुछ भी लिखें: अपने दिन, किसी प्लान या किसी विचार के बारे में कुछ लाइनें।', // i18n-ok: own en/hi table, picked by the app language
    placeholder: 'यहाँ लिखें, या माइक दबाकर बोलें…', speak: 'बोलकर लिखें', listening: 'सुन रहा हूँ… रोकने के लिए दबाएँ', thinking: 'लिख रहा हूँ…', // i18n-ok: own en/hi table, picked by the app language
    micOff: 'माइक बंद है। ब्राउज़र में अनुमति दें, या टाइप करें।', missed: 'समझ नहीं आया। फिर से बोलें।',
    check: 'मेरा लेखन जाँचें', checking: 'जाँच रहा हूँ…', tooShort: 'पहले कुछ शब्द लिखें।',
    offline: 'अभी जाँच नहीं हो पाई। इंटरनेट देखें और फिर कोशिश करें।', retry: 'फिर कोशिश करें',
    score: 'स्कोर', level: 'लेवल', fixes: 'सुधार', noFixes: 'कोई गलती नहीं मिली। बहुत बढ़िया!', better: 'बेहतर रूप', listen: 'सुनें', stop: 'रोकें',
    tip: 'सुझाव', rewrite: 'फिर से लिखें', save: 'नए शब्द सहेजें', saved: 'शब्द सहेजे गए', reference: 'बेहतर रूप (देखने के लिए)', rewriteHint: 'अब इसे अपने शब्दों में फिर से लिखें।',
  },
};

interface Fix { wrong: string; right: string; why: string }
interface Word { word: string; meaning: string }
interface Result { score: number; level: string; fixes: Fix[]; better: string; tip: string; words: Word[] }

const str = (v: unknown, n = 400) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
/** The model's answer is checked field by field; anything odd is dropped. */
function clean(raw: unknown): Result | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const score = Math.max(0, Math.min(100, Math.round(Number(r.score))));
  const better = str(r.better, 1200);
  if (!Number.isFinite(score) || !better) return null;
  const level = LEVELS.includes(str(r.level, 3).toUpperCase() as (typeof LEVELS)[number]) ? str(r.level, 3).toUpperCase() : '';
  const fixes = (Array.isArray(r.fixes) ? r.fixes : []).map((f) => ({ wrong: str((f as Fix)?.wrong, 200), right: str((f as Fix)?.right, 200), why: str((f as Fix)?.why, 240) }))
    .filter((f) => f.wrong && f.right && f.wrong !== f.right).slice(0, 5);
  const words = (Array.isArray(r.words) ? r.words : []).map((w) => ({ word: str((w as Word)?.word, 40), meaning: str((w as Word)?.meaning, 120) }))
    .filter((w) => w.word && w.meaning).slice(0, 5);
  return { score, level, fixes, better, tip: str(r.tip, 300), words };
}

function systemPrompt(explain: string) {
  return [
    'You are a kind English writing tutor for Indian learners (students and job seekers). Check the learner\'s English writing for grammar, words and style.',
    'Reply with JSON only, exactly this shape:',
    '{"score": 0-100, "level": "A1|A2|B1|B2|C1", "fixes": [{"wrong": "<exact words from the text>", "right": "<corrected words>", "why": "<short reason>"}], "better": "<improved version>", "tip": "<one tip>", "words": [{"word": "<useful English word from better>", "meaning": "<simple meaning>"}]}',
    'Rules: at most 5 fixes, the most important first; "wrong" must be copied from the learner text. "better" keeps the same meaning and is natural Indian-professional English, not much longer.',
    `Write every "why", the "tip" and every word "meaning" in ${explain}, in simple everyday words. Up to 5 words, ones the learner may not know.`,
    'Score fairly: grammar, clarity and fit for the task. If the text is not English, score low and give the better version in English. Never add personal data.',
  ].join('\n');
}

type Mic = 'idle' | 'listening' | 'thinking';

export default function WritingCoach() {
  const lang = useUiLang();
  const T = TXT[lang];
  const explainLang = useStore((s) => s.explainLang);
  const addVocab = useStore((s) => s.addVocab);
  const [task, setTask] = useState<TaskId>('free');
  const [text, setText] = useState('');
  const [mic, setMic] = useState<Mic>('idle');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [ref, setRef] = useState<string>('');            // better version kept for reference after "Rewrite it"
  const [refOpen, setRefOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [playing, setPlaying] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); stopSpeaking(); }; }, []);

  const cur = TASKS.find((t) => t.id === task);
  const prompt = cur ? cur.prompt[lang] : T.freePrompt;

  const dictate = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic === 'thinking') return;
    stopSpeaking(); setPlaying(false);
    if (!(await ensureMic())) { setNote(T.micOff); return; }
    if (!alive.current) return;
    setMic('listening'); setNote('');
    const r = await listenOnce({ noSpeechMs: 6000, maxMs: 30000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('idle'); if (r.reason !== 'cancel') setNote(T.missed); return; }
    setMic('thinking');
    const said = (await api.stt(r.blob, 'en')).trim();
    if (!alive.current) return;
    setMic('idle');
    if (!said) { setNote(T.missed); return; }
    setText((t) => (t.trim() ? `${t.replace(/\s+$/, '')} ${said}` : said).slice(0, MAX));
  };

  const check = async () => {
    if (busy) return;
    if (text.trim().split(/\s+/).filter(Boolean).length < 3) { setNote(T.tooShort); return; }
    stopListening(false); stopSpeaking(); setPlaying(false);
    setBusy(true); setFailed(false); setNote('');
    const user = `Task: ${cur ? cur.prompt.en : 'Free writing'}\nLearner text:\n${text.trim().slice(0, MAX)}`;
    const raw = await api.generate<unknown>(systemPrompt(langName(explainLang)), user, 0.3);
    if (!alive.current) return;
    setBusy(false);
    const r = clean(raw);
    if (!r) { setFailed(true); return; }
    haptic(); setRes(r); setSaved(false);
    markDone('writing', task === 'free' ? `free-${Date.now()}` : task, r.score);
  };

  const listen = async (t: string) => {
    if (playing) { stopSpeaking(); setPlaying(false); return; }
    setPlaying(true);
    await speak(t, { lang: 'en' });
    if (alive.current) setPlaying(false);
  };

  const rewrite = () => {
    if (!res) return;
    haptic(); stopSpeaking(); setPlaying(false);
    setRef(res.better); setRefOpen(false); setRes(null); setText(''); setNote(T.rewriteHint);
  };

  const saveWords = () => {
    if (!res?.words.length || saved) return;
    addVocab(res.words.map((w) => ({ word: w.word, meaning: w.meaning })));
    haptic(); setSaved(true);
  };


  return (
    <Screen back title={T.title}>
      <motion.div data-testid="writing-coach" variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-4 pb-8">
        <motion.div variants={item}>
          <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted mb-2">{T.pick}</div>
          <div className="flex flex-wrap gap-2">
            <Chip active={task === 'free'} onClick={() => setTask('free')} icon={<PenLine size={14} />}>{T.free}</Chip>
            {TASKS.map((t) => <Chip key={t.id} active={task === t.id} onClick={() => setTask(t.id)}>{t[lang]}</Chip>)}
          </div>
          <p className={`mt-3 text-[14px] text-muted leading-relaxed`} data-testid="writing-prompt">{prompt}</p>
        </motion.div>

        {ref && (
          <motion.div variants={item} className="glass rounded-[20px] p-3.5">
            <button onClick={() => { haptic(); setRefOpen((o) => !o); }} aria-expanded={refOpen} className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left font-display font-extrabold text-[14px] text-cyan">
              {T.reference}<ChevronDown size={18} className={`transition-transform ${refOpen ? 'rotate-180' : ''}`} />
            </button>
            {refOpen && <p className="mt-1 text-[15px] leading-relaxed text-ink/90">{ref}</p>}
          </motion.div>
        )}

        <motion.div variants={item} className="glass rounded-[20px] p-3.5">
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, MAX))} maxLength={MAX} rows={7} placeholder={T.placeholder} aria-label={T.placeholder}
            data-testid="writing-input" className="w-full bg-transparent resize-none outline-none text-[16px] leading-relaxed text-ink placeholder:text-muted" />
          <div className="mt-2 flex items-center justify-between gap-3">
            <button onClick={() => void dictate()} aria-label={T.speak} data-testid="writing-mic"
              className={`min-h-[52px] px-5 rounded-full flex items-center gap-2 font-display font-extrabold text-[15px] ${mic === 'listening' ? 'btn-mint' : 'bg-cyan/10 text-cyan'}`}>
              {mic === 'listening' ? <Square size={18} /> : mic === 'thinking' ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}
              {mic === 'listening' ? T.listening : mic === 'thinking' ? T.thinking : T.speak}
            </button>
            <span className="text-[12px] text-muted tabular-nums">{text.length}/{MAX}</span>
          </div>
        </motion.div>

        {note && <p role="status" className="text-[14px] text-amber">{note}</p>}

        {!res && (
          <motion.div variants={item}>
            <Button disabled={busy || mic !== 'idle' || !text.trim()} onClick={() => void check()} icon={busy ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />} data-testid="writing-check">
              {busy ? T.checking : T.check}
            </Button>
          </motion.div>
        )}

        {failed && !busy && (
          <div role="alert" className="glass rounded-[20px] p-4 flex flex-col gap-3">
            <p className="text-[14px] text-rose">{T.offline}</p>
            <Button variant="soft" icon={<RefreshCw size={16} />} onClick={() => void check()}>{T.retry}</Button>
          </div>
        )}

        <AnimatePresence>
          {res && (
            <motion.div key="result" variants={stagger} initial="hidden" animate="show" exit={{ opacity: 0 }} className="flex flex-col gap-3" data-testid="writing-result">
              <motion.div variants={item} className="glass rounded-[20px] p-4 flex items-center gap-4">
                <div className={`font-display font-extrabold text-[44px] leading-none tabular-nums ${res.score >= 75 ? 'text-mint' : res.score >= 50 ? 'text-amber' : 'text-rose'}`} data-testid="writing-score">{res.score}</div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] text-muted">{T.score} / 100</span>
                  {res.level && <Pill tone="accent">{T.level} {res.level}</Pill>}
                </div>
              </motion.div>

              <motion.div variants={item}>
                <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted mb-2">{T.fixes}</div>
                {res.fixes.length ? (
                  <div className="flex flex-col gap-2">
                    {res.fixes.map((f, i) => (
                      <div key={i} className="glass rounded-[20px] p-3.5">
                        <div className="text-[15px] leading-snug"><span className="line-through text-rose/90">{f.wrong}</span> <span className="text-muted">→</span> <span className="font-semibold text-mint">{f.right}</span></div>
                        {f.why && <p className="mt-1 text-[14px] text-muted leading-relaxed">{f.why}</p>}
                      </div>
                    ))}
                  </div>
                ) : <p className="text-[14px] text-mint">{T.noFixes}</p>}
              </motion.div>

              <motion.div variants={item} className="glass rounded-[20px] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted">{T.better}</div>
                  <button onClick={() => void listen(res.better)} className="min-h-[44px] px-4 rounded-full bg-cyan/10 text-cyan flex items-center gap-1.5 font-display font-extrabold text-[14px]">
                    {playing ? <Square size={16} /> : <Volume2 size={16} />}{playing ? T.stop : T.listen}
                  </button>
                </div>
                <p className="mt-2 text-[16px] leading-relaxed text-ink" data-testid="writing-better">{res.better}</p>
              </motion.div>

              {res.tip && (
                <motion.div variants={item} className="rounded-[20px] p-4 bg-amber/10 border border-amber/30">
                  <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-amber">{T.tip}</div>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink/90">{res.tip}</p>
                </motion.div>
              )}

              <motion.div variants={item} className="flex flex-col gap-2">
                <Button onClick={rewrite} icon={<PenLine size={18} />}>{T.rewrite}</Button>
                {res.words.length > 0 && (
                  <Button variant="soft" disabled={saved} onClick={saveWords} icon={saved ? <Check size={18} /> : <BookmarkPlus size={18} />} data-testid="writing-save">
                    {saved ? T.saved : `${T.save} (${res.words.length})`}
                  </Button>
                )}
                {res.words.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {res.words.map((w) => <span key={w.word} className="text-[13px] px-2.5 py-1 rounded-full bg-cyan/10 text-cyan">{w.word} · {w.meaning}</span>)}
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </Screen>
  );
}
