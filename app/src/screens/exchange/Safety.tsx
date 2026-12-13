// /exchange/safety: the rules, what is and is not kept, the people the person blocked (with unblock), and the appeal form for a person who was
// paused after a report. States: loading and error for the block list, empty list, list, appeal sent / refused.
import { Loader2, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui';
import { exchangeApi, type BlockedPerson } from '@/lib/exchange-api';
import { useXT } from '@/lib/exchange/text';
import { PeerAvatar } from '@/screens/parts/CallParts';
import { ExFrame, Heading, Loading, Section, errorLine, useLoad } from './parts';

function BlockList() {
  const x = useXT();
  const list = useLoad(() => exchangeApi.blocked());
  const [busy, setBusy] = useState('');
  const [why, setWhy] = useState('');
  const unblock = async (p: BlockedPerson) => {
    if (busy) return;
    setBusy(p.uid); setWhy('');
    try { await exchangeApi.unblock(p.uid); setBusy(''); list.reload(); } catch (e) { setBusy(''); setWhy(errorLine(x, e)); }
  };
  if (list.loading && !list.data) return <Loading />;
  if (list.error || !list.data) return <div role="alert" data-testid="block-error" className="flex flex-col gap-2"><p className="text-[14px] text-rose">{x('xch.safety.blockFail')}</p><Button variant="soft" className="!w-auto" onClick={list.reload}>{x('xch.common.retry')}</Button></div>;
  const rows = list.data.blocked;
  if (!rows.length) return <p className="text-[14px] text-muted" data-testid="block-empty">{x('xch.safety.blockEmpty')}</p>;
  return (
    <div>
      {why && <p role="alert" className="text-[13px] text-rose mb-2">{why}</p>}
      <ul className="flex flex-col gap-2" data-testid="block-list">
        {rows.map((p) => (
          <li key={p.uid} className="glass rounded-[18px] px-3 py-2 flex items-center gap-3">
            <PeerAvatar avatar={p.avatar} username={p.username} size={40} />
            <span className="flex-1 min-w-0 font-semibold break-all">{p.username}</span>
            <Button variant="ghost" className="!w-auto !min-h-[44px] !px-4 text-[14px]" disabled={!!busy} icon={busy === p.uid ? <Loader2 size={14} className="animate-spin" aria-hidden /> : undefined} onClick={() => void unblock(p)}>{busy === p.uid ? x('xch.safety.unblocking') : x('xch.safety.unblock')}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Appeal() {
  const x = useXT();
  const prof = useLoad(() => exchangeApi.profile().catch(() => null));
  const [text, setText] = useState('');
  const [state, setState] = useState<'' | 'busy' | 'sent' | 'fail'>('');
  const [why, setWhy] = useState('');
  const paused = prof.data?.eligible.why === 'SUSPENDED';
  const send = async () => {
    const t = text.trim();
    if (!t || state === 'busy') return;
    setState('busy'); setWhy('');
    try { await exchangeApi.appeal(t); setState('sent'); } catch (e) { setState('fail'); setWhy(errorLine(x, e)); }
  };
  return (
    <div>
      <p className="text-[14px] text-muted leading-snug">{x('xch.safety.appealBody')}</p>
      <p className="text-[13px] mt-1 font-semibold">{paused ? x('xch.safety.appealPaused') : x('xch.safety.appealHelp')}</p>
      {state === 'sent' ? <p role="status" data-testid="appeal-sent" className="text-[14px] text-mint mt-2">{x('xch.safety.appealSent')}</p> : (
        <>
          <textarea value={text} maxLength={300} rows={4} onChange={(e) => setText(e.target.value)} aria-label={x('xch.safety.appealTitle')} placeholder={x('xch.safety.appealPlaceholder')} data-testid="appeal-text"
            className="mt-2 w-full rounded-[18px] glass p-3 text-[15px] leading-snug bg-transparent outline-none focus:ring-2 focus:ring-cyan/50 resize-none" />
          <p className="text-[12px] text-muted text-right">{x('xch.safety.appealLeft', { n: 300 - text.length })}</p>
          {state === 'fail' && <p role="alert" data-testid="appeal-error" className="text-[14px] text-rose">{why}</p>}
          <Button className="mt-1" data-testid="appeal-send" disabled={!text.trim() || state === 'busy'} icon={state === 'busy' ? <Loader2 size={18} className="animate-spin" aria-hidden /> : undefined} onClick={() => void send()}>{state === 'busy' ? x('xch.common.sending') : x('xch.safety.appealSend')}</Button>
        </>
      )}
    </div>
  );
}

function Body() {
  const x = useXT();
  return (
    <div className="pb-8" data-state="ready">
      <Heading title={x('xch.safety.title')} />
      <Section title={x('xch.safety.rulesTitle')} id="s-rules">
        <ul className="flex flex-col gap-2 text-[14px] leading-snug list-disc pl-5" data-testid="rules">
          {(['1', '2', '3', '4', '5'] as const).map((n) => <li key={n}>{x(`xch.safety.rule${n}` as 'xch.safety.rule1')}</li>)}
        </ul>
        <p className="mt-3 flex items-start gap-2 text-[13px] text-muted leading-snug"><ShieldCheck size={16} className="text-mint shrink-0 mt-0.5" aria-hidden />{x('xch.safety.privacy')}</p>
      </Section>
      <Section title={x('xch.safety.blockTitle')} id="s-block"><BlockList /></Section>
      <Section title={x('xch.safety.appealTitle')} id="s-appeal"><Appeal /></Section>
    </div>
  );
}

export default function Safety() {
  const x = useXT();
  return <ExFrame title={x('xch.safety.title')}><Body /></ExFrame>;
}
