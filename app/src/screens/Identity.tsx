import { motion } from 'framer-motion';
import { ArrowRight, Check, EyeOff, Lock, PhoneCall, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Aurora, Button, Card, Chip, Dots, IconBadge, Pill, Screen, Skeleton, Title, Toggle, item, spring, stagger } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { AVATARS, GENDERS, INTERESTS } from '@/lib/data';
import { haptic, useStore, type Gender } from '@/lib/store';
import { SectionLabel } from './parts/OnboardParts';
import { Avatar, CorrectionList } from './parts/IdentityParts';

const MAX_INTERESTS = 6;
const FIRST = ['Talk', 'Fluent', 'Chatty', 'Bright', 'Word', 'Speak', 'Lingo', 'Happy', 'Clever', 'Swift'];
const SECOND = ['Star', 'Soul', 'Fox', 'Wave', 'Spark', 'Owl', 'Pilot', 'Sage', 'Tiger', 'Echo'];
const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

/** Offline candidates such as TalkStar27. The server still validates the chosen one on save. */
function localNames(realName: string, count = 6): string[] {
  const avoid = realName.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  const out: string[] = [];
  for (let tries = 0; out.length < count && tries < 80; tries++) {
    const name = `${pick(FIRST)}${pick(SECOND)}${10 + Math.floor(Math.random() * 90)}`;
    if (!out.includes(name) && !avoid.some((w) => name.toLowerCase().includes(w))) out.push(name);
  }
  return out;
}

