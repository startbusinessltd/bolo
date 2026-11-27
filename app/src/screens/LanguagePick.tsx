import { motion } from 'framer-motion';
import { ArrowRight, Mic, Square, Users, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Chip, Pill, Screen, Segmented, Wave, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { LANGUAGES, langByCode, type LangCode, type Language } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { Heading, StepBar } from './parts/OnboardParts';

type Tab = 'popular' | 'indian' | 'all';
type MicState = 'idle' | 'listening' | 'thinking' | 'miss' | 'denied';

// Common spellings speech-to-text returns for language names.
const ALIASES: Partial<Record<LangCode, string[]>> = {
  hi: ['हिंदी', 'हिन्दी'], es: ['espanol', 'spanish', 'स्पेनिश'], fr: ['francais', 'french', 'फ्रेंच'], de: ['german', 'जर्मन'],
  ja: ['japanese', 'nihongo', 'जापानी'], ko: ['korean', 'hangug', 'कोरियन'], ar: ['arabic', 'अरबी'], en: ['angrezi', 'अंग्रेजी', 'अंग्रेज़ी', 'इंग्लिश'],
  ta: ['तमिल'], te: ['तेलुगु', 'तेलुगू'], bn: ['bangla', 'बंगाली', 'बांग्ला'], mr: ['मराठी'], kn: ['कन्नड़', 'कन्नड'], gu: ['गुजराती'], ml: ['मलयालम'], pa: ['पंजाबी'],
};
function matchLanguage(text: string): Language | null {
  const t = text.normalize('NFC').toLowerCase();
  if (!t.trim()) return null;
  return LANGUAGES.find((l) => [l.name, l.native, ...(ALIASES[l.code] ?? [])].some((n) => t.includes(n.normalize('NFC').toLowerCase()))) ?? null;
}

export default function LanguagePick() {
  const navigate = useNavigate();
  const set = useStore((s) => s.set);
  const explainLang = useStore((s) => s.explainLang);
  const [tab, setTab] = useState<Tab>('popular');
  const [sel, setSel] = useState<LangCode | null>(null);
  const [mic, setMic] = useState<MicState>('idle');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); stopSpeaking(); }; }, []);

  const list = LANGUAGES.filter((l) => tab === 'all' || l.group === tab);
  const chosen = sel ? langByCode(sel) : null;

  const pick = (l: Language) => { setSel(l.code); void speak(l.hello, { lang: l.code }); };

  const sayIt = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic === 'thinking') return;
    stopSpeaking();
    if (!(await ensureMic())) { if (alive.current) setMic('denied'); return; }
    setMic('listening');
    const r = await listenOnce({ noSpeechMs: 6000, maxMs: 8000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('miss'); return; }
    setMic('thinking');
    const text = await api.stt(r.blob, 'auto');
    if (!alive.current) return;
    const hit = matchLanguage(text);
    if (!hit) { setMic('miss'); return; }
    haptic(20);
    if (tab !== 'all' && hit.group !== tab) setTab('all');
    setMic('idle'); pick(hit);
  };

  const next = () => {
    if (!sel) return;
    stopSpeaking();
    const swap: LangCode = sel === 'hi' ? 'en' : 'hi';
    set(explainLang === sel ? { learnLang: sel, explainLang: swap } : { learnLang: sel });
    navigate('/goal');
  };

  const micLabel = { idle: 'Say it', listening: 'Listening… tap to stop', thinking: 'Finding it…', miss: 'Didn’t catch it — say it again', denied: 'Mic is off — tap a tile' }[mic];

  return (
    <Screen back footer={<Button disabled={!chosen} icon={chosen ? <ArrowRight size={20} /> : undefined} onClick={next}>{chosen ? `Continue with ${chosen.name}` : 'Pick a language'}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar value={25} step={1} />
        <Heading lead="Pick one to hear it">Your <em>language</em></Heading>

        <motion.div variants={item} className="flex items-center gap-3 mb-3 min-h-[44px]">
          <Chip active={mic === 'listening'} onClick={() => void sayIt()} icon={mic === 'listening' ? <Square size={14} /> : <Mic size={16} />} className={mic === 'miss' || mic === 'denied' ? '!border-amber/50 !text-amber' : ''}>{micLabel}</Chip>
          {mic === 'listening' && <Wave bars={14} height={30} />}
        </motion.div>

        <motion.div variants={item} className="mb-3">
          <Segmented<Tab> id="lang-tab" value={tab} onChange={setTab} options={[{ value: 'popular', label: 'Popular' }, { value: 'indian', label: 'Indian' }, { value: 'all', label: 'All' }]} />
        </motion.div>

        <motion.div key={tab} variants={stagger} initial="hidden" animate="show" className="grid grid-cols-2 gap-3">
          {list.map((l) => {
            const on = l.code === sel;
            return (
              <motion.button key={l.code} variants={item} whileTap={{ scale: 0.96 }} onClick={() => { haptic(); pick(l); }} aria-pressed={on} aria-label={`${l.name}, ${l.learners} learners`}
                className={`glass rounded-xl3 p-4 text-left min-h-[168px] flex flex-col transition-colors ${on ? '!border-cyan' : ''}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className={`w-10 h-10 rounded-full grid place-items-center font-display font-bold text-[13px] shrink-0 ${on ? 'grad-btn' : 'bg-cyan/15 text-cyan'}`}>{l.tag}</span>
                  {on && <Volume2 size={18} className="text-cyan" />}
                </div>
                <div className="font-display font-bold text-[20px] text-ink leading-tight mt-3 truncate">{l.native}</div>
                <div className="text-[13px] text-muted">{l.name}</div>
                <div className="flex items-center gap-1 text-[12px] text-dim mt-1"><Users size={12} />{l.learners} learners</div>
                {l.mithi && <div className="mt-auto pt-2.5"><Pill tone="accent">Mithi voice</Pill></div>}
              </motion.button>
            );
          })}
        </motion.div>
      </motion.div>
    </Screen>
  );
}
