import { AnimatePresence, motion } from 'framer-motion';
import { Check, Mic, RotateCcw, Smartphone, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { maskMobile } from '@/components/BrandLine';
import { Aurora, Button, Card, Chip, Screen, Toggle, Wave, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { haptic, measuredLevel, useStore } from '@/lib/store';
import { ensureMic, listenOnce, stopListening } from '@/lib/voice';
import { useT } from '@/lib/i18n';
import { NAME_PROMPT, snapName } from '@/lib/names';
import { IS_APP } from '@/native';
import { StepBar } from './parts/OnboardParts';

type MicState = 'idle' | 'listening' | 'thinking' | 'miss' | 'denied' | 'down';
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
  const t = useT();
  const [params] = useSearchParams();
  const fromProfile = params.get('from') === 'profile';   // opened later from the profile to add or change the name
  const set = useStore((s) => s.set);
  const phone = useStore((s) => s.phone);
  const saved = useStore((s) => (s.guest ? '' : s.name));
  const dna = useStore((s) => s.dna);
  const [name, setName] = useState(saved);
  const [mic, setMic] = useState<MicState>('idle');
  const [options, setOptions] = useState<string[]>([]);   // "did you mean" picks for the last try, best first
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
    let heard: string;
    try { heard = await api.sttStrict(r.blob, 'auto', NAME_PROMPT); } catch { if (alive.current) setMic('down'); return; }
    const got = extractName(heard);
    if (!alive.current) return;
    if (!got) { setMic('miss'); return; }
    const snap = snapName(got);
    haptic(20); setName(snap.best); setOptions(snap.options.length > 1 ? snap.options : []); setMic('idle');
  };
  const saveWeekly = (v: boolean) => { setWeekly(v); try { localStorage.setItem(WEEKLY_KEY, v ? '1' : '0'); } catch { /* storage unavailable */ } };

  const hint = t(({ idle: name ? 'account.hint.named' : 'account.hint.idle', listening: 'account.hint.listening', thinking: 'account.hint.thinking', miss: 'account.hint.miss', denied: IS_APP ? 'account.hint.deniedApp' : 'account.hint.deniedWeb', down: 'account.hint.down' } as const)[mic]);
  const stuck = mic === 'miss' || mic === 'denied' || mic === 'down';
  // Nobody is held here: the name is optional and can be added later from the profile.
  const go = (withName: boolean) => {
    stopListening(false);
    if (withName) { set({ name, guest: false }); void api.saveProfile({ name }); } else set({ guest: false });
    if (fromProfile) { if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1); else navigate('/profile', { replace: true }); } else navigate(useStore.getState().onboarded ? '/home' : '/companion');
  };

  const earned = !fromProfile && dna && measuredLevel(dna) ? dna : null;
  const masked = maskMobile(phone);

  return (
    <Screen back
      footer={
        <Button disabled={!name} onClick={() => go(true)}>{fromProfile ? t('account.saveName') : t('account.saveContinue')}</Button>
      }>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        {!fromProfile && <StepBar step={6} />}

        <motion.div variants={item} className={fromProfile ? '' : '-mt-2'}>
          <h1 className="font-display font-extrabold text-[28px] leading-[1.15] tracking-tight text-ink">{fromProfile ? t('account.titleName') : t('account.title')}</h1>
          <p className="text-[15px] text-muted mt-1.5">{t('account.lead')}</p>
        </motion.div>

        {earned && (
          <motion.section variants={item} className="grad-btn rounded-[24px] px-4 py-3.5 flex items-center gap-3.5 shadow-glow" aria-label={t('account.earnedLabel')}>
            <span className="btn-mango shrink-0 w-14 h-14 rounded-[18px] grid place-items-center font-display font-extrabold text-[22px]">{earned.level}</span>
            <ul className="flex-1 min-w-0 grid grid-cols-2 gap-x-3 gap-y-1.5">
              {[t('account.earned.dna'), t('account.earned.scores'), t('account.earned.goal')].map((x) => (
                <li key={x} className="flex items-center gap-1.5 text-[13px] font-bold font-display min-w-0"><Check size={15} strokeWidth={3} className="text-mint shrink-0" aria-hidden /><span className="truncate">{x}</span></li>
              ))}
            </ul>
          </motion.section>
        )}

        <Card variants={item} glow={!!name} className="rounded-[24px] !p-5 flex flex-col items-center text-center">
          <div className="self-stretch flex items-center gap-3 text-left">
            <span className="w-11 h-11 rounded-[14px] grid place-items-center shrink-0 bg-cyan/10 text-cyan"><Mic size={20} /></span>
            <div className="min-w-0">
              <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted">{t('account.sayEyebrow')}</div>
              <div className="font-display font-extrabold text-[17px] text-ink">{t('account.sayTitle')}</div>
            </div>
          </div>
          <motion.button whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); void listen(); }} aria-label={mic === 'listening' ? t('language.micStop') : t('account.micSay')}
            className={`w-[76px] h-[76px] rounded-full grid place-items-center mt-5 transition-opacity ${mic === 'listening' ? 'btn-mint' : 'grad-btn lip'} ${mic === 'thinking' ? 'opacity-60' : ''}`}>
            {mic === 'listening' ? <Square size={26} /> : <Mic size={30} />}
          </motion.button>
          <div className="min-h-[56px] grid place-items-center mt-4">
            <AnimatePresence mode="wait">
              {mic === 'listening' ? <motion.div key="wave" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><Wave bars={22} height={36} /></motion.div>
                : name ? <motion.div key={name} initial={{ y: 8, scale: 0.96 }} animate={{ y: 0, scale: 1 }} exit={{ opacity: 0 }} transition={spring} className="font-display font-extrabold text-[40px] leading-tight tracking-tight text-ink">{name}</motion.div>
                  : null}
            </AnimatePresence>
          </div>
          <p className={`text-[14px] mt-1 max-w-[270px] ${stuck ? 'text-amber' : 'text-muted'}`} aria-live="polite">{hint}</p>
          {options.length > 1 && mic !== 'listening' && mic !== 'thinking' && (
            <div className="mt-3 flex flex-col items-center gap-2" data-testid="name-options">
              <span className="text-[13px] text-muted">{t('account.pickName')}</span>
              <div className="flex flex-wrap justify-center gap-2">
                {options.map((o) => (
                  <Chip key={o} active={o === name} onClick={() => { haptic(); setName(o); }}>{o}</Chip>
                ))}
              </div>
            </div>
          )}
          {(name || stuck) && mic !== 'listening' && mic !== 'thinking' && <Chip className="mt-4 !bg-cyan/10 !border-cyan/30 !text-cyan font-display !font-extrabold" icon={<RotateCcw size={15} />} onClick={() => void listen()}>{t('permission.retry')}</Chip>}
          {!name && !fromProfile && mic !== 'listening' && mic !== 'thinking' && (
            <button onClick={() => { haptic(); go(false); }} className={`min-h-[48px] mt-1 px-4 text-[14px] underline underline-offset-4 decoration-ink/20 ${stuck ? 'text-ink font-semibold' : 'text-muted'}`}>{t('account.noName')}</button>
          )}
        </Card>

        <motion.div variants={item} className="glass rounded-[24px] px-4 py-3.5 flex items-center gap-3">
          <span className="w-11 h-11 rounded-[14px] grid place-items-center shrink-0 bg-cyan/10 text-cyan"><Smartphone size={20} /></span>
          <div className="flex-1 min-w-0">
            <div className="font-display text-[11px] font-extrabold tracking-[0.08em] text-muted">{t('account.signedIn')}</div>
            <div className="font-display font-extrabold text-[17px] text-ink tabular-nums truncate">{masked || t('account.yourNumber')}</div>
          </div>
          <span className="shrink-0 px-2.5 py-1.5 rounded-[10px] bg-mint/15 text-mint text-[12px] font-display font-extrabold">{t('account.saved')}</span>
        </motion.div>

        <motion.div variants={item} className="hairline rounded-[20px] pl-4 pr-2 py-2 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-display font-extrabold text-[14px] text-ink">{t('account.weekly')}</div>
            <div className="text-[12px] text-muted">{t('account.weeklySub')}</div>
          </div>
          <Toggle on={weekly} onChange={saveWeekly} label={t('account.weekly')} />
        </motion.div>
      </motion.div>
    </Screen>
  );
}
