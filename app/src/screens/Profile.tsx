import { motion } from 'framer-motion';
import { AudioLines, Award, Bell, Brain, Captions, ChevronRight, Crown, HeartPulse, Loader2, Lock, LogOut, MessageSquareText, Mic, PhoneIncoming, RotateCcw, ShieldCheck, Smartphone, Trash2, TrendingUp, UserRound, Vibrate, Volume2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLine, maskMobile } from '@/components/BrandLine';
import { MiniOrb } from '@/components/Orb';
import { useOldServer } from '@/components/Safety';
import { Bar, Button, Card, Chip, EmptyState, IconBadge, IconButton, Pill, Screen, Segmented, Sheet, Skeleton, Slider, Stepper, Title, Toggle, goToLogin, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { APP_VERSION, serverIsOld } from '@/lib/config';
import { flushBeforeLeaving } from '@/lib/owed';
import { EXPLAIN_LANGS, LANGUAGES, PLANS, companionById, langByCode } from '@/lib/data';
import { callReady, levelFromXp, measuredLevel, useStore, type Settings } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { speak } from '@/lib/voice';
import { Avatar, CorrectionList, correctionLabel } from './parts/IdentityParts';
import { HoldButton } from './parts/ProgressHold';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <motion.section variants={item}>
      <Card className="flex flex-col gap-3">
        <h2 className="font-display font-bold text-[16px]">{title}</h2>
        {children}
      </Card>
    </motion.section>
  );
}
const IconDot = ({ children }: { children: ReactNode }) => <IconBadge tone="soft" size={40}>{children}</IconBadge>;

function SwitchRow({ icon, label, sub, on, onChange }: { icon: ReactNode; label: string; sub: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 min-h-[48px]">
      <IconDot>{icon}</IconDot>
      <div className="flex-1 min-w-0"><div className="text-[15px] font-semibold">{label}</div><div className="text-[12px] text-muted">{sub}</div></div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}
function LinkRow({ left, label, sub, onClick }: { left: ReactNode; label: string; sub?: string; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.98 }} onClick={onClick} className="w-full flex items-center gap-3 min-h-[48px] text-left">
      {left}
      <span className="flex-1 min-w-0"><span className="block text-[15px] font-semibold truncate">{label}</span>{sub && <span className="block text-[12px] text-muted leading-snug">{sub}</span>}</span>
      <ChevronRight size={20} className="text-dim shrink-0" />
    </motion.button>
  );
}

type Health = { llm: boolean; stt: boolean; mithi: boolean };

