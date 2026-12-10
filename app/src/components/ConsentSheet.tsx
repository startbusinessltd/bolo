// DPDP consent, app side: the tick-boxes (sign-in screen and the one-time sheet) and that sheet.
// Three purposes (server/consentlog.js): 'service' is required ("I have read the Privacy Notice and agree..."), 'memory' (Kai
// remembers things) and 'analytics' (anonymous usage counting) are optional and start unticked. No answer on the server = no.
// The sheet: an account that signed in before the boxes existed (no 'service' yes for the current notice version) sees it once
// per app start, only on the tab screens, until it is saved. "Not now" hides it until the next start.
import { Check, ExternalLink, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Sheet } from '@/components/ui';
import { api, type ConsentFlags } from '@/lib/api';
import { LEGAL } from '@/lib/config';
import { setEventsEnabled } from '@/lib/events';
import { useStore } from '@/lib/store';
import { useT } from '@/lib/i18n';

export type ConsentChoice = ConsentFlags;
export const NO_CONSENT: ConsentChoice = { service: false, memory: false, analytics: false };

/** Copy the account's optional answers into this phone: Kai's memory and usage counting follow them (no answer = off). */
export function applyConsents(c: Partial<ConsentFlags> | null | undefined) {
  if (!c) return;
  if (typeof c.analytics === 'boolean') setEventsEnabled(c.analytics);
  if (typeof c.memory === 'boolean' && useStore.getState().settings.remember !== c.memory) useStore.getState().setSettings({ remember: c.memory });
}

/** One tick-box row: a real checkbox (keyboard and screen readers), drawn large, the whole row taps. */
function Box({ id, on, onChange, disabled, children, sub }: { id: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: ReactNode; sub?: string }) {
  return (
    <label htmlFor={id} className="flex items-start gap-3 min-h-[44px] py-1 cursor-pointer">
      <input id={id} type="checkbox" className="peer sr-only" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className={`mt-0.5 shrink-0 w-6 h-6 rounded-[8px] border-2 grid place-items-center transition-colors peer-focus-visible:ring-2 ring-cyan ${on ? 'bg-cyan border-cyan text-bg' : 'border-ink/30'}`}>{on && <Check size={15} strokeWidth={3.5} />}</span>
      <span className="min-w-0">
        <span className="block text-[14px] text-ink font-semibold leading-snug [html[lang=hi]_&]:leading-relaxed">{children}</span>
        {sub && <span className="block text-[13px] text-muted leading-snug mt-0.5 [html[lang=hi]_&]:leading-relaxed">{sub}</span>}
      </span>
    </label>
  );
}

/**
 * The three boxes. `onNotice` opens the in-app Privacy Notice (the sign-in screen keeps its typed number meanwhile).
 * Terms open in the browser.
 */
export function ConsentBoxes({ value, onChange, disabled, onNotice, idPrefix = 'consent' }: { value: ConsentChoice; onChange: (v: ConsentChoice) => void; disabled?: boolean; onNotice: () => void; idPrefix?: string }) {
  const t = useT();
  const set = (k: keyof ConsentChoice) => (v: boolean) => onChange({ ...value, [k]: v });
  const link = 'underline text-ink font-bold';
  return (
    <div className="flex flex-col gap-1.5" data-testid="consent-boxes">
      <Box id={`${idPrefix}-service`} on={value.service} onChange={set('service')} disabled={disabled}>
        {t.rich('signupConsent.required', { notice: <a href="/privacy-notice" className={link} onClick={(e) => { e.preventDefault(); onNotice(); }}>{t('signupConsent.notice')}</a> })}
      </Box>
      <Box id={`${idPrefix}-memory`} on={value.memory} onChange={set('memory')} disabled={disabled} sub={t('signupConsent.memorySub')}>{t('signupConsent.memory')}</Box>
      <Box id={`${idPrefix}-analytics`} on={value.analytics} onChange={set('analytics')} disabled={disabled} sub={t('signupConsent.analyticsSub')}>{t('signupConsent.analytics')}</Box>
      <p className="text-[13px] text-muted leading-snug [html[lang=hi]_&]:leading-relaxed">
        {t('signupConsent.optionalNote')}{' '}
        {t.rich('signupConsent.termsLine', { terms: <a href={LEGAL.terms} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); window.open(LEGAL.terms, '_blank', 'noopener'); }} className={`${link} inline-flex items-center gap-0.5`}>{t('login.terms')}<ExternalLink size={12} aria-hidden /></a> })}
      </p>
    </div>
  );
}

let askedThisStart = false;      // "Not now" or saved: not asked again until the app starts again

/** The one-time sheet for an account without the required consent. `show` = a calm moment (a tab screen, set up, signed in). */
export default function ConsentSheet({ show }: { show: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const token = useStore((s) => s.token);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<ConsentChoice>(NO_CONSENT);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const checked = useRef('');

  // once per account per app start: ask the server; the optional answers are copied to this phone either way
  useEffect(() => {
    if (!show || !token || checked.current === token) return;
    checked.current = token;
    let alive = true;
    api.consents().then((s) => {
      if (!alive || useStore.getState().token !== token) return;
      applyConsents(s.consents);
      if (s.needed && !askedThisStart) { setChoice({ ...s.consents, service: false }); setOpen(true); }
    }).catch(() => { checked.current = ''; });   // offline or an older server: try again on the next tab screen
    return () => { alive = false; };
  }, [show, token]);
  useEffect(() => { if (!token) { setOpen(false); checked.current = ''; } }, [token]);

  const later = () => { if (busy) return; askedThisStart = true; setOpen(false); };
  const save = async () => {
    if (busy || !choice.service) return;
    setBusy(true); setErr(false);
    try {
      const s = await api.setConsents(choice, 'sheet');
      applyConsents(s.consents);
      askedThisStart = true; setOpen(false);
    } catch { setErr(true); }
    setBusy(false);
  };

  return (
    <Sheet open={open && show} onClose={later} title={t('signupConsent.sheetTitle')}>
      <div className="flex flex-col gap-3 pb-1" data-testid="consent-sheet">
        <p className="text-[15px] text-ink leading-snug [html[lang=hi]_&]:leading-relaxed">{t('signupConsent.sheetLead')}</p>
        <ConsentBoxes value={choice} onChange={(v) => { setErr(false); setChoice(v); }} disabled={busy} idPrefix="sheet-consent" onNotice={() => { setOpen(false); checked.current = ''; navigate('/privacy-notice'); }} />
        {err && <p role="alert" className="text-[13px] text-rose">{t('signupConsent.err')}</p>}
        {!choice.service && <p className="text-[13px] text-muted">{t('signupConsent.needRequired')}</p>}
        <div className="flex flex-col gap-2">
          <Button disabled={!choice.service || busy} aria-busy={busy} icon={busy ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={20} />} onClick={() => void save()} data-testid="consent-sheet-save">{busy ? t('signupConsent.saving') : t('signupConsent.save')}</Button>
          <Button variant="ghost" disabled={busy} onClick={later} data-testid="consent-sheet-later">{t('signupConsent.later')}</Button>
        </div>
      </div>
    </Sheet>
  );
}