export default function Identity() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get('from');
  const realName = useStore((s) => s.name);
  const correctionMode = useStore((s) => s.settings.correctionMode);
  const setSettings = useStore((s) => s.setSettings);

  const [step, setStep] = useState(0);
  // a username the server no longer accepts (it now contains the real name) is not offered again
  const [mustRename] = useState(() => useStore.getState().needsUsername);
  const [current] = useState(() => (mustRename ? '' : useStore.getState().username));
  const [picked, setPicked] = useState(current);
  const [avatar, setAvatar] = useState(() => useStore.getState().avatar || 'a1');
  const [gender, setGender] = useState<Gender>(() => useStore.getState().gender);
  const [adult, setAdult] = useState(() => useStore.getState().adult);
  const [interests, setInterests] = useState<string[]>(() => useStore.getState().interests.slice(0, MAX_INTERESTS));
  const [names, setNames] = useState<string[] | null>(null);   // null = loading
  const [local, setLocal] = useState(false);                    // names were made on the device
  const [notice, setNotice] = useState(mustRename ? 'Your username now contains your real name. Please pick a new one.' : '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  const loadNames = useCallback(async () => {
    setNames(null);
    const got = await api.suggestUsernames();   // resolves to [] when the call fails
    if (!alive.current) return;
    if (got.length) { setNames(got); setLocal(false); } else { setNames(localNames(useStore.getState().name)); setLocal(true); }
  }, []);
  useEffect(() => { alive.current = true; void loadNames(); return () => { alive.current = false; }; }, [loadNames]);

  const finish = () => {
    const st = useStore.getState();
    if (!st.onboarded) { st.set({ onboarded: true }); navigate('/home', { replace: true }); }
    else if (from === 'community') navigate('/community', { replace: true });
    else if (from === 'profile') navigate(-1);
    else navigate('/home', { replace: true });
  };

  const save = async () => {
    if (saving) return;
    setSaving(true); setFailed(false);
    const st = useStore.getState();
    try {
      await api.saveMe({ username: picked, avatar, adult, interests, learnLang: st.learnLang, level: st.dna?.level || 'B1', ...(gender ? { gender } : {}) });
      if (alive.current) finish();
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'USERNAME_TAKEN' || code === 'BAD_USERNAME') {
        st.set({ avatar, gender, adult, interests });
        setPicked('');
        setNotice(code === 'USERNAME_TAKEN' ? 'Someone just took that name. Here are fresh ones.' : 'That name is not allowed. Please pick another.');
        setStep(0);
        void loadNames();
      } else {
        // offline or server trouble: keep the choices on this device so nothing is lost
        st.set({ username: picked, avatar, gender, adult, interests, pendingIdentity: true });
        setFailed(true);
      }
    } finally { if (alive.current) setSaving(false); }
  };

  const toggleInterest = (name: string) => setInterests((all) => (all.includes(name) ? all.filter((x) => x !== name) : all.length >= MAX_INTERESTS ? all : [...all, name]));
  const back = () => { if (saving) return; if (step > 0) { setFailed(false); setStep(step - 1); } else navigate(-1); };
  const shown = names ? (current && !names.includes(current) ? [current, ...names] : names) : [];

  const footer = step === 0 ? <Button disabled={!picked} icon={<ArrowRight size={20} />} onClick={() => { setNotice(''); setStep(1); }}>Continue</Button>
    : step === 1 ? <Button disabled={!gender} icon={<ArrowRight size={20} />} onClick={() => setStep(2)}>Continue</Button>
      : failed ? (
        <div className="flex gap-3">
          <Button variant="ghost" className="flex-1" disabled={saving} onClick={finish}>Finish later</Button>
          <Button className="flex-1" disabled={saving} icon={<RefreshCw size={18} />} onClick={() => void save()}>{saving ? 'Saving' : 'Try again'}</Button>
        </div>
      ) : <Button disabled={saving} icon={<Check size={20} />} onClick={() => void save()}>{saving ? 'Saving' : 'Save and finish'}</Button>;

  return (
    <Screen back={back} right={<div className="pr-2"><Dots count={3} active={step} /></div>} footer={footer}>
      <Aurora />
      {step === 0 && (
        <motion.div key="s0" variants={stagger} initial="hidden" animate="show" className="pb-6">
          <motion.div variants={item} className="mb-4"><Title lead="How other learners see you">Your <em>identity</em></Title></motion.div>

          <motion.div variants={item}>
            <Card className="flex items-center gap-3">
              <Avatar id={avatar} name={picked} size={56} ring />
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[20px] leading-tight truncate">{picked || 'Pick a name'}</div>
                <div className="text-[12px] text-muted mt-1 flex items-start gap-1.5"><EyeOff size={14} className="shrink-0 mt-px" aria-hidden /><span>Other learners only ever see this name and avatar, never your real name or number.</span></div>
              </div>
            </Card>
          </motion.div>

          <motion.div variants={item} className="mt-6">
            <SectionLabel>Choose a name</SectionLabel>
            {notice && <p role="alert" className="text-[13px] text-amber mb-3">{notice}</p>}
            {names === null ? (
              <div className="flex flex-wrap gap-2.5" role="status" aria-label="Loading names">
                {['w-28', 'w-32', 'w-24', 'w-32', 'w-28', 'w-32'].map((w, i) => <Skeleton key={i} className={`h-11 !rounded-full ${w}`} />)}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2.5" role="group" aria-label="Name suggestions">
                {shown.map((n) => <Chip key={n} active={picked === n} onClick={() => { setPicked(n); setNotice(''); }}>{n}</Chip>)}
              </div>
            )}
            <div className="flex items-center gap-3 mt-3">
              <Chip icon={<RefreshCw size={15} />} onClick={() => { if (names !== null) void loadNames(); }} className="!border-cyan/60 !text-cyan">More names</Chip>
              {local && names !== null && <span className="text-[12px] text-muted flex-1 min-w-0">We could not reach the server, so the name is checked when you save.</span>}
            </div>
          </motion.div>

          <motion.div variants={item} className="mt-6">
            <SectionLabel>Choose an avatar</SectionLabel>
            <div className="grid grid-cols-4 gap-y-3 justify-items-center" role="radiogroup" aria-label="Avatar">
              {AVATARS.map((a, i) => (
                <motion.button key={a.id} role="radio" aria-checked={avatar === a.id} aria-label={`Avatar ${i + 1}`} whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); setAvatar(a.id); }} className="w-[68px] h-[68px] grid place-items-center rounded-full">
                  <Avatar id={a.id} name={picked} size={56} ring={avatar === a.id} />
                </motion.button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}

      {step === 1 && (
        <motion.div key="s1" variants={stagger} initial="hidden" animate="show" className="pb-6">
          <motion.div variants={item} className="mb-5"><Title lead="Used only to match you on calls">About <em>you</em></Title></motion.div>

          <motion.div variants={item}>
            <SectionLabel>I am</SectionLabel>
            <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Gender">
              {GENDERS.map((g) => <Chip key={g.id} active={gender === g.id} onClick={() => setGender(g.id)} className="justify-center !min-h-[52px]">{g.label}</Chip>)}
            </div>
            <p className="text-[12px] text-muted mt-2.5">Never shown on your profile.</p>
          </motion.div>

          <motion.div variants={item} className="mt-6">
            <Card glow={adult}>
              <div className="flex items-center gap-3">
                <IconBadge tone="soft" size={44}><ShieldCheck size={20} /></IconBadge>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-[16px] text-ink">I am 18 or older</div>
                  <div className="text-[13px] text-muted">Live calls with other learners are for adults only.</div>
                </div>
                <Toggle on={adult} onChange={setAdult} label="I am 18 or older" />
              </div>
              <div className="mt-3 flex flex-col gap-2 items-start" aria-live="polite">
                {adult ? <Pill tone="mint" icon={<PhoneCall size={14} />}>Community calls unlocked</Pill> : <Pill tone="amber" icon={<Lock size={14} />}>Community calls stay locked</Pill>}
                {!adult && <p className="text-[13px] text-muted">Everything else in Bolo works without this: your tutor, games, plan and progress. You can confirm later in your profile.</p>}
              </div>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {step === 2 && (
        <motion.div key="s2" variants={stagger} initial="hidden" animate="show" className="pb-6">
          <motion.div variants={item} className="mb-5"><Title lead="So conversations feel like yours">Your <em>interests</em></Title></motion.div>

          <motion.div variants={item}>
            <div className="flex items-baseline justify-between">
              <SectionLabel>Pick up to {MAX_INTERESTS}</SectionLabel>
              <span className="text-[13px] font-display font-bold text-muted tabular-nums">{interests.length} / {MAX_INTERESTS}</span>
            </div>
            <div className="flex flex-wrap gap-2.5" role="group" aria-label="Interests">
              {INTERESTS.map((n) => {
                const on = interests.includes(n);
                return <Chip key={n} active={on} onClick={() => toggleInterest(n)} className={!on && interests.length >= MAX_INTERESTS ? 'opacity-40' : ''}>{n}</Chip>;
              })}
            </div>
          </motion.div>

          <motion.div variants={item} className="mt-7">
            <SectionLabel>Correct my mistakes</SectionLabel>
            <CorrectionList value={correctionMode} onChange={(v) => setSettings({ correctionMode: v })} />
          </motion.div>

          {failed && (
            <motion.div variants={item} initial="hidden" animate="show" className="mt-5" role="alert">
              <Card className="flex items-start gap-3 !border-amber/40">
                <WifiOff size={20} className="text-amber shrink-0 mt-0.5" aria-hidden />
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold">Could not save right now</div>
                  <div className="text-[13px] text-muted">Your choices are kept on this phone{realName ? `, ${realName.split(' ')[0]}` : ''}. Try again, or finish later. Community calls need this saved first.</div>
                </div>
              </Card>
            </motion.div>
          )}
        </motion.div>
      )}
    </Screen>
  );
}
