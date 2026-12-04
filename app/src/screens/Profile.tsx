import { motion } from 'framer-motion';
import { AudioLines, Award, Bell, Brain, Captions, Check, ChevronRight, Crown, ExternalLink, FileText, HeartPulse, LifeBuoy, Languages, UserX, Loader2, Lock, LogOut, MessageSquareText, Mic, Minus, PhoneIncoming, Plus, RotateCcw, ShieldCheck, Smartphone, Sparkles, Target, Trash2, TrendingUp, UserRound, Vibrate, Volume2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLine, maskMobile } from '@/components/BrandLine';
import { MiniOrb } from '@/components/Orb';
import { useOldServer } from '@/components/Safety';
import { Button, Chip, EmptyState, IconButton, Screen, Sheet, Skeleton, Slider, Stepper, Toggle, goToLogin, item, stagger } from '@/components/ui';
import { api, whyFailed } from '@/lib/api';
import { APP_VERSION, LEGAL, PLAY_BUILD, serverIsOld } from '@/lib/config';
import { flushBeforeLeaving } from '@/lib/owed';
import { EXPLAIN_LANGS, LANGUAGES, PLANS, companionById, langByCode } from '@/lib/data';
import { callReady, haptic, levelFromXp, measuredLevel, useStore, type Settings } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { flushCloud, isCloudSaved } from '@/lib/cloud';
import { speak } from '@/lib/voice';
import { APP_LANGS, setAppLang, translate, uiLangFor } from '@/lib/i18n';
import { NOTIFY_TEXT, syncReminders, useReminderPermission } from '@/lib/notify';
import { Avatar, CorrectionList, correctionLabel } from './parts/IdentityParts';
import { HoldButton } from './parts/ProgressHold';

/** Section label above a group of setting cards. */
const Group = ({ children }: { children: string }) => <motion.h2 variants={item} className="eyebrow px-1 mt-3 -mb-0.5">{children}</motion.h2>;

/** Settings row: a tinted round icon, a bold title and a muted one-line description. On its own it is a white card;
 *  inside a <RowCard> (`flat`) it is a plain row and the card draws the dividers. */
function Row({ icon, tint = 'bg-cyan/10 text-cyan', title, sub, onClick, right, flat = false }: { icon: ReactNode; tint?: string; title: ReactNode; sub?: ReactNode; onClick?: () => void; right?: ReactNode; flat?: boolean }) {
  const body = (
    <>
      <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 overflow-hidden ${tint}`}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[15px] leading-tight">{title}</span>
        {sub && <span className="block text-[13px] text-muted leading-snug mt-0.5">{sub}</span>}
      </span>
      {right ?? (onClick ? <ChevronRight size={20} className="text-dim shrink-0" aria-hidden /> : null)}
    </>
  );
  const cls = flat
    ? 'w-full min-h-[68px] px-4 py-3 flex items-center gap-3.5 text-left'
    : 'glass rounded-[22px] w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left';
  const el = onClick ? <motion.button whileTap={{ scale: 0.98 }} onClick={onClick} className={cls}>{body}</motion.button> : <div className={cls}>{body}</div>;
  return flat ? el : <motion.div variants={item}>{el}</motion.div>;
}

/** One white card holding several flat rows, separated by hairline dividers (as in the design's settings list). */
const RowCard = ({ children }: { children: ReactNode }) => (
  <motion.div variants={item}>
    <div className="glass rounded-[24px] overflow-hidden divide-y divide-line/10">{children}</div>
  </motion.div>
);

/** A flat row that opens a web page in the system browser. */
function LinkRow({ icon, tint, title, sub, href }: { icon: ReactNode; tint: string; title: string; sub: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="w-full min-h-[68px] px-4 py-3 flex items-center gap-3.5 text-left">
      <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${tint}`}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-display font-extrabold text-[15px] leading-tight">{title}</span>
        <span className="block text-[13px] text-muted leading-snug mt-0.5">{sub}</span>
      </span>
      <ExternalLink size={18} className="text-dim shrink-0" aria-hidden />
    </a>
  );
}

function SwitchRow({ icon, tint, label, sub, on, onChange }: { icon: ReactNode; tint?: string; label: string; sub: string; on: boolean; onChange: (v: boolean) => void }) {
  return <Row flat icon={icon} tint={tint} title={label} sub={sub} right={<Toggle on={on} onChange={onChange} label={label} />} />;
}

