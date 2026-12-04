import { motion } from 'framer-motion';
import { AudioLines, Award, Brain, Crown, Loader2, Lock, LogOut, Mic, Pencil, PhoneIncoming, Settings2, ShieldCheck, Smartphone, Sparkles, Target, Trash2, TrendingUp, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { maskMobile } from '@/components/BrandLine';
import { MiniOrb } from '@/components/Orb';
import { useOldServer } from '@/components/Safety';
import { Button, EmptyState, IconButton, Screen, Sheet, Stepper, goToLogin, item, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { PLAY_BUILD, serverIsOld } from '@/lib/config';
import { flushBeforeLeaving } from '@/lib/owed';
import { PLANS, companionById, langByCode } from '@/lib/data';
import { callReady, haptic, levelFromXp, measuredLevel, useStore } from '@/lib/store';
import { clearAccount } from '@/lib/sync';
import { flushCloud, isCloudSaved } from '@/lib/cloud';
import { useT } from '@/lib/i18n';
import { Avatar } from './parts/IdentityParts';
import { Group, Row, RowCard } from './parts/SettingsParts';

// Profile is about YOU: the hero card (with "Edit profile"), your tutor, your progress, community identity and privacy,
// your plan and sign-out. Every preference (correction, voice speed, reminders, languages, theme, data) lives in /settings.
export default function Profile() {
  const navigate = useNavigate();
  const s = useStore();
  const companion = companionById(s.companionId);
  const lv = levelFromXp(s.xp);
  // The whole screen uses the phrase book (useT also claims <html lang>).
  const tl = useT();
  const appLang = tl.lang;
  const planRaw = PLANS.find((p) => p.id === s.plan)?.name ?? 'Free';
  const planName = planRaw === 'Free' ? tl('profile.planFree') : planRaw === 'Family' ? tl('profile.planFamily') : planRaw;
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
  const [memOpen, setMemOpen] = useState(false);
  // Age gate (FEAT-007): a 13-17 account is in safe mode (no public name, no calls with strangers, no leaderboard, no analytics)
  const minor = s.ageGate && s.ageBand === '13-17';
  // name of the chosen tutor voice: undefined = loading, null = could not load (falls back to the id)
  const [voiceName, setVoiceName] = useState<string | null | undefined>(undefined);
  const tutorVoice = s.tutorVoice;

  useEffect(() => {
    if (!tutorVoice) return;
    let live = true; setVoiceName(undefined);
    api.voices().then((all) => { if (live) setVoiceName(all.find((v) => v.id === tutorVoice)?.name ?? null); }).catch(() => { if (live) setVoiceName(null); });
    return () => { live = false; };
  }, [tutorVoice]);
  const voiceLabel = !tutorVoice ? tl('profile.voiceOwn', { name: companion.name }) : voiceName === undefined ? tl('profile.loading') : voiceName ?? tutorVoice[0].toUpperCase() + tutorVoice.slice(1);

  const level = measuredLevel(s.dna);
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

        <Group>{tl('profile.tutor')}</Group>
        <Row icon={<MiniOrb image={companion.image} size={44}>{companion.name[0]}</MiniOrb>} tint="" title={tl.plural('profile.remembers', s.memory.length, { name: companion.name })} sub={tl('profile.remembersSub')} onClick={() => setMemOpen(true)} right={<span className="text-[14px] font-display font-extrabold text-amber shrink-0">{tl('profile.manage')}</span>} />
        <RowCard>
          <Row flat icon={<Sparkles size={19} />} tint="bg-violet/15 text-violet" title={companion.name} sub={companion.role} onClick={() => navigate('/explore')} />
          <Row flat icon={<AudioLines size={19} />} tint="bg-cyan/10 text-cyan" title={tl('profile.voice')} sub={voiceLabel} onClick={() => navigate('/voices')} />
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
        <Row icon={<Settings2 size={19} />} tint="bg-violet/15 text-violet" title={tl('settings.title')} sub={tl('settings.rowSub')} onClick={() => navigate('/settings')} testId="open-settings" />
        <Row icon={<LogOut size={19} />} tint="bg-rose/10 text-rose" title={tl('profile.signOut')} sub={tl('profile.signOutSub')} onClick={() => setOutOpen(true)} />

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
