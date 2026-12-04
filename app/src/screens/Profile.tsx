import { motion } from 'framer-motion';
import { AudioLines, Award, Bell, Brain, Captions, Check, ChevronRight, Clock, Crown, ExternalLink, FileText, HeartPulse, LifeBuoy, Languages, UserX, Loader2, Lock, LogOut, MessageSquareText, Mic, Minus, Pencil, PhoneIncoming, Plus, RotateCcw, ShieldCheck, Smartphone, Snowflake, Sparkles, Target, Trash2, TrendingUp, UserRound, Vibrate, Volume2 } from 'lucide-react';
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
import { callReady, haptic, levelFromXp, measuredLevel, useStore, type CorrectionMode, type Settings } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { flushCloud, isCloudSaved } from '@/lib/cloud';
import { speak } from '@/lib/voice';
import { APP_LANGS, setAppLang, translate, useT, type Key } from '@/lib/i18n';
import { DEFAULT_TIME, clampTime, learnedTime, syncReminders, useReminderPermission } from '@/lib/notify';
import type { UiLang } from '@/lib/i18n';
import { Avatar, CorrectionList } from './parts/IdentityParts';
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

const STYLE_HINT: Record<Settings['correctionStyle'], Key> = {
  gentle: 'profile.style.gentleHint',
  balanced: 'profile.style.balancedHint',
  strict: 'profile.style.strictHint',
};
/** Correction modes in the app language (the list itself lives in lib/data). */
const CORR_TEXT: Record<CorrectionMode, [Key, Key]> = {
  immediate: ['profile.corr.immediate', 'profile.corr.immediateSub'],
  after: ['profile.corr.after', 'profile.corr.afterSub'],
  important: ['profile.corr.important', 'profile.corr.importantSub'],
  summary: ['profile.corr.summary', 'profile.corr.summarySub'],
};

/** `ok` = the API answered; the three flags say whether each service is configured / reachable from the server. */
type Health = { ok: boolean; llm: boolean; stt: boolean; mithi: boolean };

