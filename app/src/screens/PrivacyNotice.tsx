// DPDP Act privacy notice: who we are, what we collect and why, who processes it, how long it is kept, your rights,
// parents, and the grievance officer. Open without signing in (the sign-up screen links here). The company and the
// grievance officer come from the server (GET /api/legal); the rest is written from what the server really keeps.
import { motion } from 'framer-motion';
import { Baby, Building2, Clock, Download, ExternalLink, FileText, Globe2, Hand, Mail, MessageSquareWarning, Scale, Settings2, ShieldCheck, Trash2, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pill, Screen, item, stagger } from '@/components/ui';
import { api, type LegalInfo } from '@/lib/api';
import { LEGAL, apiUrl } from '@/lib/config';
import { haptic } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';

/** What the app collects, in the order the notice lists it (keys notice.c.<id>.t / .w). */
const COLLECT = ['mobile', 'name', 'birth', 'profile', 'voice', 'lessons', 'memory', 'progress', 'safety', 'signin', 'usage', 'crash', 'purchase', 'photo', 'grievance'] as const;
/** Outside services the server code can send data to. `always` = part of every set-up (our own servers). */
const PROCESSORS: { id: string; key: Key; always?: boolean }[] = [
  { id: 'groq', key: 'notice.p.groq' }, { id: 'openrouter', key: 'notice.p.openrouter' }, { id: 'openai', key: 'notice.p.openai' },
  { id: 'azure', key: 'notice.p.azure' }, { id: 'speechace', key: 'notice.p.speechace' }, { id: 'fast2sms', key: 'notice.p.fast2sms' },
  { id: 'cloudflare', key: 'notice.p.cloudflare' },
  { id: 'play', key: 'notice.p.play' }, { id: 'mithi', key: 'notice.p.mithi', always: true }, { id: 'own', key: 'notice.p.own', always: true },
];
const KEEP: Key[] = ['notice.keep.account', 'notice.keep.voice', 'notice.keep.logs', 'notice.keep.memory', 'notice.keep.crash', 'notice.keep.photo', 'notice.keep.deleted'];
const RIGHTS: Key[] = ['notice.rights.access', 'notice.rights.correct', 'notice.rights.erase', 'notice.rights.withdraw', 'notice.rights.nominate', 'notice.rights.complain'];