export default function Profile() {
  const navigate = useNavigate();
  const s = useStore();
  const { settings, setSettings } = s;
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
    void api.signOut(); clearAccount(); goToLogin(navigate);
  };
  // Signing out removes this person's data from the phone, so it is asked first and says exactly what goes.
  const [outOpen, setOutOpen] = useState(false);
  const oldServer = useOldServer();
  const waiting = s.outbox.length;                                   // results the server has not confirmed yet
  const xpOnPhoneOnly = !s.xpImported && s.xp > 0;                   // XP that was never taken over by the server
  const [memOpen, setMemOpen] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);

  const [corrOpen, setCorrOpen] = useState(false);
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

  return (
    <Screen nav>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-3 pb-8">
        <motion.div variants={item} className="mb-2">
          <Title lead="Make Bolo yours">Your <em>settings</em></Title>
        </motion.div>

        <motion.div variants={item}>
          <Card glow>
            <div className="flex items-center gap-3">
              <Avatar id={s.avatar} name={s.username || s.name || 'You'} size={60} ring />
              <div className="flex-1 min-w-0">
                <div className="font-display font-extrabold text-[20px] leading-tight break-words">{s.username || 'No community name yet'}</div>
                <div className="text-[13px] text-muted mt-0.5">{measuredLevel(s.dna) ? `${measuredLevel(s.dna)} · ` : ''}Level {lv.level} · {langByCode(s.learnLang).name}</div>
                <div className="mt-2"><Pill tone={s.plan === 'free' ? 'neutral' : 'solid'} icon={<Crown size={14} aria-hidden />}>{planName}</Pill></div>
              </div>
            </div>
            <div className="mt-3 rounded-2xl bg-surface2 hairline px-3 py-2.5 flex items-center gap-2.5">
              <Lock size={16} className="text-dim shrink-0" aria-hidden />
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold truncate">{s.name || 'Guest learner'}{mobile ? <span className="text-muted font-normal tabular-nums"> · {mobile}</span> : null}</div>
                <div className="text-[12px] text-muted">Only you see this</div>
              </div>
            </div>
            <Bar value={(lv.into / lv.need) * 100} className="!h-2.5 mt-4" />
            <div className="text-[12px] text-muted mt-2 tabular-nums"><span className="text-ink font-semibold">{lv.into}</span> / {lv.need} XP</div>
          </Card>
        </motion.div>

        <Section title="Community">
          <LinkRow left={<IconDot><UserRound size={18} /></IconDot>} label="Community identity" sub={s.username ? (callReady(s) ? 'Name, avatar and interests' : 'Finish setup to unlock calls') : 'Choose a name and avatar'} onClick={() => navigate('/identity?from=profile')} />
          <LinkRow left={<IconDot><ShieldCheck size={18} /></IconDot>} label="Privacy and blocked users" sub="What other learners can see" onClick={() => navigate('/privacy')} />
        </Section>

        <Section title="Tutor">
          <LinkRow left={<IconDot><AudioLines size={18} /></IconDot>} label="Tutor voice" sub={voiceLabel} onClick={() => navigate('/voices')} />
          <LinkRow left={<IconDot><MessageSquareText size={18} /></IconDot>} label="Correction preference" sub={correctionLabel(settings.correctionMode)} onClick={() => setCorrOpen(true)} />
        </Section>

        <Section title="Your journey">
          <LinkRow left={<IconDot><Award size={18} /></IconDot>} label="Achievements" sub="Badges and medals" onClick={() => navigate('/rewards')} />
          <LinkRow left={<IconDot><TrendingUp size={18} /></IconDot>} label="Progress" sub="Scores, streak and speaking time" onClick={() => navigate('/progress')} />
        </Section>

        <Section title="Correction style">
          <Segmented<Settings['correctionStyle']> id="correction" value={settings.correctionStyle} onChange={(v) => setSettings({ correctionStyle: v })} options={[{ value: 'gentle', label: 'Gentle' }, { value: 'balanced', label: 'Balanced' }, { value: 'strict', label: 'Strict' }]} />
        </Section>

        <Section title="Voice speed">
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="font-display font-extrabold text-[36px] leading-none tabular-nums">{settings.speed.toFixed(1)}<span className="text-[15px] font-semibold text-muted ml-0.5">x</span></div>
              <div className="text-[12px] text-muted mt-1.5">{settings.speed < 0.85 ? 'Slow and clear' : settings.speed > 1.05 ? 'Native pace' : 'Natural'}</div>
            </div>
            <Chip onClick={test} active={testing} icon={<Volume2 size={16} />}>{testing ? 'Playing' : 'Test'}</Chip>
          </div>
          <Slider label="Voice speed" min={0.6} max={1.2} step={0.1} value={settings.speed} onChange={(v) => setSettings({ speed: Math.round(v * 10) / 10 })} />
        </Section>

        <Section title="Experience">
          <SwitchRow icon={<Captions size={18} />} label="Live subtitles" sub="See words as they are spoken" on={settings.subtitles} onChange={(v) => setSettings({ subtitles: v })} />
          <SwitchRow icon={<HeartPulse size={18} />} label="Emotion-adaptive tutor" sub="Slows down when you sound stuck" on={settings.emotionAdaptive} onChange={(v) => setSettings({ emotionAdaptive: v })} />
          <SwitchRow icon={<Vibrate size={18} />} label="Haptics" sub="Tiny taps on actions" on={settings.haptics} onChange={(v) => setSettings({ haptics: v })} />
          <SwitchRow icon={<Bell size={18} />} label="Smart reminders" sub="Nudges at your best time" on={settings.smartReminders} onChange={(v) => setSettings({ smartReminders: v })} />
        </Section>

        <Section title="Languages">
          <div className="text-[13px] text-muted">I am learning</div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label="Learning language">
            {LANGUAGES.map((l) => <Chip key={l.code} active={s.learnLang === l.code} onClick={() => s.set({ learnLang: l.code })} className="shrink-0">{l.name}</Chip>)}
          </div>
          <div className="text-[13px] text-muted mt-1">Explain in</div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label="Explanation language">
            {EXPLAIN_LANGS.map((c) => <Chip key={c} active={s.explainLang === c} onClick={() => s.set({ explainLang: c })} className="shrink-0">{langByCode(c).native}</Chip>)}
          </div>
        </Section>

        <Section title="Companion">
          <LinkRow left={<MiniOrb image={companion.image} size={48}>{companion.name[0]}</MiniOrb>} label={companion.name} sub={companion.role} onClick={() => navigate('/explore')} />
        </Section>

        <Section title="Memory">
          <LinkRow left={<IconDot><Brain size={18} /></IconDot>} label={`${companion.name} remembers ${s.memory.length} thing${s.memory.length === 1 ? '' : 's'}`} sub="You decide what stays" onClick={() => setMemOpen(true)} />
        </Section>

        <Section title="Daily goal">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[13px] text-muted">Minutes of speaking</div>
            <Stepper value={s.dailyGoal} min={5} max={60} step={5} suffix=" min" onChange={(v) => s.set({ dailyGoal: v })} />
          </div>
          <LinkRow left={<IconDot><PhoneIncoming size={18} /></IconDot>} label="Preview a call" sub={`See how ${companion.name} rings you`} onClick={() => navigate('/call')} />
        </Section>

        <Section title="Theme">
          <Segmented<Settings['theme']> id="theme" value={settings.theme} onChange={(v) => setSettings({ theme: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'auto', label: 'Auto' }]} />
        </Section>

        <Section title="Membership">
          <LinkRow left={<IconDot><Crown size={18} /></IconDot>} label={`${planName} plan`} sub={s.plan === 'free' ? 'Unlock every language and companion' : 'Manage your plan'} onClick={() => navigate('/membership')} />
        </Section>

        <Section title="Account">
          <div className="flex items-center gap-3 min-h-[48px]">
            <IconDot><Smartphone size={18} /></IconDot>
            <div className="flex-1 min-w-0"><div className="text-[15px] font-semibold tabular-nums">{mobile || 'Mobile number'}</div><div className="text-[12px] text-muted">Your talks, words and settings stay on this device</div></div>
          </div>
          <LinkRow left={<IconDot><Mic size={18} /></IconDot>} label={s.name ? `Your name: ${s.name}` : 'Add your name'} sub={s.name ? 'Say it again to change it' : 'Say it once, no typing'} onClick={() => navigate('/account?from=profile')} />
          <Button variant="ghost" className="!min-h-[48px] !text-[15px]" icon={<LogOut size={18} />} onClick={() => setOutOpen(true)}>Sign out</Button>
        </Section>

        <Section title="Your data">
          <HoldButton icon={<Trash2 size={18} />} done={cleared} doneLabel="Conversation history deleted" onConfirm={() => { s.set({ sessions: [] }); setCleared(true); }}>Delete conversation history</HoldButton>
          <HoldButton icon={<RotateCcw size={18} />} onConfirm={() => { s.reset(); navigate('/', { replace: true }); }}>Reset everything</HoldButton>
        </Section>

        <Section title="System status">
          {status.map((r) => (
            <div key={r.label} className="flex items-center gap-3 min-h-[32px]" role="status">
              <span className="flex-1 text-[14px]">{r.label}</span>
              {health === null ? <Skeleton className="w-16 h-4" /> : (
                <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <span className={`w-2.5 h-2.5 rounded-full ${r.ok ? 'bg-mint' : 'bg-rose'}`} aria-hidden />{r.ok ? 'Online' : 'Offline'}
                </span>
              )}
            </div>
          ))}
        </Section>

        <motion.div variants={item} className="pt-3"><BrandLine /><p className="text-center text-[12px] leading-4 text-muted mt-1">Version {APP_VERSION}</p></motion.div>
      </motion.div>

      <Sheet open={outOpen} onClose={() => setOutOpen(false)} title="Sign out">
        <div className="flex flex-col gap-3 pb-1">
          <h2 className="font-display font-extrabold text-[22px] leading-tight">Sign out of this phone?</h2>
          <div>
            <div className="text-[13px] font-semibold text-muted mb-1.5">Removed from this phone for good</div>
            <ul className="flex flex-col gap-1.5 text-[14px] text-ink">
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>Your {s.sessions.length} {s.sessions.length === 1 ? 'talk' : 'talks'} and their recaps</span></li>
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>Your {s.vocab.length} word {s.vocab.length === 1 ? 'card' : 'cards'} and what {companion.name} remembers</span></li>
              <li className="flex items-start gap-2"><Trash2 size={15} className="text-rose shrink-0 mt-[3px]" aria-hidden /><span>Your level check result, goals, reminders and settings</span></li>
            </ul>
          </div>
          {oldServer || xpOnPhoneOnly ? (
            <p role="alert" className="text-[13px] text-amber leading-snug">Your {s.xp} XP and {s.streak}-day streak are only on this phone right now ({oldServer ? 'our server cannot store them yet' : 'they are not synced yet'}). Signing out deletes them too.</p>
          ) : (
            <p className="text-[13px] text-muted leading-snug">Kept on your account: your XP, streak, badges and community name. They come back when you sign in with the same number.</p>
          )}
          {waiting > 0 && !oldServer && !xpOnPhoneOnly && <p role="alert" className="text-[13px] text-amber leading-snug">{waiting} {waiting === 1 ? 'result has' : 'results have'} not reached the server yet. We try to send {waiting === 1 ? 'it' : 'them'} once more as you sign out; what cannot be sent then is lost with its XP.</p>}
          <div className="flex gap-3 mt-1">
            <Button variant="ghost" className="flex-1 !px-3" disabled={leaving} onClick={() => setOutOpen(false)}>Stay</Button>
            <Button variant="danger" className="flex-1 !px-3" disabled={leaving} icon={leaving ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LogOut size={18} />} onClick={() => void signOut()}>{leaving ? 'Signing out' : 'Sign out'}</Button>
          </div>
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
              <li key={m} className="flex items-center gap-3 rounded-2xl bg-surface2 hairline pl-4 pr-2 py-2">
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
