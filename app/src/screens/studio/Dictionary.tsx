// Learning Studio: Dictionary. Type or say a word; Bolo gives a simple meaning in the learner's language, English
// meaning, Indian everyday examples, synonyms and the closest Hindi word. Results are kept on this phone ('bolo-dict',
// latest 200) so repeat lookups are instant and work offline.
import { AnimatePresence, motion } from 'framer-motion';
import { BookmarkPlus, Check, Loader2, Mic, RefreshCw, Search, Square, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, Pill, Screen, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { langName } from '@/lib/data';
import { useUiLang } from '@/lib/i18n';
import { haptic, useStore } from '@/lib/store';
import { markDone } from '@/lib/studio/progress';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';

const KEY = 'bolo-dict';
const KEEP = 200;

const TXT = {
  en: {
    title: 'Dictionary', placeholder: 'Type or say a word', search: 'Search', clear: 'Clear', speak: 'Say a word', listening: 'Listening…', // i18n-ok: own en/hi table, picked by the app language
    micOff: 'The mic is off. Allow it in your browser, or type instead.', missed: 'I did not catch that. Try again.',
    recent: 'RECENT SEARCHES', empty: 'Look up any English word or short phrase. Tap the mic to say it.', // i18n-ok: own en/hi table, picked by the app language
    looking: 'Looking it up…', notFound: 'Not found, check the spelling.', offline: 'Could not look it up right now. Check your internet and try again.', retry: 'Try again',
    meaning: 'MEANING', english: 'IN SIMPLE ENGLISH', examples: 'EXAMPLES', synonyms: 'SIMILAR WORDS', hindi: 'IN HINDI', listen: 'Listen', save: 'Save word', saved: 'Saved',
  },
  hi: {
    title: 'शब्दकोश', placeholder: 'शब्द लिखें या बोलें', search: 'खोजें', clear: 'साफ़ करें', speak: 'शब्द बोलें', listening: 'सुन रहा हूँ…', // i18n-ok: own en/hi table, picked by the app language
    micOff: 'माइक बंद है। ब्राउज़र में अनुमति दें, या टाइप करें।', missed: 'समझ नहीं आया। फिर से बोलें।',
    recent: 'हाल की खोजें', empty: 'कोई भी अंग्रेज़ी शब्द या छोटा वाक्यांश खोजें। बोलने के लिए माइक दबाएँ।', // i18n-ok: own en/hi table, picked by the app language
    looking: 'खोज रहा हूँ…', notFound: 'नहीं मिला, स्पेलिंग जाँचें।', offline: 'अभी खोज नहीं हो पाई। इंटरनेट देखें और फिर कोशिश करें।', retry: 'फिर कोशिश करें',
    meaning: 'मतलब', english: 'आसान अंग्रेज़ी में', examples: 'उदाहरण', synonyms: 'मिलते-जुलते शब्द', hindi: 'हिंदी में', listen: 'सुनें', save: 'शब्द सहेजें', saved: 'सहेजा गया',
  },
};

export interface DictEntry { word: string; pos: string; ipa: string; meaning: string; meaningEn: string; examples: string[]; synonyms: string[]; hindiWord: string }
/** Cache entry: the result plus which explain language its meaning is in. */
interface Cached extends DictEntry { ml: string; at: number }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
function readCache(): Record<string, Cached> {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function writeCache(key: string, e: Cached) {
  const all = { ...readCache(), [key]: e };
  const keep = Object.entries(all).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, KEEP);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep))); } catch { /* storage full or off */ }
}
const recentWords = () => Object.entries(readCache()).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 12).map(([k]) => k);

const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const strs = (v: unknown, max: number, n = 200) => (Array.isArray(v) ? v.map((x) => str(x, n)).filter(Boolean).slice(0, max) : []);
function clean(raw: unknown, asked: string): DictEntry | 'notfound' | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.notFound === true) return 'notfound';
  const meaning = str(r.meaning), meaningEn = str(r.meaningEn);
  if (!meaning && !meaningEn) return null;
  return {
    word: str(r.word, 60) || asked, pos: str(r.pos, 30), ipa: str(r.ipa, 60).replace(/^\/|\/$/g, ''), meaning: meaning || meaningEn, meaningEn,
    examples: strs(r.examples, 2), synonyms: strs(r.synonyms, 4, 40), hindiWord: str(r.hindiWord, 60),
  };
}

