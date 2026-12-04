import { motion } from 'framer-motion';
import { ArrowRight, Check, Mic, Play, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flag } from '@/components/Flag';
import { Aurora, Button, Screen, Wave, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { LANGUAGES, langByCode, type LangCode, type Language } from '@/lib/data';
import { haptic, useStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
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

/** True when the phone can speak but reports no voice at all for this language. (Unknown / not loaded yet = false.) */
function noPhoneVoice(code: string): boolean {
  try {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth) return false;
    const vs = synth.getVoices();
    return vs.length > 0 && !vs.some((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === code);
  } catch { return false; }
}

export default function LanguagePick() {
  const navigate = useNavigate();
  const t = useT();
  // A language's name is not translated: English UI shows the English name, other UIs the language's own name.
  const nm = (l: Language) => (t.lang === 'en' ? l.name : l.native);
  const set = useStore((s) => s.set);
  const explainLang = useStore((s) => s.explainLang);
  // Start on the language already saved in the store, so the hero and the checked row show straight away.
  const [sel, setSel] = useState<LangCode | null>(() => useStore.getState().learnLang ?? null);
  const [tab, setTab] = useState<Tab>(() => { const l = sel ? LANGUAGES.find((x) => x.code === sel) : null; return !l ? 'popular' : l.group === 'popular' || l.group === 'indian' ? l.group : 'all'; });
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

  const micLabel = { idle: '', listening: t('language.mic.listening'), thinking: t('language.mic.thinking'), miss: t('language.mic.miss'), denied: t('language.mic.denied') }[mic];

  // A true fact about each language instead of a learner count: which voice reads it aloud.
  const voiceTag = (l: Language) => t(l.mithi ? 'language.tag.mithi' : noPhoneVoice(l.code) ? 'language.tag.missing' : 'language.tag.phone');

  const tabs: { value: Tab; label: string }[] = [{ value: 'popular', label: t('language.tab.popular') }, { value: 'indian', label: t('language.tab.indian') }, { value: 'all', label: t('language.tab.all') }];

  return (
    <Screen back footer={<Button disabled={!chosen} icon={chosen ? <ArrowRight size={20} /> : undefined} onClick={next}>{chosen ? t('language.start', { name: nm(chosen) }) : t('language.pick')}</Button>}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <StepBar step={1} />

        {/* Title + say-it mic */}
        <motion.div variants={item} className="flex items-end justify-between gap-3 mb-2">
          <Heading className="">{t.rich('language.title')}</Heading>
          <motion.button whileTap={{ scale: 0.94 }} onClick={() => { haptic(); void sayIt(); }} aria-label={mic === 'listening' ? t('language.micStop') : t('language.micSay')} aria-pressed={mic === 'listening'}
            className={`shrink-0 w-[52px] h-[52px] rounded-[18px] grid place-items-center ${mic === 'listening' ? 'btn-coral' : 'grad-btn lip'}`}>
            {mic === 'listening' ? <Square size={18} fill="currentColor" /> : <Mic size={24} strokeWidth={2.3} />}
          </motion.button>
        </motion.div>
        <div aria-live="polite" className="min-h-[28px] flex items-center gap-3 mb-2">
          {mic !== 'idle' && <span className={`text-[13px] font-semibold ${mic === 'miss' || mic === 'denied' ? 'text-amber' : 'text-muted'}`}>{micLabel}</span>}
          {mic === 'listening' && <Wave bars={14} height={24} />}
        </div>

        {/* Selected language hero */}
        <motion.div variants={item} className="mb-4">
          <motion.div key={chosen?.code ?? 'none'} initial={{ scale: 0.95, opacity: 0.5 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="grad-btn lip rounded-xl3 min-h-[150px] p-[18px] flex items-center gap-4 overflow-hidden">
            {chosen ? (
              <>
                <span className="shrink-0 rounded-full ring-[5px] ring-white/25 shadow-[0_10px_24px_rgb(0_0_0/0.25)]"><Flag code={chosen.code} tag={chosen.tag} size={76} className="!ring-0" /></span>
                <div className="min-w-0 flex-1 flex flex-col items-start gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/20 text-white text-[11px] font-extrabold tracking-[0.06em] uppercase [html[lang=hi]_&]:text-[13px] [html[lang=hi]_&]:tracking-normal"><Volume2 size={12} aria-hidden />{voiceTag(chosen)}</span>
                  <div className="font-display font-extrabold text-[24px] leading-tight text-white truncate max-w-full">{chosen.native}</div>
                  <button onClick={() => { haptic(); void speak(chosen.hello, { lang: chosen.code }); }} aria-label={t('language.hear', { hello: chosen.hello })}
                    className="max-w-full inline-flex items-center gap-2 min-h-[40px] pl-1 pr-3 rounded-full bg-black/25 text-white">
                    <span className="shrink-0 w-8 h-8 rounded-full bg-white text-cyan grid place-items-center"><Play size={12} fill="currentColor" /></span>
                    <span className="text-[14px] font-bold truncate">{chosen.hello}</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="shrink-0 w-[76px] h-[76px] rounded-full bg-white/15 ring-[5px] ring-white/10 grid place-items-center text-white"><Volume2 size={30} /></span>
                <div className="min-w-0">
                  <div className="font-display font-extrabold text-[22px] leading-tight text-white">{t('language.pickToHear')}</div>
                  <p className="text-[14px] text-white/80 mt-1">{t('language.pickToHearSub')}</p>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>

        {/* Group tabs */}
        <motion.div variants={item} className="flex gap-1 p-1 rounded-2xl bg-ink/5 mb-3" role="radiogroup" aria-label={t('language.groupLabel')}>
          {tabs.map((t) => (
            <button key={t.value} role="radio" aria-checked={tab === t.value} onClick={() => { haptic(); setTab(t.value); }}
              className={`flex-1 min-h-[44px] rounded-[13px] font-display font-extrabold text-[14px] transition-colors ${tab === t.value ? 'bg-ink text-bg' : 'text-muted'}`}>{t.label}</button>
          ))}
        </motion.div>

        {/* Language list */}
        <motion.div key={tab} variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2">
          {list.map((l) => {
            const on = l.code === sel;
            return (
              <motion.button key={l.code} variants={item} whileTap={{ scale: 0.98 }} onClick={() => { haptic(); pick(l); }} aria-pressed={on} aria-label={t('language.rowAria', { name: nm(l), voice: voiceTag(l) })}
                className={`w-full min-h-[64px] flex items-center gap-3.5 pl-2.5 pr-3.5 py-2.5 rounded-[20px] text-left border-2 transition-colors ${on ? 'bg-cyan/10 border-cyan' : 'glass !border-transparent'}`}>
                <Flag code={l.code} tag={l.tag} size={40} />
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="font-display font-extrabold text-[17px] text-ink leading-tight truncate">{l.native}</span>
                  <span className="text-[13px] font-semibold text-muted">{l.name}</span>
                </span>
                {on ? <span className="shrink-0 w-7 h-7 rounded-full bg-mint text-bg grid place-items-center"><Check size={15} strokeWidth={3.2} /></span>
                  : l.mithi ? <span className="shrink-0 px-2.5 py-1 rounded-full bg-cyan/10 text-cyan text-[11px] font-extrabold [html[lang=hi]_&]:text-[13px]">{t('language.tag.mithi')}</span>
                  : noPhoneVoice(l.code) ? <span title={t('language.tag.missingTip')} aria-label={t('language.tag.missingTip')} className="shrink-0 px-2.5 py-1 rounded-full bg-amber/10 text-amber text-[11px] font-extrabold [html[lang=hi]_&]:text-[13px]">{t('language.tag.missing')}</span>
                  : <span title={t('language.tag.phoneTip')} aria-label={t('language.tag.phoneTip')} className="shrink-0 px-2.5 py-1 rounded-full bg-ink/5 text-muted text-[11px] font-extrabold [html[lang=hi]_&]:text-[13px]">{t('language.tag.phone')}</span>}
              </motion.button>
            );
          })}
        </motion.div>
      </motion.div>
    </Screen>
  );
}
