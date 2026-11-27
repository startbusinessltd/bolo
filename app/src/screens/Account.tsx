import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Mic, RotateCcw, Smartphone, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { maskMobile } from '@/components/BrandLine';
import { Aurora, Button, Card, Chip, Screen, Toggle, Wave, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { haptic, useStore } from '@/lib/store';
import { ensureMic, listenOnce, stopListening } from '@/lib/voice';
import { Heading } from './parts/OnboardParts';

type MicState = 'idle' | 'listening' | 'thinking' | 'miss' | 'denied';
const WEEKLY_KEY = 'bolo-weekly-summary'; // no store field for this yet (see report)

/** "Hi, my name is sandeep kumar." -> "Sandeep Kumar" */
function extractName(text: string): string {
  let t = text.normalize('NFC').replace(/[.,!?।"“”()]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(hi|hello|hey|namaste|नमस्ते)\s+/i, '')
    .replace(/^(my name is|my name's|i am|i'm|im|this is|it's|it is|call me|mera naam|mera nam|मेरा नाम)\s+/i, '')
    .replace(/\s+(है|hai|hoon|hun|हूँ|हूं)$/i, '');
  return t.split(' ').filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase() + w.slice(1).toLocaleLowerCase()).join(' ').slice(0, 24);
}

export default function Account() {
  const navigate = useNavigate();
  const set = useStore((s) => s.set);
  const phone = useStore((s) => s.phone);
  const saved = useStore((s) => (s.guest ? '' : s.name));
  const [name, setName] = useState(saved);
  const [mic, setMic] = useState<MicState>('idle');
  const [weekly, setWeekly] = useState(() => { try { return localStorage.getItem(WEEKLY_KEY) !== '0'; } catch { return true; } });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopListening(false); }; }, []);

  const listen = async () => {
    if (mic === 'listening') { stopListening(true); return; }
    if (mic === 'thinking') return;
    if (!(await ensureMic())) { if (alive.current) setMic('denied'); return; }
    setMic('listening');
    const r = await listenOnce({ noSpeechMs: 6000, maxMs: 7000 });
    if (!alive.current) return;
    if (!r.blob) { setMic('miss'); return; }
    setMic('thinking');
    const got = extractName(await api.stt(r.blob, 'auto'));
    if (!alive.current) return;
    if (!got) { setMic('miss'); return; }
    haptic(20); setName(got); setMic('idle');
  };
  const saveWeekly = (v: boolean) => { setWeekly(v); try { localStorage.setItem(WEEKLY_KEY, v ? '1' : '0'); } catch { /* storage unavailable */ } };

  const hint = { idle: name ? 'Nice to meet you.' : 'Tap the mic and say your first name.', listening: 'Listening… tap to finish.', thinking: 'Got it, one second…', miss: 'Didn’t catch that. Tap and say it again.', denied: 'Mic is off. Allow it in your browser settings, then tap again.' }[mic];

  return (
    <Screen back
      footer={
        <Button disabled={!name} icon={<ArrowRight size={20} />} onClick={() => { set({ name, guest: false }); void api.saveProfile({ name }); navigate('/companion'); }}>Continue</Button>
      }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6">
        <Heading lead="No forms, no typing">Save your <em>progress</em></Heading>

        <Card variants={item} glow={!!name} className="flex flex-col items-center text-center !py-6">
          <div className="self-start font-display font-bold text-[16px] text-ink">Say your name</div>
          <motion.button whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); void listen(); }} aria-label={mic === 'listening' ? 'Stop listening' : 'Say your name'}
            className={`w-[76px] h-[76px] rounded-full grid place-items-center grad-btn mt-5 transition-opacity ${mic === 'thinking' ? 'opacity-60' : ''}`}>
            {mic === 'listening' ? <Square size={26} /> : <Mic size={30} />}
          </motion.button>
          <div className="min-h-[56px] grid place-items-center mt-4">
            <AnimatePresence mode="wait">
              {mic === 'listening' ? <motion.div key="wave" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><Wave bars={22} height={36} /></motion.div>
                : name ? <motion.div key={name} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring} className="font-display font-extrabold text-[40px] leading-tight tracking-tight text-ink">{name}</motion.div>
                  : null}
            </AnimatePresence>
          </div>
          <p className={`text-[14px] mt-1 max-w-[260px] ${mic === 'miss' || mic === 'denied' ? 'text-amber' : 'text-muted'}`} aria-live="polite">{hint}</p>
          {name && mic !== 'listening' && mic !== 'thinking' && <Chip className="mt-4" icon={<RotateCcw size={15} />} onClick={() => void listen()}>Try again</Chip>}
        </Card>

        <Card variants={item} className="mt-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-[16px] text-ink">Weekly progress summary</div>
            <div className="text-[13px] text-muted">A short recap every Sunday.</div>
          </div>
          <Toggle on={weekly} onChange={saveWeekly} label="Weekly progress summary" />
        </Card>

        <motion.p variants={item} className="flex items-center justify-center gap-2 text-[13px] text-muted mt-5"><Smartphone size={14} />{maskMobile(phone) ? `Signed in as ${maskMobile(phone)}` : 'Signed in with your mobile number'}</motion.p>
      </motion.div>
    </Screen>
  );
}
