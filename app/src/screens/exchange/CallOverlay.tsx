// The in-call pieces of a language exchange, drawn on the exchange call screen: plan bar with the gentle countdown and the "time to switch"
// prompt, topic card, hints (private; shared only when both agree) and live captions with the consent state and the reason when they stop.
// A caption or hint problem is only ever a line of text here: it never ends the call.
import { ChevronDown, ChevronUp, Lightbulb, Loader2, Send, Captions as CaptionsIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Card, Toggle } from '@/components/ui';
import { exchangeApi, type Plan, type TopicCard as Card_ } from '@/lib/exchange-api';
import { useXCall } from '@/lib/exchange/call';
import { useXT } from '@/lib/exchange/text';
import { mmss } from '@/screens/parts/CallParts';
import { langName, useLoad } from './parts';

/** Plan bar: the four parts as a row, the part now, the time left in it, who practises which language, and the switch prompt. */
export function PlanBar({ plan, seconds, index, role, switchedAt, live }: { plan: Plan | null; seconds: number; index: number; role: 'inviter' | 'invitee'; switchedAt: number; live: boolean }) {
  const x = useXT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  if (!plan || !plan.segments.length) return null;
  const seg = plan.segments[Math.min(index, plan.segments.length - 1)];
  const left = Math.max(0, seg.startSec + seg.minutes * 60 - seconds);
  const over = live && seconds >= plan.totalSec;
  const me = role === 'inviter' ? 'a' : 'b';
  const lang = seg.speak ? langName(seg.speak) : '';
  const who = seg.practiser === null || !lang ? x('xch.call.practiseBoth') : seg.practiser === me ? x('xch.call.practiseYou', { lang }) : x('xch.call.practisePartner', { lang });
  const showSwitch = live && switchedAt > 0 && now - switchedAt < 15000 && seg.practiser !== null && !!lang;
  return (
    <Card className="!p-4" data-testid="plan" data-seg={seg.key}>
      <div className="flex gap-1" aria-hidden>
        {plan.segments.map((s, i) => <span key={s.key} className={`h-1.5 flex-1 rounded-full ${i < index ? 'bg-mint' : i === index ? 'bg-cyan' : 'bg-ink/15'}`} />)}
      </div>
      <div className="flex items-baseline justify-between gap-2 mt-2">
        <h2 className="font-display font-extrabold text-[16px]" data-testid="plan-now">{x('xch.call.planNow', { step: x(`xch.seg.${seg.key}` as 'xch.seg.warmup') })}</h2>
        <span className="text-[13px] tabular-nums text-muted" data-testid="plan-left">{over ? '' : x('xch.call.left', { time: mmss(left) })}</span>
      </div>
      <p className="text-[13px] text-muted leading-snug mt-0.5">{x(`xch.seg.${seg.key}Help` as 'xch.seg.warmupHelp')}</p>
      <p className="text-[13px] font-semibold mt-1.5" data-testid="plan-who">{who}</p>
      {showSwitch && <p role="status" data-testid="switch-prompt" className="mt-2 rounded-[14px] bg-amber/15 text-amber px-3 py-2 text-[14px] font-semibold">{seg.practiser === me ? x('xch.call.switchYou', { lang }) : x('xch.call.switchPartner', { lang })}</p>}
      {over && <p className="text-[13px] text-muted mt-2" data-testid="plan-over">{x('xch.call.over')}</p>}
      <p className="text-[12px] text-dim mt-1.5">{x('xch.call.gentle')}</p>
    </Card>
  );
}