function Section({ icon: Icon, tint, title, children, id }: { icon: LucideIcon; tint: string; title: string; children: ReactNode; id: string }) {
  return (
    <motion.section variants={item} aria-labelledby={id} className="glass rounded-[22px] p-4 flex flex-col gap-2.5">
      <div className="flex items-center gap-3.5">
        <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${tint}`}><Icon size={19} aria-hidden /></span>
        <h2 id={id} className="flex-1 font-display font-extrabold text-[16px] leading-tight">{title}</h2>
      </div>
      {children}
    </motion.section>
  );
}

const ext = (href: string, label: ReactNode) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-bold text-cyan underline break-all">{label}</a>;

export default function PrivacyNotice() {
  const t = useT();
  const navigate = useNavigate();
  const [legal, setLegal] = useState<LegalInfo | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    api.legal().then((l) => { if (alive) setLegal(l); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);
  const org = legal?.org || 'BSoft';
  const active = new Set(legal?.processors ?? []);
  const adultsOnly = legal?.teens === false;            // the server is adults-only (MIN_AGE=18)
  const known = new Set(PROCESSORS.map((p) => p.id));
  const others = [...active].filter((id) => !known.has(id));
  const date = (iso: string) => { const d = new Date(`${iso}T00:00:00`); return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(t.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(d); };
  const go = (to: string) => { haptic(); navigate(to); };
  const support = ext(LEGAL.support, t('notice.grv.support'));
  const btn = 'min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-bold bg-cyan/10 text-cyan';

  return (
    <Screen back title={t('notice.title')}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-2.5 pt-2 pb-8" lang={t.lang} data-testid="privacy-notice">
        <motion.p variants={item} className="text-[15px] leading-relaxed px-1">{t('notice.lead')}</motion.p>
        {legal && <motion.p variants={item} className="text-[12px] text-muted px-1" data-testid="notice-version">{t('notice.version', { v: legal.noticeVersion, date: date(legal.noticeUpdated) })}</motion.p>}

        <Section id="n-who" icon={Building2} tint="bg-violet/15 text-violet" title={t('notice.who.h')}>
          <p className="text-[14px] leading-relaxed">{t('notice.who.body', { org })}</p>
        </Section>

        <Section id="n-collect" icon={FileText} tint="bg-cyan/10 text-cyan" title={t('notice.collect.h')}>
          <ul className="flex flex-col gap-2">
            {COLLECT.map((c) => (
              <li key={c} className="rounded-[16px] bg-surface2 px-3.5 py-2.5">
                <div className="text-[14px] font-bold leading-snug">{t(`notice.c.${c}.t` as Key)}</div>
                <div className="text-[13px] text-muted leading-snug mt-0.5">{c === 'birth' && adultsOnly ? t('notice.c.birth.w18') : t(`notice.c.${c}.w` as Key)}</div>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="n-share" icon={Globe2} tint="bg-mint/15 text-mint" title={t('notice.share.h')}>
          <p className="text-[14px] leading-relaxed">{t('notice.share.lead')}</p>
          <ul className="flex flex-col gap-2" data-testid="notice-processors">
            {PROCESSORS.map((p) => {
              const on = p.always || active.has(p.id);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-[16px] bg-surface2 px-3.5 py-2.5">
                  <span className="flex-1 min-w-[60%] text-[14px] leading-snug">{t(p.key)}</span>
                  {!p.always && legal && <Pill tone={on ? 'mint' : 'neutral'}>{on ? t('notice.p.on') : t('notice.p.optional')}</Pill>}
                </li>
              );
            })}
            {others.map((id) => (
              <li key={id} className="flex flex-wrap items-center gap-2 rounded-[16px] bg-surface2 px-3.5 py-2.5">
                <span className="flex-1 min-w-[60%] text-[14px] leading-snug">{t('notice.p.other', { name: id })}</span>
                <Pill tone="mint">{t('notice.p.on')}</Pill>
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-muted leading-snug">{t('notice.share.abroad')}</p>
        </Section>

        <Section id="n-keep" icon={Clock} tint="bg-amber/15 text-amber" title={t('notice.keep.h')}>
          <ul className="flex flex-col gap-1.5 text-[14px] leading-snug list-disc pl-5 marker:text-dim">
            {KEEP.map((k) => <li key={k}>{t(k)}</li>)}
          </ul>
        </Section>

        <Section id="n-rights" icon={ShieldCheck} tint="bg-mint/15 text-mint" title={t('notice.rights.h')}>
          <ul className="flex flex-col gap-1.5 text-[14px] leading-snug list-disc pl-5 marker:text-dim">
            {RIGHTS.map((k) => <li key={k}>{t(k)}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={() => go('/privacy')} className={btn}><Download size={15} aria-hidden />{t('notice.btn.download')}</button>
            <button type="button" onClick={() => go('/privacy')} className={btn}><Settings2 size={15} aria-hidden />{t('notice.btn.privacy')}</button>
            <button type="button" onClick={() => go('/settings')} className={btn}><Trash2 size={15} aria-hidden />{t('notice.btn.delete')}</button>
            <button type="button" onClick={() => go('/grievance')} className={btn} data-testid="notice-complain"><MessageSquareWarning size={15} aria-hidden />{t('notice.btn.complain')}</button>
          </div>
        </Section>

        <Section id="n-withdraw" icon={Hand} tint="bg-violet/15 text-violet" title={t('notice.withdraw.h')}>
          <p className="text-[14px] leading-relaxed">{t('notice.withdraw.body')}</p>
        </Section>

        {adultsOnly ? (
          <Section id="n-parents" icon={Baby} tint="bg-amber/15 text-amber" title={t('notice.adults.h')}>
            <p className="text-[14px] leading-relaxed">{t('notice.adults.body')}</p>
          </Section>
        ) : (
          <Section id="n-parents" icon={Baby} tint="bg-amber/15 text-amber" title={t('notice.parents.h')}>
            <ul className="flex flex-col gap-1.5 text-[14px] leading-snug list-disc pl-5 marker:text-dim">
              <li>{t('notice.parents.consent')}</li>
              <li>{t('notice.parents.safe')}</li>
              <li>{t.rich('notice.parents.withdraw', { link: ext(apiUrl('/parent'), apiUrl('/parent')) })}</li>
              <li>{t('notice.parents.under13')}</li>
            </ul>
          </Section>
        )}

        <Section id="n-grv" icon={Mail} tint="bg-cyan/10 text-cyan" title={t('notice.grv.h')}>
          <div className="text-[14px] leading-relaxed flex flex-col gap-1" data-testid="notice-grievance">
            {!legal && !failed && <p className="text-muted">{t('notice.grv.loading')}</p>}
            {failed && <p>{t.rich('notice.grv.fail', { link: support })}</p>}
            {legal?.grievance && (
              <>
                <p className="font-bold">{t('notice.grv.name', { name: legal.grievance.name })}</p>
                <p>{t.rich('notice.grv.email', { email: ext(`mailto:${legal.grievance.email}`, legal.grievance.email) })}</p>
                {legal.grievance.phone && <p>{t.rich('notice.grv.phone', { phone: ext(`tel:${legal.grievance.phone.replace(/[^\d+]/g, '')}`, legal.grievance.phone) })}</p>}
              </>
            )}
            {legal && !legal.grievance && <p>{t.rich('notice.grv.none', { link: support })}</p>}
            {legal && <p className="text-muted">{t('notice.grv.time', { sla: legal.slaDays, target: legal.targetDays })}</p>}
          </div>
          <button type="button" onClick={() => go('/grievance')} className={`${btn} self-start`}><MessageSquareWarning size={15} aria-hidden />{t('notice.btn.complain')}</button>
        </Section>

        <Section id="n-board" icon={Scale} tint="bg-rose/10 text-rose" title={t('notice.board.h')}>
          <p className="text-[14px] leading-relaxed">{t('notice.board.body')}</p>
        </Section>

        <motion.a variants={item} href={LEGAL.privacy} target="_blank" rel="noopener noreferrer" className="glass rounded-[20px] min-h-[56px] px-4 py-3 flex items-center gap-3 font-bold text-[15px]">
          <span className="flex-1">{t('notice.btn.policy')}</span><ExternalLink size={16} className="text-dim shrink-0" aria-hidden />
        </motion.a>
      </motion.div>
    </Screen>
  );
}
