import { motion } from 'framer-motion';
import { ArrowRight, Check, EyeOff, Lock, PhoneCall, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Aurora, Button, Card, Chip, Dots, Pill, Screen, Skeleton, Title, Toggle, goBack, item, spring, stagger } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { AVATARS, GENDERS, INTERESTS } from '@/lib/data';
import { haptic, measuredLevel, useStore, type Gender } from '@/lib/store';
import { translate, translateRich, uiLangFor, type Key, type Params } from '@/lib/i18n';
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

/** Choices that are not saved yet survive leaving the screen (the phone's Back button, a look at another step) until they are saved or another account signs in. */
let draft: { token: string; picked: string; avatar: string; gender: Gender; adult: boolean; interests: string[] } | null = null;

export default function Identity() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get('from');
  const kept = draft && draft.token === useStore.getState().token ? draft : null;
  const realName = useStore((s) => s.name);
  const correctionMode = useStore((s) => s.settings.correctionMode);
  const setSettings = useStore((s) => s.setSettings);
  // Age gate (FEAT-007): with the server's gate on, the band decides calls (no "I am 18+" tick), and a 13-17 account
  // has no username (the server drops it): only the avatar and interests are asked. Gate off = exactly as before.
  const gate = useStore((s) => s.ageGate);
  const minor = useStore((s) => s.ageGate && s.ageBand === '13-17');
  const appLang = useStore((s) => uiLangFor(s.explainLang));
  const tm = (k: Key, p?: Params) => translate(appLang, k, p);

  // a username the server no longer accepts (it now contains the real name) is not offered again
  const [mustRename] = useState(() => useStore.getState().needsUsername && !minor);
  const [current] = useState(() => (mustRename || minor ? '' : useStore.getState().username));
  const [picked, setPicked] = useState(kept?.picked ?? current);
  const [avatar, setAvatar] = useState(() => kept?.avatar ?? (useStore.getState().avatar || 'a1'));
  const [gender, setGender] = useState<Gender>(() => kept?.gender ?? useStore.getState().gender);
  const [adult, setAdult] = useState(() => kept?.adult ?? useStore.getState().adult);
  const [interests, setInterests] = useState<string[]>(() => kept?.interests ?? useStore.getState().interests.slice(0, MAX_INTERESTS));
  useEffect(() => { draft = { token: useStore.getState().token, picked, avatar, gender, adult, interests }; }, [picked, avatar, gender, adult, interests]);

  // Each of the three steps is its own history entry (`?step=1`, `?step=2`), so the phone's Back button goes one
  // step back inside this screen, exactly like the arrow at the top, and never drops the choices.
  const urlStep = Math.max(0, Math.min(2, Math.floor(Number(params.get('step')) || 0)));
  // a minor has two steps (avatar, interests): the gender step only serves call matching, which is off for them
  const step = minor ? (urlStep >= 1 ? 2 : 0) : !picked ? 0 : urlStep === 2 && !gender ? 1 : urlStep;
  const searchFor = (n: number) => { const p = new URLSearchParams(params); if (n > 0) p.set('step', String(n)); else p.delete('step'); const q = p.toString(); return q ? `?${q}` : ''; };
  const setStep = (n: number, replace = false) => navigate({ search: searchFor(n) }, { replace });
  const [names, setNames] = useState<string[] | null>(null);   // null = loading
  const [local, setLocal] = useState(false);                    // names were made on the device
  const [notice, setNotice] = useState(mustRename ? tm('identity.mustRename') : '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  const loadNames = useCallback(async () => {
    setNames(null);
    const got = await api.suggestUsernames();   // resolves to [] when the call fails
    if (!alive.current) return;
    const list = got.length ? got : localNames(useStore.getState().name);
    setNames(list); setLocal(!got.length);
    // the first suggestion is picked for the learner, so Continue works at once (any other chip still changes it)
    if (list[0]) setPicked((p) => p || list[0]);
  }, []);
  useEffect(() => { alive.current = true; if (!minor) void loadNames(); return () => { alive.current = false; }; }, [loadNames, minor]);

  const finish = () => {
    draft = null;
    const st = useStore.getState();
    if (!st.onboarded) { st.set({ onboarded: true }); navigate('/home', { replace: true }); }
    else if (from === 'community') navigate('/community', { replace: true });
    else if (from === 'profile') {
      // back to where the profile was left: past this screen's own step entries, but never out of the app
      const n = 1 + (minor ? (urlStep ? 1 : 0) : urlStep); const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx >= n) navigate(-n); else navigate('/profile', { replace: true });
    }
    else navigate('/home', { replace: true });
  };

  const save = async () => {
    if (saving) return;
    setSaving(true); setFailed(false);
    const st = useStore.getState();
    try {
      // the level is sent only when it was really measured (the server keeps what it has otherwise)
      const level = measuredLevel(st.dna);
      await api.saveMe({ ...(minor ? {} : { username: picked }), avatar, adult, interests, learnLang: st.learnLang, ...(level ? { level } : {}), ...(gender ? { gender } : {}) });
      if (alive.current) finish();
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'USERNAME_TAKEN' || code === 'BAD_USERNAME') {
        st.set({ avatar, gender, adult, interests });
        setPicked('');
        setNotice(tm(code === 'USERNAME_TAKEN' ? 'identity.taken' : 'identity.badName'));
        setStep(0, true);
        void loadNames();
      } else {
        // offline or server trouble: keep the choices on this device so nothing is lost
        st.set({ ...(minor ? {} : { username: picked }), avatar, gender, adult, interests, pendingIdentity: true });
        setFailed(true);
      }
    } finally { if (alive.current) setSaving(false); }
  };

  const toggleInterest = (name: string) => setInterests((all) => (all.includes(name) ? all.filter((x) => x !== name) : all.length >= MAX_INTERESTS ? all : [...all, name]));
  const back = () => {
    if (saving) return;
    if (step === 0) {
      // opened straight onto this screen (no history): go back to the screen that sent the learner here, not an onboarding step
      if (!(window.history.state as { idx?: number } | null)?.idx && from) return navigate(from === 'community' ? '/community' : from === 'profile' ? '/profile' : '/home', { replace: true });
      return goBack(navigate);
    }
    setFailed(false);
    // normally this step was reached with Continue, so one step back in the history is the step before
    if (urlStep === step && (window.history.state as { idx?: number } | null)?.idx) navigate(-1); else setStep(minor && step === 2 ? 0 : step - 1, true);
  };
  // the name already chosen (saved, or picked before leaving this screen) is always among the choices
  const mine = picked || current;
  const shown = names ? (mine && !names.includes(mine) ? [mine, ...names] : names) : [];

  const footer = step === 0 ? <Button disabled={!picked && !minor} icon={<ArrowRight size={20} />} onClick={() => { setNotice(''); setStep(minor ? 2 : 1); }}><span lang={appLang}>{tm('age.continue')}</span></Button>
    : step === 1 ? <Button disabled={!gender} icon={<ArrowRight size={20} />} onClick={() => setStep(2)}><span lang={appLang}>{tm('age.continue')}</span></Button>
      : failed ? (
        <div className="flex gap-3">
          <Button variant="ghost" className="flex-1" disabled={saving} onClick={finish} lang={appLang}>{tm('identity.finishLater')}</Button>
          <Button className="flex-1" disabled={saving} icon={<RefreshCw size={18} />} onClick={() => void save()} lang={appLang}>{tm(saving ? 'identity.saving' : 'age.retry')}</Button>
        </div>
      ) : <Button disabled={saving} icon={<Check size={20} />} onClick={() => void save()} lang={appLang}>{tm(saving ? 'identity.saving' : 'identity.save')}</Button>;

  return (
    <Screen back={back} right={<div className="pr-2"><Dots count={minor ? 2 : 3} active={minor ? (step === 2 ? 1 : 0) : step} /></div>} footer={footer}>
      <Aurora />
      {step === 0 && minor && (
        <motion.div key="s0m" variants={stagger} initial="hidden" animate="show" className="pb-6" lang={appLang} data-testid="minor-identity">
          <motion.div variants={item} className="mb-4"><Title lead={tm('minor.identity.lead')}>{translateRich(appLang, 'minor.identity.title')}</Title></motion.div>

          <motion.div variants={item}>
            <Card className="!p-5 flex items-center gap-4">
              <Avatar id={avatar} name={realName} size={60} ring />
              <div className="flex-1 min-w-0">
                <div className="font-display font-bold text-[16px] text-ink leading-snug">{tm('minor.identity.noName')}</div>
                <div className="text-[13px] text-muted mt-1 flex items-start gap-1.5"><ShieldCheck size={14} className="shrink-0 mt-[3px] text-mint" aria-hidden /><span>{tm('minor.identity.noNameWhy')}</span></div>
              </div>
            </Card>
          </motion.div>

          <motion.div variants={item} className="mt-6">
            <SectionLabel>{tm('minor.identity.avatar')}</SectionLabel>
            <div className="grid grid-cols-4 gap-y-3 justify-items-center" role="radiogroup" aria-label={tm('minor.identity.avatar')}>
              {AVATARS.map((a, i) => (
                <motion.button key={a.id} role="radio" aria-checked={avatar === a.id} aria-label={tm('minor.identity.avatarN', { n: i + 1 })} whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); setAvatar(a.id); }} className="w-[68px] h-[68px] grid place-items-center rounded-full">
                  <Avatar id={a.id} name={realName} size={56} ring={avatar === a.id} />
                </motion.button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
      {step === 0 && !minor && (
        <motion.div key="s0" variants={stagger} initial="hidden" animate="show" className="pb-6" lang={appLang}>
          <motion.div variants={item} className="mb-4"><Title lead={tm('identity.lead')}>{translateRich(appLang, 'identity.title')}</Title></motion.div>

          <motion.div variants={item}>
            <Card className="!p-5 flex items-center gap-4">
              <Avatar id={avatar} name={picked} size={60} ring />
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[22px] leading-tight tracking-tight truncate">{picked || tm('identity.pickName')}</div>
                <div className="text-[12px] text-muted mt-1 flex items-start gap-1.5"><EyeOff size={14} className="shrink-0 mt-px" aria-hidden /><span>{tm('identity.privacy')}</span></div>
              </div>
            </Card>
          </motion.div>

          <motion.div variants={item} className="mt-6">
            <SectionLabel>{tm('identity.chooseName')}</SectionLabel>
            {notice && <p role="alert" className="text-[13px] text-amber mb-3">{notice}</p>}
            {names === null ? (
              <div className="flex flex-wrap gap-2.5" role="status" aria-label={tm('identity.loadingNames')}>
                {['w-28', 'w-32', 'w-24', 'w-32', 'w-28', 'w-32'].map((w, i) => <Skeleton key={i} className={`h-11 !rounded-full ${w}`} />)}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2.5" role="group" aria-label={tm('identity.suggestions')}>
                {shown.map((n) => <Chip key={n} active={picked === n} onClick={() => { setPicked(n); setNotice(''); }}>{n}</Chip>)}
              </div>
            )}
            <div className="flex items-center gap-3 mt-3">
              <Chip icon={<RefreshCw size={15} />} onClick={() => { if (names !== null) void loadNames(); }} className="!border-cyan/60 !text-cyan">{tm('identity.moreNames')}</Chip>
              {local && names !== null && <span className="text-[12px] text-muted flex-1 min-w-0">{tm('identity.localNames')}</span>}
            </div>
          </motion.div>

          <motion.div variants={item} className="mt-6">
            <SectionLabel>{tm('identity.chooseAvatar')}</SectionLabel>
            <div className="grid grid-cols-4 gap-y-3 justify-items-center" role="radiogroup" aria-label={tm('identity.avatarGroup')}>
              {AVATARS.map((a, i) => (
                <motion.button key={a.id} role="radio" aria-checked={avatar === a.id} aria-label={tm('minor.identity.avatarN', { n: i + 1 })} whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); setAvatar(a.id); }} className="w-[68px] h-[68px] grid place-items-center rounded-full">
                  <Avatar id={a.id} name={picked} size={56} ring={avatar === a.id} />
                </motion.button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}

      {step === 1 && (
        <motion.div key="s1" variants={stagger} initial="hidden" animate="show" className="pb-6" lang={appLang}>
          <motion.div variants={item} className="mb-5"><Title lead={tm('identity.about.lead')}>{translateRich(appLang, 'identity.about.title')}</Title></motion.div>

          <motion.div variants={item}>
            <SectionLabel>{tm('identity.iAm')}</SectionLabel>
            <div className="grid grid-cols-2 gap-2.5" role="group" aria-label={tm('identity.gender')}>
              {GENDERS.map((g) => <Chip key={g.id} active={gender === g.id} onClick={() => setGender(g.id)} className="justify-center !min-h-[52px]">{tm(`identity.gender.${g.id}`)}</Chip>)}
            </div>
            <p className="text-[12px] text-muted mt-2.5">{tm('identity.neverShown')}</p>
          </motion.div>

          {gate ? (
            <motion.div variants={item} className="mt-6" lang={appLang} data-testid="age-confirmed">
              <Card className="!p-5">
                <div className="flex items-center gap-3">
                  <span className="w-12 h-12 rounded-[14px] grid place-items-center shrink-0 bg-mint/15 text-mint"><ShieldCheck size={22} aria-hidden /></span>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-[16px] text-ink">{tm('minor.adult.title')}</div>
                    <div className="text-[13px] text-muted">{tm('minor.adult.body')}</div>
                  </div>
                </div>
                <div className="mt-3"><Pill tone="mint" icon={<PhoneCall size={14} />}>{tm('minor.adult.pill')}</Pill></div>
              </Card>
            </motion.div>
          ) : (
          <motion.div variants={item} className="mt-6">
            <Card glow={adult} className="!p-5">
              <div className="flex items-center gap-3">
                <span className={`w-12 h-12 rounded-[14px] grid place-items-center shrink-0 ${adult ? 'bg-mint/15 text-mint' : 'bg-cyan/10 text-cyan'}`}><ShieldCheck size={22} aria-hidden /></span>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-[16px] text-ink">{tm('identity.adult.title')}</div>
                  <div className="text-[13px] text-muted">{tm('identity.adult.body')}</div>
                </div>
                <Toggle on={adult} onChange={setAdult} label={tm('identity.adult.title')} />
              </div>
              <div className="mt-3 flex flex-col gap-2 items-start" aria-live="polite">
                {adult ? <Pill tone="mint" icon={<PhoneCall size={14} />}>{tm('identity.adult.on')}</Pill> : <Pill tone="amber" icon={<Lock size={14} />}>{tm('identity.adult.off')}</Pill>}
                {!adult && <p className="text-[13px] text-muted">{tm('identity.adult.note')}</p>}
              </div>
            </Card>
          </motion.div>
          )}
        </motion.div>
      )}

      {step === 2 && (
        <motion.div key="s2" variants={stagger} initial="hidden" animate="show" className="pb-6" lang={appLang}>
          <motion.div variants={item} className="mb-5"><Title lead={tm('identity.int.lead')}>{translateRich(appLang, 'identity.int.title')}</Title></motion.div>

          <motion.div variants={item}>
            <div className="flex items-baseline justify-between">
              <SectionLabel>{tm('identity.int.pick', { n: MAX_INTERESTS })}</SectionLabel>
              <span className="text-[13px] font-display font-bold text-muted tabular-nums">{interests.length} / {MAX_INTERESTS}</span>
            </div>
            <div className="flex flex-wrap gap-2.5" role="group" aria-label={tm('identity.int.group')}>
              {INTERESTS.map((n) => {
                const on = interests.includes(n);
                return <Chip key={n} active={on} onClick={() => toggleInterest(n)} className={!on && interests.length >= MAX_INTERESTS ? 'opacity-40' : ''}>{tm(`identity.int.${n}`)}</Chip>;
              })}
            </div>
          </motion.div>

          <motion.div variants={item} className="mt-7">
            <SectionLabel>{tm('identity.correct')}</SectionLabel>
            <CorrectionList label={tm('profile.corrPref')} text={(id) => ({ label: tm(`profile.corr.${id}`), sub: tm(`profile.corr.${id}Sub`) })} value={correctionMode} onChange={(v) => setSettings({ correctionMode: v })} />
          </motion.div>

          {failed && (
            <motion.div variants={item} initial="hidden" animate="show" className="mt-5" role="alert">
              <Card className="flex items-start gap-3 !border-amber/40">
                <span className="w-11 h-11 rounded-[14px] grid place-items-center shrink-0 bg-amber/15 text-amber"><WifiOff size={20} aria-hidden /></span>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold">{tm('identity.fail.title')}</div>
                  <div className="text-[13px] text-muted">{realName ? tm('identity.fail.bodyName', { name: realName.split(' ')[0] }) : tm('identity.fail.body')}</div>
                </div>
              </Card>
            </motion.div>
          )}
        </motion.div>
      )}
    </Screen>
  );
}