export function TopicCardBox({ topicCode, level, minutes }: { topicCode: string | null; level: string; minutes: number }) {
  const x = useXT();
  const [open, setOpen] = useState(true);
  const card = useLoad<Card_ | null>(() => (topicCode ? exchangeApi.topicCard(topicCode, level || undefined, minutes) : Promise.resolve(null)), [topicCode, level]);
  return (
    <Card className="!p-4" data-testid="topic-card">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left">
        <span className="font-display font-extrabold text-[16px]">{x('xch.call.topic')}{topicCode ? `: ${x.code('xch.topic.', topicCode, 'xch.topic.free')}` : ''}</span>
        {open ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
      </button>
      {open && (!topicCode ? <p className="text-[14px] text-muted mt-1">{x('xch.call.topicNone')}</p>
        : card.loading && !card.data ? <p role="status" className="text-[14px] text-muted mt-1">{x('xch.call.topicLoading')}</p>
          : card.error || !card.data ? <p role="status" data-testid="topic-fail" className="text-[14px] text-muted mt-1">{x('xch.call.topicFail')}</p>
            : (
              <div className="mt-1 flex flex-col gap-3 text-[14px] leading-snug">
                <div><h3 className="eyebrow mb-1">{x('xch.call.topicOpeners')}</h3><ul className="list-disc pl-5 flex flex-col gap-1">{card.data.openers.map((o) => <li key={o}>{o}</li>)}</ul></div>
                <div><h3 className="eyebrow mb-1">{x('xch.call.topicQuestions')}</h3><ul className="list-disc pl-5 flex flex-col gap-1">{card.data.questions.map((o) => <li key={o}>{o}</li>)}</ul></div>
                <div><h3 className="eyebrow mb-1">{x('xch.call.topicVocab')}</h3><ul className="flex flex-wrap gap-1.5">{card.data.vocab.map((v) => <li key={v.text} className="rounded-full bg-ink/5 px-3 py-1 text-[13px]">{v.text}{v.meaning ? <span className="text-muted"> ({v.meaning})</span> : null}</li>)}</ul></div>
              </div>
            ))}
    </Card>
  );
}

export function HintsPanel({ live }: { live: boolean }) {
  const x = useXT();
  const hints = useXCall((s) => s.hints);
  const busy = useXCall((s) => s.hintsBusy);
  const note = useXCall((s) => s.hintsNote);
  const share = useXCall((s) => s.shareHints);
  const incoming = useXCall((s) => s.incoming);
  const pref = useXCall((s) => s.prefs.hintsPref);
  const capsActive = useXCall((s) => s.caps.active);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const noteText = pref === 'off' ? x('xch.call.hintsOff') : pref === 'end' ? x('xch.call.hintsEnd') : note === 'fail' ? x('xch.call.hintsFail') : note === 'none' ? x('xch.call.hintsEmpty') : '';
  return (
    <Card className="!p-4" data-testid="hints">
      <h2 className="flex items-center gap-2 font-display font-extrabold text-[16px]"><Lightbulb size={18} className="text-amber" aria-hidden />{x('xch.call.hints')}</h2>
      {noteText && <p role="status" data-testid="hints-note" className="text-[13px] text-muted mt-1">{noteText}</p>}
      {pref === 'private' && (
        <>
          <p className="text-[13px] text-muted mt-1">{x('xch.call.hintsPrivate')}</p>
          <div className="flex flex-wrap gap-2 mt-2">
            <Button variant="soft" className="!w-auto !min-h-[44px] !px-4 text-[14px]" data-testid="hint-ask" disabled={!live || busy} icon={busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : undefined} onClick={() => void useXCall.getState().askHints(false)}>{busy ? x('xch.call.hintsAsking') : x('xch.call.hintsAsk')}</Button>
            {capsActive && <Button variant="ghost" className="!w-auto !min-h-[44px] !px-4 text-[14px]" data-testid="hint-ai" disabled={!live || busy} onClick={() => void useXCall.getState().askHints(true)}>{x('xch.call.hintsAi')}</Button>}
          </div>
          <ul className="mt-2 flex flex-col gap-2" data-testid="hint-list">
            {hints.map((h) => (
              <li key={h.text} className="rounded-[14px] bg-ink/5 px-3 py-2 text-[14px] leading-snug flex items-start gap-2">
                <span className="flex-1">{h.text}</span>
                {share && <button aria-label={x('xch.call.hintShareOne')} title={x('xch.call.hintShareOne')} disabled={sent.has(h.text)} onClick={() => { useXCall.getState().sendHint(h.text); setSent((s) => new Set(s).add(h.text)); }} className="w-11 h-11 -my-1.5 grid place-items-center text-cyan disabled:opacity-40"><Send size={16} aria-hidden /></button>}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-[14px] font-semibold">{x('xch.call.hintsShare')}</span>
            <Toggle on={share} onChange={(v) => useXCall.getState().setShareHints(v)} label={x('xch.call.hintsShare')} />
          </div>
          {share && <p className="text-[12px] text-muted">{x('xch.call.hintsShareOn')}</p>}
        </>
      )}
      {incoming.length > 0 && (
        <ul className="mt-2 flex flex-col gap-2" data-testid="hint-incoming" aria-live="polite">
          {incoming.map((h) => <li key={`${h.at}-${h.text}`} className="rounded-[14px] bg-cyan/10 px-3 py-2 text-[14px] leading-snug"><span className="block text-[12px] text-muted">{x('xch.call.hintFromPartner')}</span>{h.text}</li>)}
        </ul>
      )}
    </Card>
  );
}

export function CaptionsPanel({ live }: { live: boolean }) {
  const x = useXT();
  const avail = useXCall((s) => s.captionsAvail);
  const caps = useXCall((s) => s.caps);
  const capWhy = useXCall((s) => s.capWhy);
  const lines = useXCall((s) => s.lines);
  const status = caps.active ? x('xch.call.cap.active')
    : capWhy === 'waiting_peer' ? x('xch.call.cap.waiting_peer')
      : capWhy === 'peer_asked' ? x('xch.call.cap.peer_asked')
        : capWhy && capWhy !== 'off' ? x.code('xch.call.cap.why.', capWhy, 'xch.call.cap.why.other')
          : x('xch.call.cap.off');
  const on = caps.you;
  return (
    <Card className="!p-4" data-testid="captions" data-active={caps.active ? '1' : '0'} data-why={capWhy}>
      <h2 className="flex items-center gap-2 font-display font-extrabold text-[16px]"><CaptionsIcon size={18} className="text-cyan" aria-hidden />{x('xch.call.cap.title')}</h2>
      {!avail ? <p role="status" data-testid="cap-unavailable" className="text-[13px] text-muted mt-1">{x('xch.call.cap.notOnServer')}</p> : (
        <>
          <p role="status" aria-live="polite" data-testid="cap-status" className="text-[13px] text-muted mt-1">{status}</p>
          <p className="text-[12px] text-dim mt-1">{x('xch.call.cap.consentBody')}</p>
          <Button variant={on ? 'ghost' : 'soft'} className="mt-2 !min-h-[44px] text-[14px]" data-testid="cap-toggle" disabled={!live} onClick={() => useXCall.getState().setCaptions(!on)}>{on ? x('xch.call.cap.turnOff') : x('xch.call.cap.turnOn')}</Button>
          <ul className="mt-2 flex flex-col gap-1.5 max-h-40 overflow-y-auto" data-testid="cap-lines" aria-live="polite">
            {lines.length === 0 ? <li className="text-[13px] text-dim">{x('xch.call.cap.empty')}</li> : lines.slice(-6).map((l) => (
              <li key={`${l.from}-${l.seq}`} className="text-[14px] leading-snug"><span className="text-[12px] font-bold text-muted">{l.from === 'you' ? x('xch.call.cap.you') : x('xch.call.cap.peer')}: </span>{l.text}{l.translated && <span className="block text-[13px] text-muted">{l.translated}</span>}</li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