/** Pill segmented control in a tinted track; the chosen option is a solid block. */
function Seg<T extends string>({ value, options, onChange, label, solid = 'grad-btn' }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; solid?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 p-1 rounded-[16px] bg-surface2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} role="radio" aria-checked={on} onClick={() => { haptic(); onChange(o.value); }}
            className={`flex-1 min-h-[44px] rounded-[12px] font-display font-extrabold text-[14px] transition-colors ${on ? solid : 'text-muted'}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const STYLE_HINT: Record<Settings['correctionStyle'], string> = {
  gentle: 'Only the big mistakes, kindly.',
  balanced: 'The mistakes that matter most.',
  strict: 'Every mistake, right away.',
};

/** `ok` = the API answered; the three flags say whether each service is configured / reachable from the server. */
type Health = { ok: boolean; llm: boolean; stt: boolean; mithi: boolean };

export default function Profile() {
  const navigate = useNavigate();
  const s = useStore();
  const { settings, setSettings } = s;
  const [remindPerm, askRemind] = useReminderPermission();   // reminders: the phone's notification permission (web: nothing)
  const companion = companionById(s.companionId);
  const lv = levelFromXp(s.xp);
  const planName = PLANS.find((p) => p.id === s.plan)?.name ?? 'Free';
  const mobile = maskMobile(s.phone);
  // the server call is sent first (it needs the token), then nothing of this person stays on the phone
  // Before that, results that are saved on this phone but not confirmed yet get one last try (a few seconds at most,
  // and only when the phone is online and the server can take them): sign-out itself never waits on the network.
  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    if (leaving) return;
    setLeaving(true);
    if (!serverIsOld()) await flushBeforeLeaving(3000);
    if (!serverIsOld()) await flushCloud(3000);                      // save lessons, words and settings to the account first
    void api.signOut(); clearAccount(); goToLogin(navigate);
  };
  // Signing out removes this person's data from the phone, so it is asked first and says exactly what goes.
  const [outOpen, setOutOpen] = useState(false);
  const oldServer = useOldServer();
  // Is everything saved to the account? null = still checking. Checked (and saved, if needed) when the sheet opens.
  const [cloudOk, setCloudOk] = useState<boolean | null>(null);
  useEffect(() => {
    if (!outOpen) { setCloudOk(null); return; }
    let live = true;
    setCloudOk(isCloudSaved() ? true : null);
    void flushCloud(3000).then((ok) => { if (live) setCloudOk(ok); });
    return () => { live = false; };
  }, [outOpen]);
  const waiting = s.outbox.length;                                   // results the server has not confirmed yet
  const xpOnPhoneOnly = !s.xpImported && s.xp > 0;                   // XP that was never taken over by the server
  // Delete my account: the server forgets this person first; only when it says yes is the phone wiped too.
  const [delOpen, setDelOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [delError, setDelError] = useState('');
  const deleteAccount = async () => {
    if (deleting) return;
    setDeleting(true); setDelError('');
    try {
      await api.deleteAccount();
      useStore.getState().reset(); clearAccount(); goToLogin(navigate);
    } catch (e) {
      setDelError(whyFailed(e) === 'offline' ? 'Your phone is offline. Connect and try again.' : 'Could not delete the account right now. Please try again.');
      setDeleting(false);
    }
  };
  const [memOpen, setMemOpen] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);

  const [corrOpen, setCorrOpen] = useState(false);
  // App language: this screen is not translated yet, so only this row and its sheet use the phrase book (marked with `lang`).
  const [appLangOpen, setAppLangOpen] = useState(false);
  const appLang = uiLangFor(s.explainLang);
  const tl = (k: Parameters<typeof translate>[1], p?: Parameters<typeof translate>[2]) => translate(appLang, k, p);
  // name of the chosen tutor voice: undefined = loading, null = could not load (falls back to the id)
  const [voiceName, setVoiceName] = useState<string | null | undefined>(undefined);
  const tutorVoice = s.tutorVoice;

  useEffect(() => { let live = true; api.health().then((h) => { if (live) setHealth(h); }); return () => { live = false; }; }, []);
  useEffect(() => {
    if (!tutorVoice) return;
    let live = true; setVoiceName(undefined);
    api.voices().then((all) => { if (live) setVoiceName(all.find((v) => v.id === tutorVoice)?.name ?? null); }).catch(() => { if (live) setVoiceName(null); });
    return () => { live = false; };
  }, [tutorVoice]);
  const voiceLabel = !tutorVoice ? `${companion.name}'s own voice` : voiceName === undefined ? 'Loading' : voiceName ?? tutorVoice[0].toUpperCase() + tutorVoice.slice(1);

  const test = async () => {
    if (testing) return;
    setTesting(true);
    try { await speak(langByCode(s.learnLang).hello, { lang: s.learnLang, voice: tutorVoice || companion.voice, rate: settings.speed }); } catch { /* audio unavailable */ }
    setTesting(false);
  };
  const status = [
    { label: 'Tutor brain', ok: health?.llm },
    { label: 'Speech recognition', ok: health?.stt },
    { label: 'Mithi v2 Flash voice', ok: health?.mithi },
  ];
  const setSpeed = (v: number) => setSettings({ speed: Math.round(Math.max(0.6, Math.min(1.2, v)) * 10) / 10 });
  const level = measuredLevel(s.dna);
  const meta = [langByCode(s.learnLang).name, level || null, `Level ${lv.level}`, s.streak > 0 ? `${s.streak}-day streak` : null, PLAY_BUILD ? null : planName].filter(Boolean).join(' · ');

  return (
    <Screen nav>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-3 pb-8">
        {/* profile hero */}
        <motion.div variants={item}>
          <div className="grad-btn rounded-[26px] p-4">
            <div className="flex items-center gap-3.5">
              <Avatar id={s.avatar} name={s.name || s.username || 'You'} size={56} ring />
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[20px] leading-tight truncate">{s.name || 'You'}</div>
                <div className="text-[12px] text-white/75 mt-0.5 leading-snug break-words">{s.username ? `Community name: ${s.username}` : 'No community name'}</div>
              </div>
              {PLAY_BUILD ? null : s.plan === 'free' ? (
                <button onClick={() => navigate('/membership')} className="btn-mango shrink-0 whitespace-nowrap min-h-[44px] px-3.5 rounded-[14px] font-display font-extrabold text-[14px] inline-flex items-center gap-1.5"><Crown size={15} aria-hidden />Try Pro</button>
              ) : (
                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/20 text-[13px] font-bold"><Crown size={14} aria-hidden />{planName}</span>
              )}
            </div>
            <div className="text-[12px] text-white/80 mt-2.5 leading-snug">{meta}</div>
            <div className="mt-3.5 rounded-[16px] bg-white/15 px-3 py-2.5 flex items-center gap-2.5">
              <Lock size={16} className="text-white/80 shrink-0" aria-hidden />
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-bold truncate">{s.name || 'Guest learner'}{mobile ? <span className="text-white/80 font-normal tabular-nums"> · {mobile}</span> : null}</div>
                <div className="text-[12px] text-white/75">Only you see this</div>
              </div>
            </div>
            <div className="mt-3.5 h-2 rounded-full bg-white/25 overflow-hidden" role="progressbar" aria-label="XP to next level" aria-valuenow={Math.round((lv.into / lv.need) * 100)} aria-valuemin={0} aria-valuemax={100}>
              <motion.div className="h-full rounded-full bg-white" initial={{ width: 0 }} animate={{ width: `${Math.min(100, (lv.into / lv.need) * 100)}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
            </div>
            <div className="text-[12px] text-white/80 mt-1.5 tabular-nums"><span className="text-white font-bold">{lv.into}</span> / {lv.need} XP</div>
          </div>
        </motion.div>

        {/* correction style */}
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <h2 className="eyebrow">How should {companion.name} correct you?</h2>
            <Seg<Settings['correctionStyle']> label="Correction style" value={settings.correctionStyle} onChange={(v) => setSettings({ correctionStyle: v })} options={[{ value: 'gentle', label: 'Gentle' }, { value: 'balanced', label: 'Balanced' }, { value: 'strict', label: 'Strict' }]} />
            <p className="text-[13px] text-muted">{STYLE_HINT[settings.correctionStyle]}</p>
          </div>
        </motion.div>

        {/* voice speed */}
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="eyebrow">Voice speed</h2>
              <span className="font-display font-extrabold text-[16px] text-amber tabular-nums">{settings.speed.toFixed(1)}×</span>
            </div>
            <div className="flex items-center gap-2.5">
              <button onClick={() => { haptic(); setSpeed(settings.speed - 0.1); }} aria-label="Slower" className="w-11 h-11 rounded-[14px] bg-surface2 grid place-items-center shrink-0"><Minus size={18} /></button>
              <div className="flex-1 min-w-0"><Slider label="Voice speed" min={0.6} max={1.2} step={0.1} value={settings.speed} onChange={(v) => setSpeed(v)} /></div>
              <button onClick={() => { haptic(); setSpeed(settings.speed + 0.1); }} aria-label="Faster" className="w-11 h-11 rounded-[14px] bg-surface2 grid place-items-center shrink-0"><Plus size={18} /></button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] text-muted">{settings.speed < 0.85 ? 'Slow and clear' : settings.speed > 1.05 ? 'Native pace' : 'Natural'}</span>
              <Chip onClick={test} active={testing} icon={<Volume2 size={16} />}>{testing ? 'Playing' : 'Test'}</Chip>
            </div>
          </div>
        </motion.div>

        <Group>Experience</Group>
        <RowCard>
          <SwitchRow icon={<Captions size={19} />} tint="bg-cyan/10 text-cyan" label="Live subtitles" sub="See words as they are spoken" on={settings.subtitles} onChange={(v) => setSettings({ subtitles: v })} />
          <SwitchRow icon={<HeartPulse size={19} />} tint="bg-rose/10 text-rose" label="Emotion-adaptive tutor" sub="Slows down when you sound stuck" on={settings.emotionAdaptive} onChange={(v) => setSettings({ emotionAdaptive: v })} />
          <SwitchRow icon={<Bell size={19} />} tint="bg-amber/15 text-amber" label="Smart reminders" sub={remindPerm === 'denied' && settings.smartReminders ? NOTIFY_TEXT.denied : NOTIFY_TEXT.smartSub} on={settings.smartReminders} onChange={(v) => { setSettings({ smartReminders: v }); if (v) void askRemind(); void syncReminders(true); }} />
          <SwitchRow icon={<Vibrate size={19} />} tint="bg-mint/15 text-mint" label="Haptics" sub="Tiny taps on actions" on={settings.haptics} onChange={(v) => setSettings({ haptics: v })} />
        </RowCard>

        <Group>Tutor</Group>
        <Row icon={<MiniOrb image={companion.image} size={44}>{companion.name[0]}</MiniOrb>} tint="" title={`${companion.name} remembers ${s.memory.length} thing${s.memory.length === 1 ? '' : 's'}`} sub="You decide what stays" onClick={() => setMemOpen(true)} right={<span className="text-[14px] font-display font-extrabold text-amber shrink-0">Manage</span>} />
        <RowCard>
          <Row flat icon={<Sparkles size={19} />} tint="bg-violet/15 text-violet" title={companion.name} sub={companion.role} onClick={() => navigate('/explore')} />
          <Row flat icon={<AudioLines size={19} />} tint="bg-cyan/10 text-cyan" title="Tutor voice" sub={voiceLabel} onClick={() => navigate('/voices')} />
          <Row flat icon={<MessageSquareText size={19} />} tint="bg-amber/15 text-amber" title="Correction preference" sub={correctionLabel(settings.correctionMode)} onClick={() => setCorrOpen(true)} />
          <Row flat icon={<PhoneIncoming size={19} />} tint="bg-mint/15 text-mint" title="Preview a call" sub={`See how ${companion.name} rings you`} onClick={() => navigate('/call')} />
        </RowCard>

        <Group>Your learning</Group>
        <RowCard>
          <div className="px-4 py-3 flex flex-col gap-2">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-rose/10 text-rose"><Target size={19} /></span>
              <div className="min-w-0"><h2 className="font-display font-extrabold text-[15px] leading-tight">Daily goal</h2><p className="text-[13px] text-muted mt-0.5">Minutes of speaking each day</p></div>
            </div>
            <div className="flex justify-end"><Stepper value={s.dailyGoal} min={5} max={60} step={5} suffix=" min" onChange={(v) => s.set({ dailyGoal: v })} /></div>
          </div>
          <Row flat icon={<TrendingUp size={19} />} tint="bg-cyan/10 text-cyan" title="Progress" sub="Scores, streak and speaking time" onClick={() => navigate('/progress')} />
          <Row flat icon={<Award size={19} />} tint="bg-amber/15 text-amber" title="Achievements" sub="Badges and medals" onClick={() => navigate('/rewards')} />
        </RowCard>
        <Row icon={<Languages size={19} />} tint="bg-cyan/10 text-cyan" title={<span lang={appLang}>{tl('app.language')}</span>}
          sub={<span lang={appLang}>{APP_LANGS.find((l) => l.code === appLang)?.native}</span>} onClick={() => setAppLangOpen(true)} />
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><Languages size={19} /></span>
              <div className="min-w-0"><h2 className="font-display font-extrabold text-[15px]">Languages</h2><p className="text-[13px] text-muted">What you learn, and how it is explained</p></div>
            </div>
            <div className="text-[12px] font-bold text-muted mt-1">I am learning</div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label="Learning language">
              {LANGUAGES.map((l) => <Chip key={l.code} active={s.learnLang === l.code} onClick={() => s.set({ learnLang: l.code })} className="shrink-0">{l.name}</Chip>)}
            </div>
            <div className="text-[12px] font-bold text-muted mt-1">Explain in</div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label="Explanation language">
              {EXPLAIN_LANGS.map((c) => <Chip key={c} active={s.explainLang === c} onClick={() => s.set({ explainLang: c })} className="shrink-0">{langByCode(c).native}</Chip>)}
            </div>
          </div>
        </motion.div>

        {/* theme */}
        <motion.div variants={item} className="mt-3">
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <h2 className="eyebrow">Theme</h2>
            <Seg<Settings['theme']> label="Theme" solid="bg-ink text-bg" value={settings.theme} onChange={(v) => setSettings({ theme: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'auto', label: 'Auto' }]} />
          </div>
        </motion.div>

        <Group>Community</Group>
        <RowCard>
          <Row flat icon={<UserRound size={19} />} tint="bg-cyan/10 text-cyan" title="Community identity" sub={s.username ? (callReady(s) ? 'Name, avatar and interests' : 'Finish setup to unlock calls') : 'Choose a name and avatar'} onClick={() => navigate('/identity?from=profile')} />
          <Row flat icon={<ShieldCheck size={19} />} tint="bg-mint/15 text-mint" title="Privacy and blocked users" sub="What other learners can see" onClick={() => navigate('/privacy')} />
        </RowCard>

        <Group>Account</Group>
        <RowCard>
          {!PLAY_BUILD && <Row flat icon={<Crown size={19} />} tint="bg-amber/15 text-amber" title={`${planName} plan`} sub={s.plan === 'free' ? 'Pro preview, free for now' : 'Manage your plan'} onClick={() => navigate('/membership')} />}
          <Row flat icon={<Smartphone size={19} />} tint="bg-violet/15 text-violet" title={<span className="tabular-nums">{mobile || 'Mobile number'}</span>} sub={oldServer ? "Your talks, words and settings stay on this device" : "Your talks, words and settings are saved to your account"} />
          <Row flat icon={<Mic size={19} />} tint="bg-cyan/10 text-cyan" title={s.name ? `Your name: ${s.name}` : 'Add your name'} sub={s.name ? 'Say it again to change it' : 'Say it once, no typing'} onClick={() => navigate('/account?from=profile')} />
        </RowCard>
        <Row icon={<LogOut size={19} />} tint="bg-rose/10 text-rose" title="Sign out" sub="Removes your data from this phone" onClick={() => setOutOpen(true)} />

        <Group>Your data</Group>
        <motion.div variants={item} className="flex flex-col gap-2.5">
          <HoldButton icon={<Trash2 size={18} />} done={cleared} doneLabel="Conversation history deleted" onConfirm={() => { s.set({ sessions: [] }); setCleared(true); }}>Delete conversation history</HoldButton>
          <HoldButton icon={<RotateCcw size={18} />} onConfirm={() => { s.reset(); navigate('/', { replace: true }); }}>Reset everything</HoldButton>
        </motion.div>
        <motion.div variants={item} className="mt-2">
          <button type="button" onClick={() => { haptic(); setDelError(''); setDelOpen(true); }} className="w-full min-h-[72px] rounded-[22px] px-4 py-3 flex items-center gap-3.5 text-left border-[1.5px] border-rose/40 bg-rose/5">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-rose/10 text-rose"><UserX size={19} aria-hidden /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[15px] leading-tight text-rose">Delete my account</span>
              <span className="block text-[13px] text-muted leading-snug mt-0.5">Removes your account and everything saved on our server. This cannot be undone.</span>
            </span>
            <ChevronRight size={20} className="text-rose shrink-0" aria-hidden />
          </button>
        </motion.div>

        <Group>System status</Group>
        <motion.div variants={item}>
          <div className="glass rounded-[22px] px-4 py-2">
            {status.map((r, i) => (
              <div key={r.label} className={`flex items-center gap-3 min-h-[44px] ${i < status.length - 1 ? 'border-b border-line/10' : ''}`} role="status">
                <span className="flex-1 text-[14px] font-semibold">{r.label}</span>
                {health === null ? <Skeleton className="w-16 h-4" /> : (
                  <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-bold ${r.ok ? 'bg-mint/15 text-mint' : health.ok ? 'bg-amber/15 text-amber' : 'bg-rose/10 text-rose'}`}>
                    <span className={`w-2 h-2 rounded-full ${r.ok ? 'bg-mint' : health.ok ? 'bg-amber' : 'bg-rose'}`} aria-hidden />{r.ok ? 'Online' : health.ok ? 'Not available' : 'Offline'}
                  </span>
                )}
              </div>
            ))}
          </div>
        </motion.div>

        <Group>About Bolo</Group>
        <RowCard>
          <LinkRow icon={<ShieldCheck size={19} />} tint="bg-mint/15 text-mint" title="Privacy policy" sub="How we treat your information" href={LEGAL.privacy} />
          <LinkRow icon={<FileText size={19} />} tint="bg-cyan/10 text-cyan" title="Terms of use" sub="The rules for using Bolo" href={LEGAL.terms} />
          <LinkRow icon={<LifeBuoy size={19} />} tint="bg-amber/15 text-amber" title="Help and support" sub="Ask us anything" href={LEGAL.support} />
          <LinkRow icon={<UserX size={19} />} tint="bg-rose/10 text-rose" title="Delete account on the web" sub="Ask for deletion without this app" href={LEGAL.deleteAccount} />
        </RowCard>

        <motion.div variants={item} className="pt-3"><BrandLine /><p className="text-center text-[12px] leading-4 text-muted mt-1">Version {APP_VERSION}</p></motion.div>
      </motion.div>

      <Sheet open={outOpen} onClose={() => setOutOpen(false)} title="Sign out">
        <div className="flex flex-col gap-3 pb-1">
          <h2 className="font-display font-extrabold text-[22px] leading-tight">Sign out of this phone?</h2>
          <div>
            <div className="text-[13px] font-semibold text-muted mb-1.5">{cloudOk === true ? "Removed from this phone" : "Removed from this phone for good"}</div>
            <ul className="flex flex-col gap-1.5 text-[14px] text-ink">
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>Your {s.sessions.length} {s.sessions.length === 1 ? 'talk' : 'talks'} and their recaps</span></li>
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>Your {s.vocab.length} word {s.vocab.length === 1 ? 'card' : 'cards'} and what {companion.name} remembers</span></li>
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>Your level check result, goals, reminders and settings</span></li>
            </ul>
          </div>
          {oldServer || xpOnPhoneOnly ? (
            <p role="alert" className="text-[13px] text-amber leading-snug">Your {s.xp} XP and {s.streak}-day streak are only on this phone right now ({oldServer ? 'our server cannot store them yet' : 'they are not synced yet'}). Signing out deletes them too.</p>
          ) : (
            <p className="text-[13px] text-muted leading-snug">{cloudOk === true ? "Kept on your account: your XP, streak, badges, community name, talks, word cards, memory and settings. They all come back when you sign in with the same number." : "Kept on your account: your XP, streak, badges and community name. They come back when you sign in with the same number."}</p>
          )}
          {!oldServer && (cloudOk === false
            ? <p role="alert" className="text-[13px] text-amber leading-snug">Some changes could not be saved yet and will be lost on this phone.</p>
            : cloudOk === true ? <p className="text-[13px] text-muted leading-snug">Your progress is saved to your account. You can sign in again on any phone to get it back.</p>
            : <p className="text-[13px] text-muted leading-snug">Checking that your progress is saved…</p>)}
          {waiting > 0 && !oldServer && !xpOnPhoneOnly && <p role="alert" className="text-[13px] text-amber leading-snug">{waiting} {waiting === 1 ? 'result has' : 'results have'} not reached the server yet. We try to send {waiting === 1 ? 'it' : 'them'} once more as you sign out; what cannot be sent then is lost with its XP.</p>}
          <div className="flex gap-3 mt-1">
            <Button variant="ghost" className="flex-1 !px-3" disabled={leaving} onClick={() => setOutOpen(false)}>Stay</Button>
            <Button variant="danger" className="flex-1 !px-3" disabled={leaving} icon={leaving ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LogOut size={18} />} onClick={() => void signOut()}>{leaving ? 'Signing out' : 'Sign out'}</Button>
          </div>
        </div>
      </Sheet>

      <Sheet open={delOpen} onClose={() => { if (!deleting) setDelOpen(false); }} title="Delete my account">
        <div className="flex flex-col gap-3 pb-1">
          <h2 className="font-display font-extrabold text-[22px] leading-tight">Delete your Bolo account?</h2>
          <div>
            <div className="text-[13px] font-semibold text-muted mb-1.5">Deleted for good</div>
            <ul className="flex flex-col gap-1.5 text-[14px] text-ink">
              {['Your account and mobile number', 'Your XP, streak and badges', 'Your place on the leaderboard', 'Your blocked list and call profile', 'Everything saved on this phone'].map((t) => (
                <li key={t} className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>{t}</span></li>
              ))}
            </ul>
          </div>
          <p className="text-[13px] text-muted leading-snug">Nothing else is kept. Payments are not connected yet, so there is nothing to refund or cancel. This cannot be undone.</p>
          {delError && <p role="alert" className="text-[13px] text-rose leading-snug">{delError}</p>}
          <div className={deleting ? 'pointer-events-none opacity-60' : ''}>
            <HoldButton icon={deleting ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <UserX size={18} />} onConfirm={() => void deleteAccount()}>{deleting ? 'Deleting your account' : 'Hold to delete my account'}</HoldButton>
          </div>
          <Button variant="ghost" className="!min-h-[48px]" disabled={deleting} onClick={() => setDelOpen(false)}>Cancel</Button>
        </div>
      </Sheet>

      <Sheet open={appLangOpen} onClose={() => setAppLangOpen(false)} title={tl('app.language')}>
        <div lang={appLang} className="flex flex-col gap-3 pb-2">
          <div role="radiogroup" aria-label={tl('app.language')} className="flex flex-col gap-2">
            {APP_LANGS.map((l) => {
              const on = appLang === l.code;
              return (
                <button key={l.code} lang={l.code} role="radio" aria-checked={on} onClick={() => { haptic(); setAppLang(l.code); }}
                  className={`w-full min-h-[56px] px-4 rounded-[18px] border-2 flex items-center justify-between gap-3 text-left font-display font-extrabold text-[16px] transition-colors ${on ? 'border-amber bg-amber/10 text-ink' : 'border-ink/10 text-ink'}`}>
                  <span>{l.native}</span>
                  {on && <span className="w-6 h-6 rounded-full bg-amber text-bg grid place-items-center shrink-0" aria-hidden><Check size={14} strokeWidth={3.5} /></span>}
                </button>
              );
            })}
          </div>
          <p className="text-[14px] text-muted leading-snug">{tl('app.languageNote', { name: companion.name })}</p>
          <Button variant="ghost" className="mt-1 !min-h-[48px] !text-[15px]" onClick={() => setAppLangOpen(false)}>{tl('app.languageDone')}</Button>
        </div>
      </Sheet>

      <Sheet open={corrOpen} onClose={() => setCorrOpen(false)} title="Correction preference">
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[14px] text-muted">When should {companion.name} bring up a mistake?</p>
          <CorrectionList value={settings.correctionMode} onChange={(v) => setSettings({ correctionMode: v })} />
          <Button variant="ghost" className="mt-1 !min-h-[48px] !text-[15px]" onClick={() => setCorrOpen(false)}>Done</Button>
        </div>
      </Sheet>

      <Sheet open={memOpen} onClose={() => setMemOpen(false)} title={`${companion.name} remembers`}>
        {s.memory.length === 0 ? (
          <EmptyState icon={<Brain size={26} />} title={`Nothing yet. ${companion.name} picks things up as you chat.`} />
        ) : (
          <ul className="flex flex-col gap-2 pb-2">
            {s.memory.map((m, i) => (
              <li key={m} className="flex items-center gap-3 rounded-[16px] bg-surface2 pl-4 pr-2 py-2">
                <span className="flex-1 min-w-0 text-[14px]">{m}</span>
                <IconButton label={`Forget: ${m}`} onClick={() => s.removeMemory(i)}><Trash2 size={18} /></IconButton>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </Screen>
  );
}