function systemPrompt(explain: string) {
  return [
    'You are a friendly English dictionary for Indian language learners (students and job seekers). The user gives one English word or short phrase.',
    'Reply with JSON only, exactly this shape:',
    '{"word": "<the word, correctly spelled>", "pos": "noun|verb|adjective|adverb|phrase|...", "ipa": "<IPA without slashes>", "meaning": "<simple meaning>", "meaningEn": "<simple English meaning>", "examples": ["<sentence>", "<sentence>"], "synonyms": ["<word>"], "hindiWord": "<closest Hindi word in Devanagari>"}',
    `Write "meaning" in ${explain}, in simple everyday words. "meaningEn" is short, simple English. Give exactly 2 short examples from everyday Indian life (college, office, home, market, train). Up to 4 common synonyms.`,
    'If the spelling is slightly wrong, use the correct word. If the input is not a real English word or phrase, reply {"notFound": true}.',
  ].join('\n');
}

type Mic = 'idle' | 'listening' | 'thinking';

export default function Dictionary() {
  const lang = useUiLang();
  const T = TXT[lang];
  const explainLang = useStore((s) => s.explainLang);
  const addVocab = useStore((s) => s.addVocab);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [mic, setMic] = useState<Mic>('idle');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'none' | 'notfound' | 'failed'>('none');
  const [res, setRes] = useState<DictEntry | null>(null);
  const [saved, setSaved] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => recentWords());
  const [lastAsked, setLastAsked] = useState('');
  const alive = useRef(true);
  const seq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); stopSpeaking(); }; }, []);

  const lookup = async (input: string) => {
    const key = norm(input);
    if (!key) return;
    stopSpeaking(); setQ(key); setNote(''); setState('none'); setSaved(false); setLastAsked(key);
    const my = ++seq.current;
    const hit = readCache()[key];
    if (hit && hit.ml === explainLang) {
      setRes(hit); writeCache(key, { ...hit, at: Date.now() }); setRecent(recentWords()); markDone('dictionary', hit.word.toLowerCase());
      return;
    }
    setRes(null); setBusy(true);
    const raw = await api.generate<unknown>(systemPrompt(langName(explainLang)), `Word: ${key}`, 0.2, 'dict');
    if (!alive.current || my !== seq.current) return;
    setBusy(false);
    const r = clean(raw, key);
    if (r === 'notfound') { setState('notfound'); return; }
    if (!r) {
      if (hit) { setRes(hit); return; }        // offline, but an older answer (other explain language) is better than none
      setState('failed'); return;
    }
    haptic(); setRes(r);
    writeCache(key, { ...r, ml: explainLang, at: Date.now() }); setRecent(recentWords());
    markDone('dictionary', r.word.toLowerCase());
  };

  const voice = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic === 'thinking') return;
    stopSpeaking();
    if (!(await ensureMic())) { setNote(T.micOff); return; }
    if (!alive.current) return;
    setMic('listening'); setNote('');
    const r = await listenOnce({ noSpeechMs: 5000, maxMs: 6000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('idle'); if (r.reason !== 'cancel') setNote(T.missed); return; }
    setMic('thinking');
    const said = await api.stt(r.blob, 'en');
    if (!alive.current) return;
    setMic('idle');
    // the first word, or a short phrase (up to 3 words) when that is what was said
    const words = norm(said.split(/[.,!?;:]/)[0] || '').split(' ').filter(Boolean).slice(0, 3);
    if (!words.length) { setNote(T.missed); return; }
    void lookup(words.join(' '));
  };

  const save = () => {
    if (!res || saved) return;
    addVocab([{ word: res.word, meaning: res.meaning, ...(res.examples[0] ? { example: res.examples[0] } : {}) }]);
    haptic(); setSaved(true);
  };

  const Listen = ({ text, label }: { text: string; label: string }) => (
    <button onClick={() => { haptic(); stopSpeaking(); void speak(text, { lang: 'en' }); }} aria-label={`${label}: ${text}`}
      className="w-11 h-11 shrink-0 grid place-items-center rounded-full bg-cyan/10 text-cyan"><Volume2 size={18} /></button>
  );
  const Label = ({ children }: { children: string }) => <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted mb-1.5">{children}</div>;

  return (
    <Screen back title={T.title}>
      <motion.div data-testid="dictionary" variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-4 pb-8">
        <motion.form variants={item} onSubmit={(e) => { e.preventDefault(); void lookup(q); }} className="glass rounded-[20px] p-2 flex items-center gap-2">
          <Search size={18} className="text-muted ml-2 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value.slice(0, 40))} placeholder={T.placeholder} aria-label={T.placeholder} enterKeyHint="search"
            autoCapitalize="none" autoCorrect="off" spellCheck={false} data-testid="dict-input"
            className="flex-1 min-w-0 min-h-[44px] bg-transparent outline-none text-[16px] text-ink placeholder:text-muted" />
          {q && <button type="button" onClick={() => { setQ(''); setRes(null); setState('none'); setNote(''); }} aria-label={T.clear} className="w-11 h-11 grid place-items-center text-muted"><X size={18} /></button>}
          <button type="button" onClick={() => void voice()} aria-label={T.speak} data-testid="dict-mic"
            className={`w-12 h-12 shrink-0 grid place-items-center rounded-full ${mic === 'listening' ? 'btn-mint' : 'bg-cyan/10 text-cyan'}`}>
            {mic === 'listening' ? <Square size={18} /> : mic === 'thinking' ? <Loader2 size={18} className="animate-spin" /> : <Mic size={20} />}
          </button>
        </motion.form>

        {mic === 'listening' && <p role="status" className="text-[14px] text-mint">{T.listening}</p>}
        {note && <p role="status" className="text-[14px] text-amber">{note}</p>}

        {!q.trim() && !res && (
          <motion.div variants={item}>
            {recent.length ? (
              <>
                <Label>{T.recent}</Label>
                <div className="flex flex-wrap gap-2">{recent.map((w) => <Chip key={w} onClick={() => void lookup(w)}>{w}</Chip>)}</div>
              </>
            ) : <p className="text-[14px] text-muted leading-relaxed">{T.empty}</p>}
          </motion.div>
        )}

        {busy && <div role="status" className="flex items-center gap-2 text-[14px] text-muted"><Loader2 size={16} className="animate-spin" />{T.looking}</div>}
        {state === 'notfound' && <p role="status" className="text-[14px] text-amber" data-testid="dict-notfound">{T.notFound}</p>}
        {state === 'failed' && (
          <div role="alert" className="glass rounded-[20px] p-4 flex flex-col gap-3">
            <p className="text-[14px] text-rose">{T.offline}</p>
            <Button variant="soft" icon={<RefreshCw size={16} />} onClick={() => void lookup(lastAsked || q)}>{T.retry}</Button>
          </div>
        )}

        <AnimatePresence mode="popLayout">
          {res && (
            <motion.div key={res.word} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="glass rounded-[20px] p-4 flex flex-col gap-4" data-testid="dict-result">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-display font-extrabold text-[30px] leading-tight text-ink break-words">{res.word}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {res.pos && <Pill tone="accent">{res.pos}</Pill>}
                    {res.ipa && <span className="text-[14px] text-muted">/{res.ipa}/</span>}
                  </div>
                </div>
                <Listen text={res.word} label={T.listen} />
              </div>

              <div><Label>{T.meaning}</Label><p className="text-[16px] leading-relaxed text-ink">{res.meaning}</p></div>
              {res.meaningEn && res.meaningEn !== res.meaning && <div><Label>{T.english}</Label><p className="text-[15px] leading-relaxed text-ink/90">{res.meaningEn}</p></div>}
              {res.hindiWord && !res.meaning.includes(res.hindiWord) && <div><Label>{T.hindi}</Label><p className="text-[16px] text-ink">{res.hindiWord}</p></div>}

              {res.examples.length > 0 && (
                <div>
                  <Label>{T.examples}</Label>
                  <div className="flex flex-col gap-2">
                    {res.examples.map((ex) => (
                      <div key={ex} className="flex items-center gap-2 rounded-2xl bg-ink/5 p-2.5 pl-3.5">
                        <p className="flex-1 text-[15px] leading-relaxed text-ink/90">{ex}</p>
                        <Listen text={ex} label={T.listen} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {res.synonyms.length > 0 && (
                <div>
                  <Label>{T.synonyms}</Label>
                  <div className="flex flex-wrap gap-2">{res.synonyms.map((s) => <Chip key={s} onClick={() => void lookup(s)}>{s}</Chip>)}</div>
                </div>
              )}

              <Button variant={saved ? 'soft' : 'primary'} disabled={saved} onClick={save} icon={saved ? <Check size={18} /> : <BookmarkPlus size={18} />} data-testid="dict-save">
                {saved ? T.saved : T.save}
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </Screen>
  );
}
