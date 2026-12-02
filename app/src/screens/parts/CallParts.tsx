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

export const mmss = (s: number) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** Initial on the avatar's own gradient (the two colours come from AVATARS in data.ts). Never a photo. */
export function PeerAvatar({ avatar, username, size = 72 }: { avatar: string; username: string; size?: number }) {
  const a = avatarById(avatar);
  return (
    <div aria-hidden className="rounded-full grid place-items-center shrink-0 font-display font-extrabold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: `linear-gradient(145deg, ${a.from}, ${a.to})` }}>
      {(username[0] || '?').toUpperCase()}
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
  const stroke = 6; const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  const part = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} role="timer" aria-label={`${left} seconds left to answer`}>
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
  const options: { value: MatchPref; label: string }[] = [{ value: 'any', label: 'Anyone' }, { value: 'opposite', label: 'Opposite gender' }, { value: 'same', label: 'Same gender' }];
  return (
    <div className="bg-ink/5 hairline rounded-[20px] p-1 flex gap-1" role="radiogroup" aria-label="Who to match with">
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

const RULES = [
  'No harassment, insults or sexual talk.',
  'Do not ask for or share personal details: real name, phone, address, social accounts, money.',
  'Report and Block are one tap, during the call and right after it.',
  'Repeated reports pause calling on an account.',
];
export function RulesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Community rules">
      <ul className="space-y-3 mb-5">
        {RULES.map((r) => (
          <li key={r} className="flex gap-3 text-[14px] text-ink/90"><Check size={18} className="text-mint shrink-0 mt-0.5" aria-hidden /><span>{r}</span></li>
        ))}
      </ul>
      <Button variant="ghost" onClick={onClose}>Got it</Button>
    </Sheet>
  );
}

/** Why a report or a block did not go through, without blaming the phone's connection when the server is the cause. */
const notSent = (e: unknown, what: string, again: string) => {
  const k = whyFailed(e);
  return k === 'offline' ? `${what}: your phone is offline. Connect, then ${again}.`
    : k === 'unreachable' ? `${what}: no answer from Bolo. Check your internet; if it works, ${again} in a moment.`
      : `${what}: our server could not take it right now. Your internet is fine. Please ${again} in a moment.`;
};

function Failure({ children }: { children: ReactNode }) {
  return <p role="alert" className="flex gap-2 text-[13px] text-rose mb-3"><TriangleAlert size={16} className="shrink-0 mt-0.5" aria-hidden /><span>{children}</span></p>;
}

/** Pick a reason, send the report (the server also blocks the person), then `onDone`. */
export function ReportSheet({ open, onClose, uid, username, callId, onDone }: { open: boolean; onClose: () => void; uid: string; username: string; callId: string; onDone: () => void }) {
  const [busy, setBusy] = useState<ReportReason | ''>('');
  const [fail, setFail] = useState('');
  useEffect(() => { if (open) { setFail(''); setBusy(''); } }, [open]);
  const submit = async (reason: ReportReason) => {
    if (busy) return;
    setBusy(reason); setFail('');
    try { await api.report(uid, callId, reason); setBusy(''); onDone(); }
    catch (e) {
      setBusy('');
      setFail(e instanceof ApiError && e.code === 'NO_CALL' ? 'We could not link this report to your call. You can still block this person.' : notSent(e, 'The report was not sent', 'tap a reason again'));
    }
  };
  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title={`Report ${username}`}>
      <p className="text-[14px] text-muted mb-3">What went wrong? This ends the call and blocks them for you.</p>
      {fail && <Failure>{fail}</Failure>}
      <div className="space-y-2 mb-4">
        {REPORT_REASONS.map((r) => (
          <button key={r.id} disabled={!!busy} onClick={() => { haptic(); void submit(r.id); }} className={`w-full min-h-[54px] rounded-2xl border-2 px-4 flex items-center justify-between gap-3 text-left text-[15px] font-semibold text-ink ${busy === r.id ? 'border-rose bg-rose/10' : 'border-ink/10 bg-surface'} ${busy && busy !== r.id ? 'opacity-40' : ''}`}>
            <span>{r.label}</span>
            {busy === r.id ? <Loader2 size={18} className="animate-spin text-cyan shrink-0" aria-label="Sending" /> : <Flag size={16} className="text-rose/70 shrink-0" aria-hidden />}
          </button>
        ))}
      </div>
      <Button variant="ghost" disabled={!!busy} onClick={onClose}>Cancel</Button>
    </Sheet>
  );
}

/** Confirm, block, then `onDone`. */
export function BlockSheet({ open, onClose, uid, username, onDone }: { open: boolean; onClose: () => void; uid: string; username: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<'' | 'full' | 'net'>('');
  const [why, setWhy] = useState('');
  useEffect(() => { if (open) { setFail(''); setBusy(false); } }, [open]);
  const go = async () => {
    if (busy) return;
    setBusy(true); setFail('');
    // BLOCK_LIST_FULL: the server keeps at most 500 blocked people and did NOT block this one, so it must not look blocked
    try { await api.block(uid); setBusy(false); onDone(); } catch (e) { setBusy(false); setWhy(notSent(e, `${username} was not blocked`, 'try again')); setFail(e instanceof ApiError && e.code === 'BLOCK_LIST_FULL' ? 'full' : 'net'); }
  };
  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title={`Block ${username}?`}>
      <p className="text-[14px] text-muted mb-4">You will not be matched with {username} again. This ends the call. You can unblock people in Privacy.</p>
      {fail === 'net' && <Failure>{why}</Failure>}
      {fail === 'full' && <Failure>{username} was not blocked: your block list is full (500 people). Unblock someone in Privacy, then block again. You can still report this person.</Failure>}
      <div className="flex gap-3">
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={busy} icon={busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Ban size={18} aria-hidden />} onClick={() => void go()}>{busy ? 'Blocking' : 'Block'}</Button>
      </div>
    </Sheet>
  );
}

