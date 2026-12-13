// /exchange/matches: the ordered list of reciprocal partners with the reasons, and the invitation. States: loading, error, profile off, empty
// (honest: the pool is small), list, invited. The server decides who is listed; blocked or hidden people never appear.
import { Loader2, RefreshCw, Send } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Pill, Segmented, Sheet } from '@/components/ui';
import { codeOf, exchangeApi, type XMatch } from '@/lib/exchange-api';
import { useXT } from '@/lib/exchange/text';
import { PeerAvatar } from '@/screens/parts/CallParts';
import { ErrorCard, ExFrame, Heading, Loading, errorLine, langName, useLoad } from './parts';

const topicText = (x: ReturnType<typeof useXT>, code: string) => x.code('xch.topic.', code, 'xch.topic.free');

function Person({ m, onInvite }: { m: XMatch; onInvite: (m: XMatch) => void }) {
  const x = useXT();
  return (
    <Card className="!p-4" data-testid="match" data-uid={m.uid}>
      <div className="flex gap-3 items-start">
        <PeerAvatar avatar={m.avatar} username={m.nickname} size={52} />
        <div className="min-w-0 flex-1">
          <div className="font-display font-extrabold text-[17px] leading-tight break-all">{m.nickname}</div>
          <p className="text-[13px] text-muted mt-0.5">{x('xch.match.speaks', { lang: langName(m.nativeLang), learns: langName(m.targetLang) })}{m.level ? ` · ${x('xch.common.level', { n: m.level })}` : ''}</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {m.onlineNow && <Pill tone="mint">{x('xch.match.online')}</Pill>}
            {m.overlap.now && <Pill tone="accent">{x('xch.match.freeNow')}</Pill>}
          </div>
        </div>
      </div>
      <ul className="mt-3 flex flex-col gap-1 text-[13px] text-ink/85 list-disc pl-5" data-testid="reasons">
        {m.reasons.map((r) => <li key={r}>{x.code('xch.reason.', r, 'xch.reason.LANG_RECIPROCAL')}</li>)}
      </ul>
      {m.topicsShared.length > 0 && <p className="text-[13px] text-muted mt-2">{x('xch.match.topics', { list: m.topicsShared.map((c) => topicText(x, c)).join(', ') })}</p>}
      <Button className="mt-3" data-testid="invite" icon={<Send size={18} aria-hidden />} onClick={() => onInvite(m)}>{x('xch.match.invite')}</Button>
    </Card>
  );
}

function InviteSheet({ m, onClose }: { m: XMatch | null; onClose: () => void }) {
  const x = useXT();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'now' | '24h'>('now');
  const [state, setState] = useState<'' | 'busy' | 'fail'>('');
  const [why, setWhy] = useState('');
  const [sent, setSent] = useState<number | null>(null);
  const send = async () => {
    if (!m || state === 'busy') return;
    setState('busy'); setWhy('');
    try { const r = await exchangeApi.invite(m.uid, mode, m.topicsShared[0]); setSent(r.invitation.id); setState(''); }
    catch (e) { setState('fail'); setWhy(codeOf(e) === 'NOT_AVAILABLE' ? x('xch.code.NOT_AVAILABLE') : errorLine(x, e)); }
  };
  const close = () => { if (state !== 'busy') { setSent(null); setState(''); setWhy(''); onClose(); } };
  return (
    <Sheet open={!!m} onClose={close} title={m ? m.nickname : ''}>
      {m && sent === null && (
        <div className="pt-1 pb-2">
          <p className="text-[14px] text-muted mb-2">{x('xch.match.when')}</p>
          <Segmented id="invmode" value={mode} onChange={setMode} options={[{ value: 'now' as const, label: x('xch.match.inviteNow') }, { value: '24h' as const, label: x('xch.match.invite24') }]} />
          {state === 'fail' && <p role="alert" data-testid="invite-error" className="text-[14px] text-rose mt-3">{why}</p>}
          <div className="flex gap-3 mt-4">
            <Button variant="ghost" disabled={state === 'busy'} onClick={close}>{x('xch.common.cancel')}</Button>
            <Button data-testid="invite-send" disabled={state === 'busy'} icon={state === 'busy' ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Send size={18} aria-hidden />} onClick={() => void send()}>{state === 'busy' ? x('xch.match.inviting') : x('xch.match.invite')}</Button>
          </div>
        </div>
      )}
      {m && sent !== null && (
        <div className="pt-1 pb-2" data-testid="invite-sent">
          <p role="status" className="text-[15px] leading-snug">{mode === 'now' ? x('xch.match.sentNow', { name: m.nickname }) : x('xch.match.sentTo', { name: m.nickname })}</p>
          <Button className="mt-4" data-testid="invite-open" onClick={() => navigate(`/exchange/invite/${sent}`)}>{x('xch.match.openIt')}</Button>
          <Button className="mt-2" variant="ghost" onClick={close}>{x('xch.common.close')}</Button>
        </div>
      )}
    </Sheet>
  );
}

function Body() {
  const x = useXT();
  const navigate = useNavigate();
  const list = useLoad(() => exchangeApi.matches(10));
  const [target, setTarget] = useState<XMatch | null>(null);
  if (list.loading && !list.data) return <Loading />;
  if (list.error === 'conflict') {                     // 409 PROFILE_OFF: the profile is switched off
    return (
      <div role="status" data-state="profile-off" className="flex flex-col items-center text-center gap-3 py-12">
        <h2 className="font-display font-extrabold text-[20px]">{x('xch.match.profileOff.title')}</h2>
        <p className="text-[15px] text-muted max-w-[300px] leading-snug">{x('xch.match.profileOff.body')}</p>
        <Button className="!w-auto" onClick={() => navigate('/exchange/profile')}>{x('xch.match.profileOff.btn')}</Button>
      </div>
    );
  }
  if (list.error || !list.data) return <ErrorCard problem={list.error ?? 'other'} onRetry={list.reload} />;
  const ms = list.data.matches;
  return (
    <div data-state={ms.length ? 'ready' : 'empty'} className="pb-6">
      <Heading title={x('xch.match.title')} sub={x('xch.match.sub')} />
      {ms.length === 0 ? (
        <div role="status" className="flex flex-col items-center text-center gap-3 py-10" data-testid="matches-empty">
          <h2 className="font-display font-extrabold text-[19px]">{x('xch.match.empty.title')}</h2>
          <p className="text-[15px] text-muted max-w-[310px] leading-snug">{x('xch.match.empty.body')}</p>
          <Button variant="soft" className="!w-auto" onClick={() => navigate('/exchange/profile')}>{x('xch.match.empty.btn')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">{ms.map((m) => <Person key={m.uid} m={m} onInvite={setTarget} />)}</div>
      )}
      <Button variant="ghost" className="mt-4" icon={<RefreshCw size={16} aria-hidden />} onClick={list.reload}>{x('xch.match.refresh')}</Button>
      <InviteSheet m={target} onClose={() => setTarget(null)} />
    </div>
  );
}

export default function Matches() {
  const x = useXT();
  return <ExFrame title={x('xch.match.title')}><Body /></ExFrame>;
}
