// Settings (Phase 2): everything that is a preference, moved out of Profile so Profile stays short.
// How Kai corrects you, voice speed, the experience switches and theme, reminders, the app / learning / explain
// languages, your data, system status and the About links. All taps, no typing.
import { motion } from 'framer-motion';
import { Bell, Captions, Check, ChevronRight, Clock, FileText, MessageSquareWarning, ScrollText, HeartPulse, LifeBuoy, Languages, MessageSquareText, Minus, Plus, RotateCcw, ShieldCheck, Snowflake, Sparkles, Trash2, UserX, Vibrate, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLine } from '@/components/BrandLine';
import { Button, Chip, Screen, Sheet, Skeleton, Slider, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { APP_VERSION, LEGAL } from '@/lib/config';
import { EXPLAIN_LANGS, LANGUAGES, companionById, langByCode } from '@/lib/data';
import { haptic, useStore, type CorrectionMode, type Settings as SettingsT } from '@/lib/store';
import { speak } from '@/lib/voice';
import { APP_LANGS, setAppLang, useT } from '@/lib/i18n';
import { DEFAULT_TIME, clampTime, learnedTime, syncReminders, useReminderPermission } from '@/lib/notify';
import { CorrectionList } from './parts/IdentityParts';
import { HoldButton } from './parts/ProgressHold';
import { CORR_TEXT, Group, LinkRow, REMIND_TIMES, REMIND_TIMES_MINOR, Row, RowCard, STYLE_HINT, Seg, SwitchRow, clockLabel, dayLabel } from './parts/SettingsParts';
import { DeleteAccountSheet } from './parts/DeleteAccountSheet';
import { useLangName } from '@/lib/dataText';

/** `ok` = the API answered; the three flags say whether each service is configured / reachable from the server. */
type Health = { ok: boolean; llm: boolean; stt: boolean; mithi: boolean };

export default function Settings() {
  const navigate = useNavigate();
  const s = useStore();
  const { settings, setSettings } = s;
  const [remindPerm, askRemind] = useReminderPermission();   // reminders: the phone's notification permission (web: nothing)
  const companion = companionById(s.companionId);
  const tl = useT();
  const ln = useLangName();
  const appLang = tl.lang;
  const corrText = (id: CorrectionMode) => ({ label: tl(CORR_TEXT[id][0]), sub: tl(CORR_TEXT[id][1]) });
  const minor = s.ageGate && s.ageBand === '13-17';

  const [corrOpen, setCorrOpen] = useState(false);
  const [appLangOpen, setAppLangOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { let live = true; api.health().then((h) => { if (live) setHealth(h); }); return () => { live = false; }; }, []);

  const test = async () => {
    if (testing) return;
    setTesting(true);
    try { await speak(langByCode(s.learnLang).hello, { lang: s.learnLang, voice: s.tutorVoice || companion.voice, rate: settings.speed }); } catch { /* audio unavailable */ }
    setTesting(false);
  };
  const setSpeed = (v: number) => setSettings({ speed: Math.round(Math.max(0.6, Math.min(1.2, v)) * 10) / 10 });
  const status = [
    { label: tl('profile.statusBrain'), ok: health?.llm },
    { label: tl('profile.statusStt'), ok: health?.stt },
    { label: tl('profile.statusVoice'), ok: health?.mithi },
  ];

  // reminders: the time shown (chosen, else learned, else 19:00; never in quiet hours) and the streak freezes from the server
  const chosenTime = /^\d{2}:\d{2}$/.test(settings.remindTime || '') ? settings.remindTime : '';
  const learned = learnedTime(s.practiceTimes, Date.now());
  const timeSub = chosenTime ? tl('reminders.timeChosen', { time: clockLabel(clampTime(chosenTime, minor), appLang) })
    : learned ? `${tl('reminders.timeAuto', { time: clockLabel(clampTime(learned, minor), appLang) })} · ${tl('reminders.timeAutoSub')}`
    : tl('reminders.timeAutoNew', { time: clockLabel(clampTime(DEFAULT_TIME, minor), appLang) });
  const freezes = s.progress && typeof s.progress.freezes === 'number' ? Math.max(0, Math.min(2, s.progress.freezes)) : null;
  const savedDay = s.progress?.freezeSaved || '';
  const freezeSaved = savedDay && Date.now() - Date.parse(`${savedDay}T00:00:00Z`) <= 14 * 86400000 ? savedDay : '';
  const pickTime = (v: string) => { haptic(); setSettings({ remindTime: v }); void syncReminders(true); };

  return (
    <Screen back title={tl('settings.title')}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-1 pb-8" data-testid="settings">
        {/* how the tutor corrects: style + when */}
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <h2 className="eyebrow">{tl('profile.correctHow', { name: companion.name })}</h2>
            <Seg<SettingsT['correctionStyle']> label={tl('profile.correctStyle')} value={settings.correctionStyle} onChange={(v) => setSettings({ correctionStyle: v })} options={[{ value: 'gentle', label: tl('profile.style.gentle') }, { value: 'balanced', label: tl('profile.style.balanced') }, { value: 'strict', label: tl('profile.style.strict') }]} />
            <p className="text-[13px] text-muted">{tl(STYLE_HINT[settings.correctionStyle])}</p>
          </div>
        </motion.div>
        <Row icon={<MessageSquareText size={19} />} tint="bg-amber/15 text-amber" title={tl('profile.corrPref')} sub={corrText(settings.correctionMode).label} onClick={() => setCorrOpen(true)} />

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
          <SwitchRow icon={<Volume2 size={19} />} tint="bg-amber/15 text-amber" label={tl('profile.sound')} sub={tl('profile.soundSub')} on={settings.sound !== false} onChange={(v) => setSettings({ sound: v })} />
        </RowCard>
        <motion.div variants={item}>
          <div className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
            <h2 className="eyebrow">{tl('profile.theme')}</h2>
            <Seg<SettingsT['theme']> label={tl('profile.theme')} solid="bg-ink text-bg" value={settings.theme} onChange={(v) => setSettings({ theme: v })} options={[{ value: 'dark', label: tl('profile.themeDark') }, { value: 'light', label: tl('profile.themeLight') }, { value: 'auto', label: tl('profile.themeAuto') }]} />
            <h2 className="eyebrow mt-2">{tl('profile.textSize')}</h2>
            <Seg<SettingsT['textSize']> label={tl('profile.textSize')} solid="bg-ink text-bg" value={settings.textSize ?? 'normal'} onChange={(v) => setSettings({ textSize: v })} options={[{ value: 'normal', label: tl('profile.textNormal') }, { value: 'large', label: tl('profile.textLarge') }, { value: 'xl', label: tl('profile.textXl') }]} />
          </div>
        </motion.div>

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

        {/* languages: app language (one tap), learning language, explain language */}
        <Group>{tl('settings.languages')}</Group>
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
              {LANGUAGES.map((l) => <Chip key={l.code} active={s.learnLang === l.code} onClick={() => s.set({ learnLang: l.code })} className="shrink-0">{ln(l.code)}</Chip>)}
            </div>
            <div className="text-[12px] font-bold text-muted mt-1">{tl('profile.explainIn')}</div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label={tl('profile.explainAria')}>
              {EXPLAIN_LANGS.map((c) => <Chip key={c} active={s.explainLang === c} onClick={() => s.set({ explainLang: c })} className="shrink-0">{langByCode(c).native /* each language under its own name */}</Chip>)}
            </div>
          </div>
        </motion.div>

        <Group>{tl('profile.data')}</Group>
        <motion.div variants={item} className="flex flex-col gap-2.5">
          <HoldButton icon={<Trash2 size={18} />} done={cleared} doneLabel={tl('profile.historyDeleted')} hint={tl('profile.holdHint')} holdingHint={tl('profile.holdKeep')} onConfirm={() => { s.set({ sessions: [] }); setCleared(true); }}>{tl('profile.historyDelete')}</HoldButton>
          <HoldButton icon={<RotateCcw size={18} />} hint={tl('profile.holdHint')} holdingHint={tl('profile.holdKeep')} onConfirm={() => { s.reset(); navigate('/', { replace: true }); }}>{tl('profile.resetAll')}</HoldButton>
        </motion.div>
        <motion.div variants={item} className="mt-2">
          <button type="button" onClick={() => { haptic(); setDelOpen(true); }} className="w-full min-h-[72px] rounded-[22px] px-4 py-3 flex items-center gap-3.5 text-left border-[1.5px] border-rose/40 bg-rose/5">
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
          <Row flat icon={<ScrollText size={19} />} tint="bg-mint/15 text-mint" title={tl('notice.row')} sub={tl('notice.rowSub')} onClick={() => navigate('/privacy-notice')} />
          <LinkRow icon={<ShieldCheck size={19} />} tint="bg-mint/15 text-mint" title={tl('notice.btn.policy')} sub={tl('profile.privacyPolicySub')} href={LEGAL.privacy} />
          <Row flat icon={<MessageSquareWarning size={19} />} tint="bg-rose/10 text-rose" title={tl('grievance.row')} sub={tl('grievance.rowSub')} onClick={() => navigate('/grievance')} />
          <LinkRow icon={<FileText size={19} />} tint="bg-cyan/10 text-cyan" title={tl('profile.terms')} sub={tl('profile.termsSub')} href={LEGAL.terms} />
          <Row flat icon={<LifeBuoy size={19} />} tint="bg-amber/15 text-amber" title={tl('profile.help')} sub={tl('help.rowSub')} onClick={() => navigate('/help')} />
          <LinkRow icon={<UserX size={19} />} tint="bg-rose/10 text-rose" title={tl('profile.deleteWeb')} sub={tl('profile.deleteWebSub')} href={LEGAL.deleteAccount} />
        </RowCard>

        <motion.div variants={item} className="pt-3"><BrandLine /><p className="text-center text-[12px] leading-4 text-muted mt-1">{tl('profile.version', { v: APP_VERSION })}</p></motion.div>
      </motion.div>

      <DeleteAccountSheet open={delOpen} onClose={() => setDelOpen(false)} minor={minor} />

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

      <Sheet open={corrOpen} onClose={() => setCorrOpen(false)} title={tl('profile.corrPref')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[14px] text-muted">{tl('profile.corrWhen', { name: companion.name })}</p>
          <CorrectionList label={tl('profile.corrPref')} text={corrText} value={settings.correctionMode} onChange={(v) => setSettings({ correctionMode: v })} />
          <Button variant="ghost" className="mt-1 !min-h-[48px] !text-[15px]" onClick={() => setCorrOpen(false)}>{tl('profile.done')}</Button>
        </div>
      </Sheet>
    </Screen>
  );
}