/** Plain-words copy for every way a search or call can fail. */
export const ERROR_COPY: Record<Exclude<CallError, ''>, { title: string; body: string }> = {
  MIC: { title: 'Microphone is blocked', body: 'Calls need your microphone. On the phone: Settings, Apps, Bolo, Permissions, then allow Microphone. In a browser: tap the lock icon next to the address and allow Microphone. Then try again.' },
  NO_MIC: { title: 'Microphone not found', body: 'Calls need a microphone, and this device does not have one we can use. Connect a headset or a microphone, then try again.' },
  MIC_BUSY: { title: 'Microphone is busy', body: 'The microphone could not be opened. Another app or call may be using it. Close that app, then try again.' },
  OFFLINE: { title: 'Your phone is offline', body: 'Calls need the internet. Connect, then try again.' },
  UNREACHABLE: { title: 'Cannot reach Bolo', body: 'No answer from our server. Check your internet; if it works, try again in a little while.' },
  UNAVAILABLE: { title: 'Calls are not available right now', body: 'Our server cannot set up calls at the moment. Your internet is fine, and your tutor still works. Try again in a little while.' },
  PROFILE_INCOMPLETE: { title: 'Finish your call profile', body: 'Calls need a username, your gender and an 18+ confirmation.' },
  SUSPENDED: { title: 'Calls are paused for now', body: 'Your calls are paused because other learners reported a problem. You can use everything else in Bolo. Calls will be available again later.' },
  BANNED: { title: 'Calls are turned off for this account', body: 'This account can no longer use calls because it broke the community rules. Learning with your tutor still works.' },
  RATE_LIMIT: { title: 'Too many searches', body: 'You have searched many times in a few minutes. Take a short break and try again.' },
  BUSY: { title: 'Already in a call', body: 'This account is already searching or in a call on another device. End it there, then try again.' },
  PREF_NEEDS_GENDER: { title: 'Opposite gender is not available', body: 'That preference needs Man or Woman set in your profile. You can search with Anyone instead.' },
  CALLS_OFF: { title: 'Calls are switched off', body: 'You turned community calls off in Privacy. Switch them on to find a partner.' },
  CONNECT_FAILED: { title: 'Could not connect audio', body: 'A partner was found, but the voice connection could not be set up on this network. Nothing was counted. Switch between Wi-Fi and mobile data and try again.' },
  NO_START: { title: 'The call did not start', body: 'Your partner left before the voice connection was ready. Nothing was counted. Try again to find someone else.' },
  AUTH: { title: 'Please sign in again', body: 'Your session could not be confirmed. Try again, or sign out and back in from Profile.' },
  BAD_STATE: { title: 'Something went wrong', body: 'The call service did not accept that step. Please try again.' },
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
export function whenText(until: number): string {
  const ms = until - Date.now();
  if (!(until > 0) || !Number.isFinite(ms) || ms <= 0) return 'later';
  const h = Math.ceil(ms / 3600000);
  if (h < 1) return 'in less than an hour';
  if (h < 48) return `in about ${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.round(ms / 86400000);
  return `in about ${d} ${d === 1 ? 'day' : 'days'}`;
}

/** Shown instead of the call screens when calls are paused (SUSPENDED) or turned off for good (BANNED). No search can start from here. */
export function CallBlocked({ kind, until = 0, onOk }: { kind: 'paused' | 'banned'; until?: number; onOk: () => void }) {
  const paused = kind === 'paused';
  const title = paused ? 'Calls are paused for now' : 'Calls are turned off for this account';
  const body = paused
    ? `Your calls are paused because other learners reported a problem. You can use everything else in Bolo. Calls will be available again ${whenText(until)}.`
    : 'This account can no longer use calls because it broke the community rules. Learning with your tutor still works.';
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-[28px] p-6 flex flex-col items-center text-center gap-3" role="alert">
      <span className={`w-16 h-16 rounded-[22px] grid place-items-center ${paused ? 'bg-amber/15 text-amber' : 'bg-rose/10 text-rose'}`}>{paused ? <PauseCircle size={30} aria-hidden /> : <ShieldOff size={30} aria-hidden />}</span>
      <h1 className="font-display font-extrabold text-[24px] leading-tight tracking-tight">{title}</h1>
      <p className="text-[15px] text-muted leading-relaxed max-w-[320px]">{body}</p>
      {!paused && <p className="text-[13px] text-dim">If you think this is a mistake, tell us.</p>}
      <a href={LEGAL.support} target="_blank" rel="noopener noreferrer" aria-label="Need help? Opens the support page in a new tab" className="min-h-[44px] px-4 inline-flex items-center font-display font-bold text-[15px] text-cyan underline underline-offset-2">Need help?</a>
      <Button onClick={onOk} aria-label="OK, go back">OK</Button>
    </motion.div>
  );
}
