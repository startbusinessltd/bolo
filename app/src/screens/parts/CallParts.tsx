// Shared pieces of the community-call screens (CallLobby + CallRoom).
// Only the public identity of the other person is ever rendered here: avatar, username, language, level.
import { motion, useReducedMotion } from 'framer-motion';
import { Ban, Check, Flag, Loader2, PauseCircle, Search, ShieldOff, TriangleAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Orb } from '@/components/Orb';
import { Button, Sheet, spring } from '@/components/ui';
import { ApiError, api, whyFailed, type ReportReason } from '@/lib/api';
import { LEGAL } from '@/lib/config';
import { REPORT_REASONS, avatarById } from '@/lib/data';
import type { CallError, MatchPref } from '@/lib/rtc';
import { haptic } from '@/lib/store';
import { t, useT, type Key, type TFn } from '@/lib/i18n';

export const mmss = (s: number) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** Initial on the avatar's own gradient (the two colours come from AVATARS in data.ts). Never a photo. */
export function PeerAvatar({ avatar, username, size = 72 }: { avatar: string; username: string; size?: number }) {
  const a = avatarById(avatar);
  return (
    <div aria-hidden className="rounded-full grid place-items-center shrink-0 font-display font-extrabold text-white" style={{ width: size, height: size, fontSize: size * 0.55, lineHeight: 1, background: `linear-gradient(145deg, ${a.from}, ${a.to})` }} data-name={username}>
      {a.face}
    </div>
  );
}

/** Searching visual: the app orb with a spinning sweep and two calm pulses. */
export function Radar() {
  const reduce = useReducedMotion();
  return (
    <div className="relative grid place-items-center" aria-hidden>
      {!reduce && [0, 1].map((i) => (
        <motion.span key={i} className="absolute rounded-full border-2 border-cyan/50" style={{ width: 150, height: 150 }}
          animate={{ scale: [1, 2], opacity: [0.5, 0] }} transition={{ duration: 2.8, delay: i * 1.4, repeat: Infinity, ease: 'easeOut' }} />
      ))}
      <div className="w-[200px] h-[200px] grid place-items-center"><Orb size={130} state="thinking"><Search size={40} /></Orb></div>
    </div>
  );
}

/** Ring that empties as the time to answer runs out. */
export function CountdownRing({ left, total, size = 132, children }: { left: number; total: number; size?: number; children: ReactNode }) {
  const tl = useT();
  const stroke = 6; const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  const part = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} role="timer" aria-label={tl.plural('callparts.secondsLeft', left)}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line) / 0.1)" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={left <= 5 ? 'rgb(var(--amber))' : 'rgb(var(--cyan))'} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c}
          initial={false} animate={{ strokeDashoffset: c * (1 - part) }} transition={{ duration: 1, ease: 'linear' }} />
      </svg>
      {children}
    </div>
  );
}

/** Round call control with a visible label. 56 px target. */
export function ControlButton({ icon, label, onClick, tone = 'neutral', active = false, disabled = false, busy = false }: {
  icon: ReactNode; label: string; onClick: () => void; tone?: 'neutral' | 'danger' | 'warn'; active?: boolean; disabled?: boolean; busy?: boolean;
}) {
  const look = tone === 'danger' ? 'w-16 h-16 bg-rose text-white shadow-[0_4px_0_rgb(var(--rose)/0.55)]' : tone === 'warn' ? 'w-14 h-14 glass text-rose' : active ? 'w-14 h-14 bg-cyan/15 text-cyan border border-cyan/50' : 'w-14 h-14 glass text-ink';
  return (
    <div className="flex flex-col items-center gap-1.5 min-w-0">
      <motion.button aria-label={label} aria-pressed={tone === 'neutral' ? active : undefined} disabled={disabled} whileTap={disabled ? undefined : { scale: 0.9 }} transition={spring}
        onClick={() => { haptic(); onClick(); }} className={`rounded-full grid place-items-center ${look} ${disabled ? 'opacity-40' : ''}`}>
        {busy ? <Loader2 size={22} className="animate-spin" aria-hidden /> : icon}
      </motion.button>
      <span className="text-[12px] font-semibold text-muted text-center leading-tight">{label}</span>
    </div>
  );
}