/** Reminder times offered in Profile (tap only). Quiet hours 22:00-07:00; a minor: nothing after 20:30. */
const REMIND_TIMES = ['07:00', '08:00', '09:00', '12:00', '13:00', '17:00', '18:00', '19:00', '20:00', '21:00', '21:30'];
const REMIND_TIMES_MINOR = ['07:00', '08:00', '09:00', '12:00', '13:00', '17:00', '18:00', '19:00', '20:00', '20:30'];
/** "19:00" -> "7:00 PM" / "शाम 7:00". */
function clockLabel(time: string, lang: UiLang): string {
  const [h, m] = time.split(':').map(Number);
  const t = `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
  return translate(lang, h < 12 ? 'reminders.am' : h < 17 ? 'reminders.noon' : 'reminders.pm', { t });
}
/** "2026-12-03" -> "3 Dec" in the app language (the day as written, no time-zone shift). */
function dayLabel(day: string, lang: UiLang): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export default function Profile() {
  const navigate = useNavigate();
  const s = useStore();
  const { settings, setSettings } = s;
  const [remindPerm, askRemind] = useReminderPermission();   // reminders: the phone's notification permission (web: nothing)
  const companion = companionById(s.companionId);
  const lv = levelFromXp(s.xp);
  // The whole screen uses the phrase book (useT also claims <html lang>); the reminder/app-language rows keep their `lang` marks.
  const tl = useT();
  const appLang = tl.lang;
  const planRaw = PLANS.find((p) => p.id === s.plan)?.name ?? 'Free';
  const planName = planRaw === 'Free' ? tl('profile.planFree') : planRaw === 'Family' ? tl('profile.planFamily') : planRaw;
  const corrText = (id: CorrectionMode) => ({ label: tl(CORR_TEXT[id][0]), sub: tl(CORR_TEXT[id][1]) });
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
  const [editOpen, setEditOpen] = useState(false);   // "Edit profile": name, avatar, community name, interests in one place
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
      setDelError(whyFailed(e) === 'offline' ? tl('profile.del.offline') : tl('profile.del.failed'));
      setDeleting(false);
    }
  };
  const [memOpen, setMemOpen] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);

  const [corrOpen, setCorrOpen] = useState(false);
  const [appLangOpen, setAppLangOpen] = useState(false);
  // Age gate (FEAT-007): a 13-17 account is in safe mode (no public name, no calls with strangers, no leaderboard, no analytics)
  const minor = s.ageGate && s.ageBand === '13-17';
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
  const voiceLabel = !tutorVoice ? tl('profile.voiceOwn', { name: companion.name }) : voiceName === undefined ? tl('profile.loading') : voiceName ?? tutorVoice[0].toUpperCase() + tutorVoice.slice(1);

  const test = async () => {
    if (testing) return;
    setTesting(true);
    try { await speak(langByCode(s.learnLang).hello, { lang: s.learnLang, voice: tutorVoice || companion.voice, rate: settings.speed }); } catch { /* audio unavailable */ }
    setTesting(false);
  };
  const status = [
    { label: tl('profile.statusBrain'), ok: health?.llm },
    { label: tl('profile.statusStt'), ok: health?.stt },
    { label: tl('profile.statusVoice'), ok: health?.mithi },
  ];
  const setSpeed = (v: number) => setSettings({ speed: Math.round(Math.max(0.6, Math.min(1.2, v)) * 10) / 10 });
  const level = measuredLevel(s.dna);
  // reminders: the time shown (chosen, else learned, else 19:00; never in quiet hours) and the streak freezes from the server
  const [timeOpen, setTimeOpen] = useState(false);
  const chosenTime = /^\d{2}:\d{2}$/.test(settings.remindTime || '') ? settings.remindTime : '';
  const learned = learnedTime(s.practiceTimes, Date.now());
  const timeSub = chosenTime ? tl('reminders.timeChosen', { time: clockLabel(clampTime(chosenTime, minor), appLang) })
    : learned ? `${tl('reminders.timeAuto', { time: clockLabel(clampTime(learned, minor), appLang) })} · ${tl('reminders.timeAutoSub')}`
    : tl('reminders.timeAutoNew', { time: clockLabel(clampTime(DEFAULT_TIME, minor), appLang) });
  const freezes = s.progress && typeof s.progress.freezes === 'number' ? Math.max(0, Math.min(2, s.progress.freezes)) : null;
  const savedDay = s.progress?.freezeSaved || '';
  const freezeSaved = savedDay && Date.now() - Date.parse(`${savedDay}T00:00:00Z`) <= 14 * 86400000 ? savedDay : '';
  const pickTime = (v: string) => { haptic(); setSettings({ remindTime: v }); void syncReminders(true); };
  const meta = [langByCode(s.learnLang).name, level || null, tl('profile.level', { n: lv.level }), s.streak > 0 ? tl('profile.streakDays', { n: s.streak }) : null, PLAY_BUILD ? null : planName].filter(Boolean).join(' · ');

  return (
    <Screen nav>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-3 pb-8">
        {/* profile hero */}
        <motion.div variants={item}>
          <div className="grad-btn rounded-[26px] p-4">
            <div className="flex items-center gap-3.5">
              <Avatar id={s.avatar} name={s.name || (minor ? '' : s.username) || tl('profile.you')} size={56} ring />
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[20px] leading-tight truncate">{s.name || tl('profile.you')}</div>
                {minor
                  ? <div className="text-[12px] text-white/75 mt-0.5 leading-snug break-words" lang={appLang}>{tl('minor.profile.noName')}</div>
                  : <div className="text-[12px] text-white/75 mt-0.5 leading-snug break-words">{s.username ? tl('profile.communityName', { name: s.username }) : tl('profile.noCommunityName')}</div>}
              </div>
              {PLAY_BUILD ? null : s.plan === 'free' ? (
                <button onClick={() => navigate('/membership')} className="btn-mango shrink-0 whitespace-nowrap min-h-[44px] px-3.5 rounded-[14px] font-display font-extrabold text-[14px] inline-flex items-center gap-1.5"><Crown size={15} aria-hidden />{tl('profile.tryPro')}</button>
              ) : (
                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/20 text-[13px] font-bold"><Crown size={14} aria-hidden />{planName}</span>
              )}
            </div>
            <div className="text-[12px] text-white/80 mt-2.5 leading-snug">{meta}</div>
            <button type="button" onClick={() => { haptic(); setEditOpen(true); }} data-testid="edit-profile"
              className="mt-3 w-full min-h-[44px] rounded-[14px] bg-white/20 active:bg-white/30 inline-flex items-center justify-center gap-2 font-display font-extrabold text-[15px]">
              <Pencil size={16} aria-hidden />{tl('profile.edit')}
            </button>
            {minor && (
              <div className="mt-3 rounded-[16px] bg-white/15 px-3 py-2.5 flex items-start gap-2.5" lang={appLang} data-testid="minor-safe">
                <ShieldCheck size={16} className="text-white shrink-0 mt-0.5" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-bold leading-snug">{tl('minor.safe.badge')}</div>
                  <div className="text-[12px] text-white/80 leading-snug mt-0.5">{tl('consent.safe.body')}</div>
                </div>
              </div>
            )}
            <div className="mt-3.5 rounded-[16px] bg-white/15 px-3 py-2.5 flex items-center gap-2.5">
              <Lock size={16} className="text-white/80 shrink-0" aria-hidden />
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-bold truncate">{s.name || tl('profile.guest')}{mobile ? <span className="text-white/80 font-normal tabular-nums"> · {mobile}</span> : null}</div>
                <div className="text-[12px] text-white/75">{tl('profile.onlyYou')}</div>
              </div>
            </div>
            <div className="mt-3.5 h-2 rounded-full bg-white/25 overflow-hidden" role="progressbar" aria-label={tl('profile.xpBar')} aria-valuenow={Math.round((lv.into / lv.need) * 100)} aria-valuemin={0} aria-valuemax={100}>
              <motion.div className="h-full rounded-full bg-white" initial={{ width: 0 }} animate={{ width: `${Math.min(100, (lv.into / lv.need) * 100)}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
            </div>
            <div className="text-[12px] text-white/80 mt-1.5 tabular-nums"><span className="text-white font-bold">{lv.into}</span> / {lv.need} XP</div>
          </div>
        </motion.div>

        {/* correction style */}
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <h2 className="eyebrow">{tl('profile.correctHow', { name: companion.name })}</h2>
            <Seg<Settings['correctionStyle']> label={tl('profile.correctStyle')} value={settings.correctionStyle} onChange={(v) => setSettings({ correctionStyle: v })} options={[{ value: 'gentle', label: tl('profile.style.gentle') }, { value: 'balanced', label: tl('profile.style.balanced') }, { value: 'strict', label: tl('profile.style.strict') }]} />
            <p className="text-[13px] text-muted">{tl(STYLE_HINT[settings.correctionStyle])}</p>
          </div>
        </motion.div>

        {/* voice speed */}
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="eyebrow">{tl('profile.speed')}</h2>
              <span className="font-display font-extrabold text-[16px] text-amber tabular-nums">{settings.speed.toFixed(1)}×</span>
            </div>
            <div className="flex items-center gap-2.5">
              <button onClick={() => { haptic(); setSpeed(settings.speed - 0.1); }} aria-label={tl('profile.slower')} className="w-11 h-11 rounded-[14px] bg-surface2 grid place-items-center shrink-0"><Minus size={18} /></button>
              <div className="flex-1 min-w-0"><Slider label={tl('profile.speed')} min={0.6} max={1.2} step={0.1} value={settings.speed} onChange={(v) => setSpeed(v)} /></div>
              <button onClick={() => { haptic(); setSpeed(settings.speed + 0.1); }} aria-label={tl('profile.faster')} className="w-11 h-11 rounded-[14px] bg-surface2 grid place-items-center shrink-0"><Plus size={18} /></button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] text-muted">{settings.speed < 0.85 ? tl('profile.speedSlow') : settings.speed > 1.05 ? tl('profile.speedNative') : tl('profile.speedNatural')}</span>
              <Chip onClick={test} active={testing} icon={<Volume2 size={16} />}>{testing ? tl('profile.playing') : tl('profile.test')}</Chip>
            </div>
          </div>
        </motion.div>

        <Group>{tl('profile.experience')}</Group>
        <RowCard>
          <SwitchRow icon={<Captions size={19} />} tint="bg-cyan/10 text-cyan" label={tl('profile.subtitles')} sub={tl('profile.subtitlesSub')} on={settings.subtitles} onChange={(v) => setSettings({ subtitles: v })} />
          <SwitchRow icon={<HeartPulse size={19} />} tint="bg-rose/10 text-rose" label={tl('profile.emotion')} sub={tl('profile.emotionSub')} on={settings.emotionAdaptive} onChange={(v) => setSettings({ emotionAdaptive: v })} />
          <SwitchRow icon={<Vibrate size={19} />} tint="bg-mint/15 text-mint" label={tl('profile.haptics')} sub={tl('profile.hapticsSub')} on={settings.haptics} onChange={(v) => setSettings({ haptics: v })} />
        </RowCard>

        {/* reminders (FEAT-005 v2): on/off, the 20:00 streak one, the time (tap only) and the streak freezes */}
        <Group>{tl('reminders.group')}</Group>
        <div lang={appLang} data-testid="reminders" className="contents">
          <RowCard>
            <SwitchRow icon={<Bell size={19} />} tint="bg-amber/15 text-amber" label={tl('reminders.smart')} sub={remindPerm === 'denied' && settings.smartReminders ? tl('reminders.denied') : tl('reminders.smartSub', { name: companion.name })} on={settings.smartReminders} onChange={(v) => { setSettings({ smartReminders: v }); if (v) void askRemind(); void syncReminders(true); }} />
            {settings.smartReminders && (
              <>
                <SwitchRow icon={<Sparkles size={19} />} tint="bg-rose/10 text-rose" label={minor ? tl('reminders.evening') : tl('reminders.streak')} sub={minor ? tl('reminders.eveningSub') : tl('reminders.streakSub')} on={settings.streakReminder !== false} onChange={(v) => { setSettings({ streakReminder: v }); void syncReminders(true); }} />
                <Row flat icon={<Clock size={19} />} tint="bg-cyan/10 text-cyan" title={tl('reminders.time')} sub={<span data-testid="remind-time">{timeSub}</span>} onClick={() => setTimeOpen(true)} />
              </>
            )}
            <Row flat icon={<Snowflake size={19} />} tint="bg-cyan/10 text-cyan" title={tl('reminders.freeze')}
              sub={<span data-testid="freeze-sub">{freezes === null ? tl('reminders.freezeLater') : <>{tl('reminders.freezeHow')}{freezeSaved ? <><br />{tl('reminders.freezeSaved', { date: dayLabel(freezeSaved, appLang) })}</> : null}</>}</span>}
              right={freezes === null ? undefined : (
                <span className="shrink-0 flex flex-col items-end gap-1" data-testid="freeze-count" data-n={freezes}>
                  <span className="flex gap-1" aria-hidden>{[0, 1].map((i) => <span key={i} className={`w-7 h-7 rounded-full grid place-items-center ${i < freezes ? 'bg-cyan/15 text-cyan' : 'bg-surface2 text-dim'}`}><Snowflake size={15} /></span>)}</span>
                  <span className="text-[12px] font-bold text-muted whitespace-nowrap">{tl('reminders.freezeCount', { n: freezes })}</span>
                </span>
              )} />
          </RowCard>
        </div>

        <Group>{tl('profile.tutor')}</Group>
        <Row icon={<MiniOrb image={companion.image} size={44}>{companion.name[0]}</MiniOrb>} tint="" title={tl.plural('profile.remembers', s.memory.length, { name: companion.name })} sub={tl('profile.remembersSub')} onClick={() => setMemOpen(true)} right={<span className="text-[14px] font-display font-extrabold text-amber shrink-0">{tl('profile.manage')}</span>} />
        <RowCard>
          <Row flat icon={<Sparkles size={19} />} tint="bg-violet/15 text-violet" title={companion.name} sub={companion.role} onClick={() => navigate('/explore')} />
          <Row flat icon={<AudioLines size={19} />} tint="bg-cyan/10 text-cyan" title={tl('profile.voice')} sub={voiceLabel} onClick={() => navigate('/voices')} />
          <Row flat icon={<MessageSquareText size={19} />} tint="bg-amber/15 text-amber" title={tl('profile.corrPref')} sub={corrText(settings.correctionMode).label} onClick={() => setCorrOpen(true)} />
          <Row flat icon={<PhoneIncoming size={19} />} tint="bg-mint/15 text-mint" title={tl('profile.callPreview')} sub={tl('profile.callPreviewSub', { name: companion.name })} onClick={() => navigate('/call')} />
        </RowCard>

        <Group>{tl('profile.learning')}</Group>
        <RowCard>
          <div className="px-4 py-3 flex flex-col gap-2">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-rose/10 text-rose"><Target size={19} /></span>
              <div className="min-w-0"><h2 className="font-display font-extrabold text-[15px] leading-tight">{tl('profile.goal')}</h2><p className="text-[13px] text-muted mt-0.5">{tl('profile.goalSub')}</p></div>
            </div>
            <div className="flex justify-end"><Stepper value={s.dailyGoal} min={5} max={60} step={5} suffix={tl('profile.minSuffix')} onChange={(v) => s.set({ dailyGoal: v })} /></div>
          </div>
          <Row flat icon={<TrendingUp size={19} />} tint="bg-cyan/10 text-cyan" title={tl('profile.progress')} sub={tl('profile.progressSub')} onClick={() => navigate('/progress')} />
          <Row flat icon={<Award size={19} />} tint="bg-amber/15 text-amber" title={tl('profile.rewards')} sub={tl('profile.rewardsSub')} onClick={() => navigate('/rewards')} />
        </RowCard>
        <Row icon={<Languages size={19} />} tint="bg-cyan/10 text-cyan" title={<span lang={appLang}>{tl('app.language')}</span>}
          sub={<span lang={appLang}>{APP_LANGS.find((l) => l.code === appLang)?.native}</span>} onClick={() => setAppLangOpen(true)} />
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-violet/15 text-violet"><Languages size={19} /></span>
              <div className="min-w-0"><h2 className="font-display font-extrabold text-[15px]">{tl('profile.langs')}</h2><p className="text-[13px] text-muted">{tl('profile.langsSub')}</p></div>
            </div>
            <div className="text-[12px] font-bold text-muted mt-1">{tl('profile.learningLang')}</div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label={tl('profile.learningLangAria')}>
              {LANGUAGES.map((l) => <Chip key={l.code} active={s.learnLang === l.code} onClick={() => s.set({ learnLang: l.code })} className="shrink-0">{l.name}</Chip>)}
            </div>
            <div className="text-[12px] font-bold text-muted mt-1">{tl('profile.explainIn')}</div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label={tl('profile.explainAria')}>
              {EXPLAIN_LANGS.map((c) => <Chip key={c} active={s.explainLang === c} onClick={() => s.set({ explainLang: c })} className="shrink-0">{langByCode(c).native}</Chip>)}
            </div>
          </div>
        </motion.div>

        {/* theme */}
        <motion.div variants={item} className="mt-3">
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <h2 className="eyebrow">{tl('profile.theme')}</h2>
            <Seg<Settings['theme']> label={tl('profile.theme')} solid="bg-ink text-bg" value={settings.theme} onChange={(v) => setSettings({ theme: v })} options={[{ value: 'dark', label: tl('profile.themeDark') }, { value: 'light', label: tl('profile.themeLight') }, { value: 'auto', label: tl('profile.themeAuto') }]} />
          </div>
        </motion.div>

        <Group>{tl('profile.community')}</Group>
        <RowCard>
          <Row flat icon={<UserRound size={19} />} tint="bg-cyan/10 text-cyan" title={tl('profile.identity')} sub={minor ? <span lang={appLang}>{tl('minor.profile.identitySub')}</span> : s.username ? (callReady(s) ? tl('profile.identityReady') : tl('profile.identityFinish')) : tl('profile.identityNew')} onClick={() => navigate('/identity?from=profile')} />
          <Row flat icon={<ShieldCheck size={19} />} tint="bg-mint/15 text-mint" title={tl('profile.privacy')} sub={tl('profile.privacySub')} onClick={() => navigate('/privacy')} />
        </RowCard>

        <Group>{tl('profile.account')}</Group>
        <RowCard>
          {!PLAY_BUILD && <Row flat icon={<Crown size={19} />} tint="bg-amber/15 text-amber" title={tl('profile.planTitle', { plan: planName })} sub={s.plan === 'free' ? tl('profile.planFreeSub') : tl('profile.planManage')} onClick={() => navigate('/membership')} />}
          <Row flat icon={<Smartphone size={19} />} tint="bg-violet/15 text-violet" title={<span className="tabular-nums">{mobile || tl('profile.mobile')}</span>} sub={oldServer ? tl('profile.mobileLocal') : tl('profile.mobileCloud')} />
          <Row flat icon={<Mic size={19} />} tint="bg-cyan/10 text-cyan" title={s.name ? tl('profile.nameIs', { name: s.name }) : tl('profile.nameAdd')} sub={s.name ? tl('profile.nameChange') : tl('profile.nameOnce')} onClick={() => navigate('/account?from=profile')} />
        </RowCard>
        <Row icon={<LogOut size={19} />} tint="bg-rose/10 text-rose" title={tl('profile.signOut')} sub={tl('profile.signOutSub')} onClick={() => setOutOpen(true)} />

        <Group>{tl('profile.data')}</Group>
        <motion.div variants={item} className="flex flex-col gap-2.5">
          <HoldButton icon={<Trash2 size={18} />} done={cleared} doneLabel={tl('profile.historyDeleted')} hint={tl('profile.holdHint')} holdingHint={tl('profile.holdKeep')} onConfirm={() => { s.set({ sessions: [] }); setCleared(true); }}>{tl('profile.historyDelete')}</HoldButton>
          <HoldButton icon={<RotateCcw size={18} />} hint={tl('profile.holdHint')} holdingHint={tl('profile.holdKeep')} onConfirm={() => { s.reset(); navigate('/', { replace: true }); }}>{tl('profile.resetAll')}</HoldButton>
        </motion.div>
        <motion.div variants={item} className="mt-2">
          <button type="button" onClick={() => { haptic(); setDelError(''); setDelOpen(true); }} className="w-full min-h-[72px] rounded-[22px] px-4 py-3 flex items-center gap-3.5 text-left border-[1.5px] border-rose/40 bg-rose/5">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-rose/10 text-rose"><UserX size={19} aria-hidden /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-extrabold text-[15px] leading-tight text-rose">{tl('profile.deleteAccount')}</span>
              <span className="block text-[13px] text-muted leading-snug mt-0.5">{tl('profile.deleteAccountSub')}</span>
            </span>
            <ChevronRight size={20} className="text-rose shrink-0" aria-hidden />
          </button>
        </motion.div>

        <Group>{tl('profile.status')}</Group>
        <motion.div variants={item}>
          <div className="glass rounded-[22px] px-4 py-2">
            {status.map((r, i) => (
              <div key={r.label} className={`flex items-center gap-3 min-h-[44px] ${i < status.length - 1 ? 'border-b border-line/10' : ''}`} role="status">
                <span className="flex-1 text-[14px] font-semibold">{r.label}</span>
                {health === null ? <Skeleton className="w-16 h-4" /> : (
                  <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-bold ${r.ok ? 'bg-mint/15 text-mint' : health.ok ? 'bg-amber/15 text-amber' : 'bg-rose/10 text-rose'}`}>
                    <span className={`w-2 h-2 rounded-full ${r.ok ? 'bg-mint' : health.ok ? 'bg-amber' : 'bg-rose'}`} aria-hidden />{r.ok ? tl('profile.online') : health.ok ? tl('profile.notAvailable') : tl('profile.offline')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </motion.div>

        <Group>{tl('profile.about')}</Group>
        <RowCard>
          <LinkRow icon={<ShieldCheck size={19} />} tint="bg-mint/15 text-mint" title={tl('profile.privacyPolicy')} sub={tl('profile.privacyPolicySub')} href={LEGAL.privacy} />
          <LinkRow icon={<FileText size={19} />} tint="bg-cyan/10 text-cyan" title={tl('profile.terms')} sub={tl('profile.termsSub')} href={LEGAL.terms} />
          <LinkRow icon={<LifeBuoy size={19} />} tint="bg-amber/15 text-amber" title={tl('profile.help')} sub={tl('profile.helpSub')} href={LEGAL.support} />
          <LinkRow icon={<UserX size={19} />} tint="bg-rose/10 text-rose" title={tl('profile.deleteWeb')} sub={tl('profile.deleteWebSub')} href={LEGAL.deleteAccount} />
        </RowCard>

        <motion.div variants={item} className="pt-3"><BrandLine /><p className="text-center text-[12px] leading-4 text-muted mt-1">{tl('profile.version', { v: APP_VERSION })}</p></motion.div>
      </motion.div>

      <Sheet open={outOpen} onClose={() => setOutOpen(false)} title={tl('profile.signOut')}>
        <div className="flex flex-col gap-3 pb-1">
          <h2 className="font-display font-extrabold text-[22px] leading-tight">{tl('profile.out.title')}</h2>
          <div>
            <div className="text-[13px] font-semibold text-muted mb-1.5">{cloudOk === true ? tl('profile.out.removed') : tl('profile.out.removedForGood')}</div>
            <ul className="flex flex-col gap-1.5 text-[14px] text-ink">
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>{tl.plural('profile.out.talks', s.sessions.length)}</span></li>
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>{tl.plural('profile.out.cards', s.vocab.length, { name: companion.name })}</span></li>
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>{tl('profile.out.rest')}</span></li>
            </ul>
          </div>
          {oldServer || xpOnPhoneOnly ? (
            <p role="alert" className="text-[13px] text-amber leading-snug">{tl('profile.out.phoneOnly', { xp: s.xp, n: s.streak, why: oldServer ? tl('profile.out.whyOld') : tl('profile.out.whySync') })}</p>
          ) : (
            <p className="text-[13px] text-muted leading-snug">{cloudOk === true ? tl(minor ? 'profile.out.keptAllMinor' : 'profile.out.keptAll') : tl(minor ? 'profile.out.keptSomeMinor' : 'profile.out.keptSome')}</p>
          )}
          {!oldServer && (cloudOk === false
            ? <p role="alert" className="text-[13px] text-amber leading-snug">{tl('profile.out.unsaved')}</p>
            : cloudOk === true ? <p className="text-[13px] text-muted leading-snug">{tl('profile.out.saved')}</p>
            : <p className="text-[13px] text-muted leading-snug">{tl('profile.out.checking')}</p>)}
          {waiting > 0 && !oldServer && !xpOnPhoneOnly && <p role="alert" className="text-[13px] text-amber leading-snug">{tl.plural('profile.out.waiting', waiting)}</p>}
          <div className="flex gap-3 mt-1">
            <Button variant="ghost" className="flex-1 !px-3" disabled={leaving} onClick={() => setOutOpen(false)}>{tl('profile.out.stay')}</Button>
            <Button variant="danger" className="flex-1 !px-3" disabled={leaving} icon={leaving ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LogOut size={18} />} onClick={() => void signOut()}>{leaving ? tl('profile.out.leaving') : tl('profile.signOut')}</Button>
          </div>
        </div>
      </Sheet>

      <Sheet open={delOpen} onClose={() => { if (!deleting) setDelOpen(false); }} title={tl('profile.deleteAccount')}>
        <div className="flex flex-col gap-3 pb-1">
          <h2 className="font-display font-extrabold text-[22px] leading-tight">{tl('profile.del.title')}</h2>
          <div>
            <div className="text-[13px] font-semibold text-muted mb-1.5">{tl('profile.del.forGood')}</div>
            <ul className="flex flex-col gap-1.5 text-[14px] text-ink">
              {[tl('profile.del.account'), tl('profile.del.xp'), ...(minor ? [] : [tl('profile.del.board')]), tl('profile.del.blocked'), tl('profile.del.phone')].map((t) => (
                <li key={t} className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>{t}</span></li>
              ))}
            </ul>
          </div>
          <p className="text-[13px] text-muted leading-snug">{tl('profile.del.note')}</p>
          {delError && <p role="alert" className="text-[13px] text-rose leading-snug">{delError}</p>}
          <div className={deleting ? 'pointer-events-none opacity-60' : ''}>
            <HoldButton icon={deleting ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <UserX size={18} />} hint={tl('profile.holdHint')} holdingHint={tl('profile.holdKeep')} onConfirm={() => void deleteAccount()}>{deleting ? tl('profile.del.deleting') : tl('profile.del.hold')}</HoldButton>
          </div>
          <Button variant="ghost" className="!min-h-[48px]" disabled={deleting} onClick={() => setDelOpen(false)}>{tl('profile.del.cancel')}</Button>
        </div>
      </Sheet>

      <Sheet open={timeOpen} onClose={() => setTimeOpen(false)} title={tl('reminders.time')}>
        <div lang={appLang} className="flex flex-col gap-3 pb-2">
          <h2 className="font-display font-extrabold text-[20px] leading-tight">{tl('reminders.timeTitle', { name: companion.name })}</h2>
          <div role="radiogroup" aria-label={tl('reminders.time')} className="grid grid-cols-3 gap-2">
            <button role="radio" aria-checked={!chosenTime} onClick={() => pickTime('')} data-time=""
              className={`col-span-3 min-h-[48px] px-3 rounded-[14px] border-2 font-display font-extrabold text-[15px] ${!chosenTime ? 'border-amber bg-amber/10 text-ink' : 'border-ink/10 text-ink'}`}>{tl('reminders.timeAutoOption')}</button>
            {(minor ? REMIND_TIMES_MINOR : REMIND_TIMES).map((t) => {
              const on = chosenTime === t;
              return (
                <button key={t} role="radio" aria-checked={on} onClick={() => pickTime(t)} data-time={t}
                  className={`min-h-[48px] px-1 rounded-[14px] border-2 font-display font-extrabold text-[14px] tabular-nums whitespace-nowrap ${on ? 'border-amber bg-amber/10 text-ink' : 'border-ink/10 text-ink'}`}>{clockLabel(t, appLang)}</button>
              );
            })}
          </div>
          <p className="text-[13px] text-muted leading-snug">{minor ? tl('reminders.timeNoteMinor') : tl('reminders.timeNote')}</p>
          <Button variant="ghost" className="mt-1 !min-h-[48px] !text-[15px]" onClick={() => setTimeOpen(false)}>{tl('reminders.timeDone')}</Button>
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

      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title={tl('profile.edit')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[14px] text-muted">{tl('profile.editSub')}</p>
          <RowCard>
            <Row flat icon={<Mic size={19} />} tint="bg-cyan/10 text-cyan" title={s.name ? tl('profile.nameIs', { name: s.name }) : tl('profile.nameAdd')} sub={s.name ? tl('profile.nameChange') : tl('profile.nameOnce')} onClick={() => { setEditOpen(false); navigate('/account?from=profile'); }} />
            <Row flat icon={<UserRound size={19} />} tint="bg-violet/15 text-violet" title={tl('profile.editLook')} sub={minor ? <span lang={appLang}>{tl('minor.profile.identitySub')}</span> : tl('profile.editLookSub')} onClick={() => { setEditOpen(false); navigate('/identity?from=profile'); }} />
          </RowCard>
          <Button variant="ghost" className="mt-1 !min-h-[48px] !text-[15px]" onClick={() => setEditOpen(false)}>{tl('profile.done')}</Button>
        </div>
      </Sheet>

      <Sheet open={corrOpen} onClose={() => setCorrOpen(false)} title={tl('profile.corrPref')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[14px] text-muted">{tl('profile.corrWhen', { name: companion.name })}</p>
          <CorrectionList label={tl('profile.corrPref')} text={corrText} value={settings.correctionMode} onChange={(v) => setSettings({ correctionMode: v })} />
          <Button variant="ghost" className="mt-1 !min-h-[48px] !text-[15px]" onClick={() => setCorrOpen(false)}>{tl('profile.done')}</Button>
        </div>
      </Sheet>

      <Sheet open={memOpen} onClose={() => setMemOpen(false)} title={tl('profile.memTitle', { name: companion.name })}>
        {s.memory.length === 0 ? (
          <EmptyState icon={<Brain size={26} />} title={tl('profile.memEmpty', { name: companion.name })} />
        ) : (
          <ul className="flex flex-col gap-2 pb-2">
            {s.memory.map((m, i) => (
              <li key={m} className="flex items-center gap-3 rounded-[16px] bg-surface2 pl-4 pr-2 py-2">
                <span className="flex-1 min-w-0 text-[14px]">{m}</span>
                <IconButton label={tl('profile.memForget', { m })} onClick={() => s.removeMemory(i)}><Trash2 size={18} /></IconButton>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </Screen>
  );
}
