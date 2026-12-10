// DPDP grievance desk: send a complaint (category + text) and follow your tickets, with their status, due date and our reply.
// Open without the age and onboarding gates (anyone signed in may complain); signed out, it asks to sign in.
import { motion } from 'framer-motion';
import { ChevronRight, Loader2, MessageSquareReply, RotateCcw, ScrollText } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Pill, Screen, Skeleton, item, stagger } from '@/components/ui';
import { ApiError, GRIEVANCE_CATEGORIES, api, type Grievance as Ticket, type GrievanceCategory } from '@/lib/api';
import { haptic, useStore } from '@/lib/store';
import { useT, type Key } from '@/lib/i18n';

const MIN = 10, MAX = 2000;
const TONE = { open: 'amber', in_progress: 'accent', resolved: 'mint', rejected: 'neutral' } as const;

export default function Grievance() {
  const t = useT();
  const navigate = useNavigate();
  const token = useStore((s) => s.token);
  const [category, setCategory] = useState<GrievanceCategory | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const alive = useRef(true);
  const fmt = (iso: string) => new Intl.DateTimeFormat(t.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

  const load = useCallback(async () => {
    setLoadErr(false); setTickets(null);
    try { const r = await api.grievances(); if (alive.current) setTickets(r.tickets); } catch { if (alive.current) setLoadErr(true); }
  }, []);
  useEffect(() => { alive.current = true; if (token) void load(); return () => { alive.current = false; }; }, [token, load]);

  const len = text.trim().length;
  const ready = !!category && len >= MIN && len <= MAX && !busy;
  const send = async () => {
    if (!ready || !category) return;
    haptic(); setBusy(true); setMsg(null);
    try {
      const r = await api.fileGrievance(category, text.trim());
      if (!alive.current) return;
      setMsg({ ok: true, text: t('grievance.sent', { id: r.ticket.id, days: r.targetDays }) });
      setText(''); setCategory(null);
      setTickets((all) => [r.ticket, ...(all ?? [])]);
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof ApiError ? e.code : '';
      const status = e instanceof ApiError ? e.status : -1;
      setMsg({ ok: false, text: code === 'OPEN_LIMIT' ? t('grievance.err.open', { n: 5 }) : code === 'DAY_LIMIT' ? t('grievance.err.day') : code === 'TOO_MANY' ? t('grievance.err.many') : code === 'TOO_SHORT' ? t('grievance.min', { n: MIN }) : status === 0 ? t('grievance.err.offline') : t('grievance.err.generic') });
    }
    if (alive.current) setBusy(false);
  };

  if (!token) {
    return (
      <Screen back title={t('grievance.title')}>
        <div className="flex flex-col gap-4 pt-4" lang={t.lang}>
          <p className="text-[15px] leading-relaxed">{t('grievance.signin')}</p>
          <Button onClick={() => navigate('/login')}>{t('grievance.signinBtn')}</Button>
          <button type="button" onClick={() => navigate('/privacy-notice')} className="min-h-[44px] inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan self-start"><ScrollText size={15} aria-hidden />{t('grievance.notice')}</button>
        </div>
      </Screen>
    );
  }

  return (
    <Screen back title={t('grievance.title')}>
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-2 pb-8" lang={t.lang} data-testid="grievance">
        <motion.p variants={item} className="text-[15px] leading-relaxed px-1">{t('grievance.lead')}</motion.p>

        <motion.div variants={item} className="glass rounded-[22px] p-4 flex flex-col gap-3">
          <h2 id="g-cat" className="font-display font-extrabold text-[15px]">{t('grievance.category')}</h2>
          <div role="radiogroup" aria-labelledby="g-cat" className="flex flex-wrap gap-2">
            {GRIEVANCE_CATEGORIES.map((c) => {
              const on = category === c;
              return (
                <button key={c} type="button" role="radio" aria-checked={on} data-cat={c} onClick={() => { haptic(); setCategory(c); setMsg(null); }}
                  className={`min-h-[44px] px-3.5 rounded-full border-2 text-[14px] font-bold ${on ? 'border-cyan bg-cyan/10 text-ink' : 'border-ink/10 text-ink'}`}>{t(`grievance.cat.${c}` as Key)}</button>
              );
            })}
          </div>
          <label htmlFor="g-text" className="font-display font-extrabold text-[15px] mt-1">{t('grievance.text')}</label>
          <textarea id="g-text" value={text} maxLength={MAX} rows={5} onChange={(e) => { setText(e.target.value); setMsg(null); }} placeholder={t('grievance.placeholder')}
            className="w-full rounded-[16px] bg-surface2 border border-ink/10 px-3.5 py-3 text-[15px] leading-relaxed resize-y min-h-[120px] focus:outline-none focus:border-cyan" />
          <div className="flex justify-between gap-2 text-[12px] text-muted">
            <span>{len > 0 && len < MIN ? t('grievance.min', { n: MIN }) : ''}</span>
            <span className="tabular-nums">{t('grievance.count', { n: len, max: MAX })}</span>
          </div>
          <Button disabled={!ready} onClick={() => void send()} icon={busy ? <Loader2 size={18} className="animate-spin" /> : undefined} data-testid="grievance-send">{busy ? t('grievance.sending') : t('grievance.send')}</Button>
          {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-[14px] leading-snug ${msg.ok ? 'text-mint' : 'text-rose'}`}>{msg.text}</p>}
        </motion.div>

        <motion.h2 variants={item} className="eyebrow px-1 mt-2">{t('grievance.mine')}</motion.h2>
        <motion.div variants={item} className="flex flex-col gap-2.5" data-testid="grievance-list">
          {loadErr ? (
            <div className="glass rounded-[22px] p-4 flex items-center gap-3">
              <p className="flex-1 text-[14px]">{t('grievance.loadFail')}</p>
              <button type="button" onClick={() => void load()} className="min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-bold text-cyan"><RotateCcw size={15} aria-hidden />{t('grievance.retry')}</button>
            </div>
          ) : tickets === null ? (
            <div className="flex flex-col gap-2.5" role="status" aria-label={t('grievance.loading')}><Skeleton className="h-24 !rounded-[22px]" /><Skeleton className="h-24 !rounded-[22px]" /></div>
          ) : tickets.length === 0 ? (
            <p className="glass rounded-[22px] p-4 text-[14px] text-muted">{t('grievance.none')}</p>
          ) : tickets.map((g) => (
            <div key={g.id} className="glass rounded-[22px] p-4 flex flex-col gap-2" data-ticket={g.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-extrabold text-[14px] tabular-nums">{g.id}</span>
                <Pill tone={g.overdue ? 'rose' : TONE[g.status]}>{t(`grievance.status.${g.status}` as Key)}</Pill>
                {g.overdue && <Pill tone="rose">{t('grievance.late')}</Pill>}
              </div>
              <div className="text-[12px] text-muted">{t(`grievance.cat.${g.category}` as Key)} · {t('grievance.sentOn', { date: fmt(g.createdAt) })}{g.status === 'open' || g.status === 'in_progress' ? ` · ${t('grievance.due', { date: fmt(g.dueAt) })}` : ''}</div>
              <p className="text-[14px] leading-snug whitespace-pre-wrap break-words">{g.text}</p>
              {g.reply && (
                <div className="rounded-[16px] bg-surface2 px-3.5 py-2.5">
                  <div className="text-[12px] font-bold text-cyan flex items-center gap-1.5"><MessageSquareReply size={14} aria-hidden />{t('grievance.reply')}{g.repliedAt ? ` · ${fmt(g.repliedAt)}` : ''}</div>
                  <p className="text-[14px] leading-snug whitespace-pre-wrap break-words mt-1" data-testid="grievance-reply">{g.reply}</p>
                </div>
              )}
            </div>
          ))}
        </motion.div>

        <motion.button variants={item} type="button" onClick={() => { haptic(); navigate('/privacy-notice'); }} className="glass rounded-[20px] min-h-[56px] px-4 py-3 flex items-center gap-3 text-left mt-2">
          <ScrollText size={18} className="text-cyan shrink-0" aria-hidden />
          <span className="flex-1 font-bold text-[15px]">{t('grievance.notice')}</span>
          <ChevronRight size={18} className="text-dim shrink-0" aria-hidden />
        </motion.button>
      </motion.div>
    </Screen>
  );
}