/** Matching preference. "Opposite gender" is shown but cannot be picked unless the user's gender is male or female. */
export function PrefPicker({ value, onChange, canOpposite }: { value: MatchPref; onChange: (v: MatchPref) => void; canOpposite: boolean }) {
  const tl = useT();
  const options: { value: MatchPref; label: string }[] = [{ value: 'any', label: tl('callparts.prefAny') }, { value: 'opposite', label: tl('callparts.prefOpposite') }, { value: 'same', label: tl('callparts.prefSame') }];
  return (
    <div className="bg-ink/5 hairline rounded-[20px] p-1 flex gap-1" role="radiogroup" aria-label={tl('callparts.prefAria')}>
      {options.map((o) => {
        const off = o.value === 'opposite' && !canOpposite; const on = o.value === value;
        return (
          <button key={o.value} role="radio" aria-checked={on} aria-disabled={off} disabled={off} onClick={() => { haptic(); onChange(o.value); }}
            className={`relative flex-1 min-h-[48px] rounded-2xl px-2 py-1.5 text-center ${off ? 'opacity-40 cursor-not-allowed' : ''}`}>
            {on && <motion.span initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring} className="absolute inset-0 rounded-2xl bg-surface border-2 border-cyan shadow-sm" />}
            <span className={`relative block text-[13px] leading-tight ${on ? 'text-cyan font-bold' : 'text-ink/80 font-medium'}`}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const RULES: Key[] = ['callparts.rule1', 'callparts.rule2', 'callparts.rule3', 'callparts.rule4'];
export function RulesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tl = useT();
  return (
    <Sheet open={open} onClose={onClose} title={tl('callparts.rulesTitle')}>
      <ul className="space-y-3 mb-5">
        {RULES.map((r) => (
          <li key={r} className="flex gap-3 text-[14px] text-ink/90"><Check size={18} className="text-mint shrink-0 mt-0.5" aria-hidden /><span>{tl(r)}</span></li>
        ))}
      </ul>
      <Button variant="ghost" onClick={onClose}>{tl('callparts.gotIt')}</Button>
    </Sheet>
  );
}

/** Why a report or a block did not go through, without blaming the phone's connection when the server is the cause. */
const notSent = (tl: TFn, e: unknown, what: string, again: string) => {
  const k = whyFailed(e);
  return k === 'offline' ? tl('callparts.notSentOffline', { what, again })
    : k === 'unreachable' ? tl('callparts.notSentUnreachable', { what, again })
      : tl('callparts.notSentServer', { what, again });
};

function Failure({ children }: { children: ReactNode }) {
  return <p role="alert" className="flex gap-2 text-[13px] text-rose mb-3"><TriangleAlert size={16} className="shrink-0 mt-0.5" aria-hidden /><span>{children}</span></p>;
}

/** Pick a reason, send the report (the server also blocks the person), then `onDone`. */
export function ReportSheet({ open, onClose, uid, username, callId, onDone }: { open: boolean; onClose: () => void; uid: string; username: string; callId: string; onDone: () => void }) {
  const tl = useT();
  const [busy, setBusy] = useState<ReportReason | ''>('');
  const [fail, setFail] = useState('');
  useEffect(() => { if (open) { setFail(''); setBusy(''); } }, [open]);
  const submit = async (reason: ReportReason) => {
    if (busy) return;
    setBusy(reason); setFail('');
    try { await api.report(uid, callId, reason); setBusy(''); onDone(); }
    catch (e) {
      setBusy('');
      setFail(e instanceof ApiError && e.code === 'NO_CALL' ? tl('callparts.noCall') : notSent(tl, e, tl('callparts.reportNotSent'), tl('callparts.againReason')));
    }
  };
  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title={tl('callparts.reportTitle', { name: username })}>
      <p className="text-[14px] text-muted mb-3">{tl('callparts.reportLead')}</p>
      {fail && <Failure>{fail}</Failure>}
      <div className="space-y-2 mb-4">
        {REPORT_REASONS.map((r) => (
          <button key={r.id} disabled={!!busy} onClick={() => { haptic(); void submit(r.id); }} className={`w-full min-h-[54px] rounded-2xl border-2 px-4 flex items-center justify-between gap-3 text-left text-[15px] font-semibold text-ink ${busy === r.id ? 'border-rose bg-rose/10' : 'border-ink/10 bg-surface'} ${busy && busy !== r.id ? 'opacity-40' : ''}`}>
            <span>{r.label}</span>
            {busy === r.id ? <Loader2 size={18} className="animate-spin text-cyan shrink-0" aria-label={tl('callparts.sending')} /> : <Flag size={16} className="text-rose/70 shrink-0" aria-hidden />}
          </button>
        ))}
      </div>
      <Button variant="ghost" disabled={!!busy} onClick={onClose}>{tl('callparts.cancel')}</Button>
    </Sheet>
  );
}

/** Confirm, block, then `onDone`. */
export function BlockSheet({ open, onClose, uid, username, onDone }: { open: boolean; onClose: () => void; uid: string; username: string; onDone: () => void }) {
  const tl = useT();
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<'' | 'full' | 'net'>('');
  const [why, setWhy] = useState('');
  useEffect(() => { if (open) { setFail(''); setBusy(false); } }, [open]);
  const go = async () => {
    if (busy) return;
    setBusy(true); setFail('');
    // BLOCK_LIST_FULL: the server keeps at most 500 blocked people and did NOT block this one, so it must not look blocked
    try { await api.block(uid); setBusy(false); onDone(); } catch (e) { setBusy(false); setWhy(notSent(tl, e, tl('callparts.notBlocked', { name: username }), tl('callparts.againTry'))); setFail(e instanceof ApiError && e.code === 'BLOCK_LIST_FULL' ? 'full' : 'net'); }
  };
  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title={tl('callparts.blockTitle', { name: username })}>
      <p className="text-[14px] text-muted mb-4">{tl('callparts.blockLead', { name: username })}</p>
      {fail === 'net' && <Failure>{why}</Failure>}
      {fail === 'full' && <Failure>{tl('callparts.blockFull', { name: username })}</Failure>}
      <div className="flex gap-3">
        <Button variant="ghost" disabled={busy} onClick={onClose}>{tl('callparts.cancel')}</Button>
        <Button variant="danger" disabled={busy} icon={busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Ban size={18} aria-hidden />} onClick={() => void go()}>{busy ? tl('callparts.blocking') : tl('callparts.block')}</Button>
      </div>
    </Sheet>
  );
}

/** Plain-words copy for every way a search or call can fail (read in the app language each time it is shown). */
const copy = (title: Key, body: Key) => ({ get title() { return t(title); }, get body() { return t(body); } });
export const ERROR_COPY: Record<Exclude<CallError, ''>, { title: string; body: string }> = {
  MIC: copy('callparts.err.mic.title', 'callparts.err.mic.body'),
  NO_MIC: copy('callparts.err.noMic.title', 'callparts.err.noMic.body'),
  MIC_BUSY: copy('callparts.err.micBusy.title', 'callparts.err.micBusy.body'),
  OFFLINE: copy('callparts.err.offline.title', 'callparts.err.offline.body'),
  UNREACHABLE: copy('callparts.err.unreachable.title', 'callparts.err.unreachable.body'),
  UNAVAILABLE: copy('callparts.err.unavailable.title', 'callparts.err.unavailable.body'),
  PROFILE_INCOMPLETE: copy('callparts.err.profile.title', 'callparts.err.profile.body'),
  SUSPENDED: copy('callparts.err.suspended.title', 'callparts.err.suspended.body'),
  BANNED: copy('callparts.err.banned.title', 'callparts.err.banned.body'),
  RATE_LIMIT: copy('callparts.err.rateLimit.title', 'callparts.err.rateLimit.body'),
  BUSY: copy('callparts.err.busy.title', 'callparts.err.busy.body'),
  PREF_NEEDS_GENDER: copy('callparts.err.prefGender.title', 'callparts.err.prefGender.body'),
  CALLS_OFF: copy('callparts.err.callsOff.title', 'callparts.err.callsOff.body'),
  CONNECT_FAILED: copy('callparts.err.connectFailed.title', 'callparts.err.connectFailed.body'),
  NO_START: copy('callparts.err.noStart.title', 'callparts.err.noStart.body'),
  AUTH: copy('callparts.err.auth.title', 'callparts.err.auth.body'),
  BAD_STATE: copy('callparts.err.badState.title', 'callparts.err.badState.body'),
};

/** Conversation starters. Static on purpose: no AI call during a private call. */
export interface StarterTopic { id: string; label: string; lines: string[]; }
const T = (id: string, label: string, lines: string[]): StarterTopic => ({ id, label, lines });
const STARTERS: Record<string, StarterTopic[]> = {
  en: [
    T('hello', 'Say hello', ['Hi! How is your day going so far?', 'Nice to meet you. How long have you been learning English?']),
    T('hobby', 'Hobbies', ['What do you like to do in your free time?', 'Is there a hobby you would love to try one day?']),
    T('food', 'Food', ['What is your favourite dish, and who makes it best?', 'What did you eat today? Was it good?']),
    T('travel', 'Travel', ['Which place would you love to visit, and why?', 'Tell me about the best trip you have taken.']),
    T('work', 'Work or study', ['What do you do, and what do you like about it?', 'What are you studying or working on these days?']),
    T('films', 'Movies and music', ['Which movie could you watch again and again?', 'What kind of music do you listen to?']),
  ],
  hi: [
    T('hello', 'नमस्ते', ['नमस्ते! आपका दिन कैसा चल रहा है?', 'आपसे मिलकर अच्छा लगा। आप हिंदी कब से सीख रहे हैं?']),
    T('hobby', 'शौक', ['खाली समय में आपको क्या करना पसंद है?', 'कोई ऐसा शौक है जो आप कभी आज़माना चाहते हैं?']),
    T('food', 'खाना', ['आपका पसंदीदा खाना क्या है?', 'आज आपने क्या खाया? कैसा लगा?']),
    T('travel', 'घूमना', ['आप कहाँ घूमने जाना चाहते हैं, और क्यों?', 'अपनी सबसे अच्छी यात्रा के बारे में बताइए।']),
    T('work', 'काम या पढ़ाई', ['आप क्या करते हैं, और उसमें क्या अच्छा लगता है?', 'आजकल आप क्या पढ़ रहे हैं या किस पर काम कर रहे हैं?']),
    T('films', 'फ़िल्में और संगीत', ['कौन सी फ़िल्म आप बार-बार देख सकते हैं?', 'आप किस तरह का संगीत सुनते हैं?']),
  ],
  es: [
    T('hello', 'Saludar', ['¡Hola! ¿Qué tal va tu día?', 'Mucho gusto. ¿Cuánto tiempo llevas aprendiendo español?']),
    T('hobby', 'Aficiones', ['¿Qué te gusta hacer en tu tiempo libre?', '¿Hay alguna afición que te gustaría probar?']),
    T('food', 'Comida', ['¿Cuál es tu plato favorito?', '¿Qué has comido hoy? ¿Estaba rico?']),
    T('travel', 'Viajes', ['¿Qué lugar te gustaría visitar y por qué?', 'Cuéntame sobre tu mejor viaje.']),
    T('work', 'Trabajo o estudios', ['¿A qué te dedicas y qué te gusta de ello?', '¿Qué estás estudiando o haciendo estos días?']),
    T('films', 'Cine y música', ['¿Qué película podrías ver una y otra vez?', '¿Qué tipo de música escuchas?']),
  ],
  fr: [
    T('hello', 'Dire bonjour', ['Bonjour ! Comment se passe ta journée ?', 'Enchanté. Depuis combien de temps apprends-tu le français ?']),
    T('hobby', 'Loisirs', ['Qu’est-ce que tu aimes faire pendant ton temps libre ?', 'Y a-t-il un loisir que tu aimerais essayer ?']),
    T('food', 'Cuisine', ['Quel est ton plat préféré ?', 'Qu’est-ce que tu as mangé aujourd’hui ? C’était bon ?']),
    T('travel', 'Voyages', ['Quel endroit aimerais-tu visiter, et pourquoi ?', 'Parle-moi de ton meilleur voyage.']),
    T('work', 'Travail ou études', ['Que fais-tu dans la vie, et qu’est-ce qui te plaît ?', 'Qu’est-ce que tu étudies en ce moment ?']),
    T('films', 'Films et musique', ['Quel film pourrais-tu revoir encore et encore ?', 'Quel genre de musique écoutes-tu ?']),
  ],
  de: [
    T('hello', 'Begrüßen', ['Hallo! Wie läuft dein Tag bisher?', 'Schön, dich kennenzulernen. Wie lange lernst du schon Deutsch?']),
    T('hobby', 'Hobbys', ['Was machst du gern in deiner Freizeit?', 'Gibt es ein Hobby, das du gern ausprobieren würdest?']),
    T('food', 'Essen', ['Was ist dein Lieblingsgericht?', 'Was hast du heute gegessen? War es lecker?']),
    T('travel', 'Reisen', ['Welchen Ort möchtest du besuchen, und warum?', 'Erzähl mir von deiner schönsten Reise.']),
    T('work', 'Arbeit oder Studium', ['Was machst du beruflich, und was gefällt dir daran?', 'Was lernst oder studierst du gerade?']),
    T('films', 'Filme und Musik', ['Welchen Film könntest du immer wieder sehen?', 'Welche Musik hörst du gern?']),
  ],
};
/** Starters for a language; `native` is false when only the English ideas are available for it. */
export const startersFor = (lang: string): { topics: StarterTopic[]; native: boolean } => (STARTERS[lang] ? { topics: STARTERS[lang], native: true } : { topics: STARTERS.en, native: false });

/** "in about 5 hours" / "in about 3 days"; "later" when the end is not known. */
export function whenText(until: number, tl: TFn): string {
  const ms = until - Date.now();
  if (!(until > 0) || !Number.isFinite(ms) || ms <= 0) return tl('callparts.whenLater');
  const h = Math.ceil(ms / 3600000);
  if (h < 1) return tl('callparts.whenSoon');
  if (h < 48) return tl.plural('callparts.whenHours', h);
  const d = Math.round(ms / 86400000);
  return tl.plural('callparts.whenDays', d);
}

/** Shown instead of the call screens when calls are paused (SUSPENDED) or turned off for good (BANNED). No search can start from here. */
export function CallBlocked({ kind, until = 0, onOk }: { kind: 'paused' | 'banned'; until?: number; onOk: () => void }) {
  const tl = useT();
  const paused = kind === 'paused';
  const title = paused ? tl('callparts.err.suspended.title') : tl('callparts.err.banned.title');
  const body = paused
    ? tl('callparts.pausedBody', { when: whenText(until, tl) })
    : tl('callparts.err.banned.body');
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-[28px] p-6 flex flex-col items-center text-center gap-3" role="alert">
      <span className={`w-16 h-16 rounded-[22px] grid place-items-center ${paused ? 'bg-amber/15 text-amber' : 'bg-rose/10 text-rose'}`}>{paused ? <PauseCircle size={30} aria-hidden /> : <ShieldOff size={30} aria-hidden />}</span>
      <h1 className="font-display font-extrabold text-[24px] leading-tight tracking-tight">{title}</h1>
      <p className="text-[15px] text-muted leading-relaxed max-w-[320px]">{body}</p>
      {!paused && <p className="text-[13px] text-dim">{tl('callparts.mistake')}</p>}
      <a href={LEGAL.support} target="_blank" rel="noopener noreferrer" aria-label={tl('callparts.helpAria')} className="min-h-[44px] px-4 inline-flex items-center font-display font-bold text-[15px] text-cyan underline underline-offset-2">{tl('callparts.help')}</a>
      <Button onClick={onOk} aria-label={tl('callparts.okAria')}>{tl('callparts.ok')}</Button>
    </motion.div>
  );
}
