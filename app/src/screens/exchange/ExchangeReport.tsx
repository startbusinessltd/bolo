// /exchange/report/:callId: what the talk was, in numbers (length, talking share, turns, words saved), the person's OWN corrections, a private
// rating, what to do next, and report / block. Nothing was recorded; the numbers were measured on each phone. No score, no level claim.
import { Ban, Check, Flag, Loader2, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Chip } from '@/components/ui';
import { exchangeApi } from '@/lib/exchange-api';
import { readLastCall } from '@/lib/exchange/call';
import { useXT } from '@/lib/exchange/text';
import { haptic } from '@/lib/store';
import { BlockSheet, ReportSheet, mmss } from '@/screens/parts/CallParts';
import { ErrorCard, ExFrame, Heading, Loading, Section, errorLine, useLoad } from './parts';

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return <div className="glass rounded-[18px] px-3 py-3 flex-1 min-w-[96px]"><div className="text-[12px] font-semibold text-muted">{label}</div><div className="font-display font-extrabold text-[20px] tabular-nums mt-0.5" data-testid={testId}>{value}</div></div>;
}

function Body() {
  const x = useXT();
  const navigate = useNavigate();
  const callId = decodeURIComponent(useParams().callId || '');
  const last = readLastCall(callId);
  // the private report of the person's own lines is built on the first ask; if captions never ran it simply is not there
  const rep = useLoad(async () => { await exchangeApi.callReport(callId, x.lang).catch(() => null); return exchangeApi.report(callId); }, [callId]);
  const [rating, setRating] = useState(0);
  const [again, setAgain] = useState<boolean | null>(null);
  const [rated, setRated] = useState<'' | 'saving' | 'saved' | 'fail'>('');
  const [sheet, setSheet] = useState<'' | 'report' | 'block'>('');
  const [safety, setSafety] = useState<'' | 'reported' | 'blocked'>('');
  useEffect(() => { if (rep.data?.rating) { setRating(rep.data.rating); setRated('saved'); } }, [rep.data?.rating]);

  if (rep.loading && !rep.data && !rep.error) return <Loading label={x('xch.report.pending')} />;
  if (rep.error === 'notfound') {
    return (
      <div role="status" data-state="not-found" className="flex flex-col items-center text-center gap-3 py-12">
        <p className="text-[15px] text-muted max-w-[310px] leading-snug">{x('xch.report.notFound')}</p>
        <Button variant="soft" className="!w-auto" onClick={() => navigate('/exchange', { replace: true })}>{x('xch.title')}</Button>
      </div>
    );
  }
  if (rep.error || !rep.data) return <ErrorCard problem={rep.error ?? 'other'} onRetry={rep.reload} />;
  const r = rep.data;
  const send = async () => {
    if (!rating || rated === 'saving') return;
    setRated('saving');
    try { await exchangeApi.rate(callId, rating, again === true); setRated('saved'); } catch (e) { setRated('fail'); void errorLine(x, e); }
  };
  return (
    <div data-state="ready" className="pb-8">
      <Heading title={x('xch.report.title')} sub={last?.name ? x('xch.report.with', { name: last.name }) : undefined} />
      <div className="flex flex-wrap gap-2" data-testid="stats">
        <Stat label={x('xch.report.length')} value={mmss(r.seconds)} testId="stat-length" />
        <Stat label={x('xch.report.turns')} value={String(r.turns)} testId="stat-turns" />
        <Stat label={x('xch.report.words')} value={String(r.wordsSaved)} testId="stat-words" />
      </div>
      <Section title={x('xch.report.talk')} id="r-talk">
        {r.talkShare ? (
          <div data-testid="talk-share">
            <div className="flex h-3 rounded-full overflow-hidden bg-ink/10" aria-hidden><span className="bg-cyan" style={{ width: `${r.talkShare.you}%` }} /><span className="bg-mint" style={{ width: `${r.talkShare.partner}%` }} /></div>
            <div className="flex justify-between text-[13px] mt-1.5"><span>{x('xch.report.talkYou', { n: r.talkShare.you })}</span><span>{x('xch.report.talkPartner', { n: r.talkShare.partner })}</span></div>
          </div>
        ) : <p className="text-[13px] text-muted" data-testid="talk-none">{x('xch.report.talkNone')}</p>}
      </Section>
      {r.topic && <p className="text-[13px] text-muted mt-3">{x('xch.report.topic')}: {x.code('xch.topic.', r.topic, 'xch.topic.free')}</p>}
      {r.captionsOn && <p className="text-[13px] text-muted mt-1">{x('xch.report.captions')}</p>}

      <Section title={x('xch.report.corr')} id="r-corr">
        {r.corrections.length === 0 ? <p className="text-[14px] text-muted" data-testid="corr-none">{x('xch.report.corrNone')}</p> : (
          <>
            <ul className="flex flex-col gap-2" data-testid="corrections">{r.corrections.map((c, i) => <li key={i} className="glass rounded-[16px] px-3 py-2 text-[14px]"><span className="line-through text-muted">{c.wrong}</span><br /><span className="font-semibold">{c.right}</span></li>)}</ul>
            <p className="text-[12px] text-dim mt-1.5">{x('xch.report.corrNote')}</p>
          </>
        )}
      </Section>

      <Section title={x('xch.report.rate')} sub={x('xch.report.rateSub')} id="r-rate">
        <div className="flex justify-center gap-1" role="radiogroup" aria-label={x('xch.report.rate')} data-testid="stars">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} role="radio" aria-checked={rating === n} aria-label={x('xch.report.stars', { n })} disabled={rated === 'saving' || rated === 'saved'} onClick={() => { haptic(); setRating(n); }} className={`w-12 h-12 grid place-items-center rounded-full ${n <= rating ? 'text-amber' : 'text-ink/20'}`}>
              <Star size={30} fill={n <= rating ? 'currentColor' : 'none'} strokeWidth={2.2} aria-hidden />
            </button>
          ))}
        </div>
        <p className="text-[14px] font-semibold mt-2">{x('xch.report.again')}</p>
        <div className="flex gap-2 mt-1.5">
          <Chip active={again === true} onClick={() => setAgain(true)}>{x('xch.common.yes')}</Chip>
          <Chip active={again === false} onClick={() => setAgain(false)}>{x('xch.common.no')}</Chip>
        </div>
        <Button className="mt-3" data-testid="rate-send" disabled={!rating || again === null || rated === 'saving' || rated === 'saved'} icon={rated === 'saving' ? <Loader2 size={18} className="animate-spin" aria-hidden /> : undefined} onClick={() => void send()}>{rated === 'saving' ? x('xch.common.sending') : x('xch.report.send')}</Button>
        <p className="text-[13px] min-h-[20px] mt-1" aria-live="polite">
          {rated === 'saved' && <span className="text-mint" data-testid="rated">{x('xch.report.rated')}</span>}
          {rated === 'fail' && <span className="text-rose" data-testid="rate-fail">{x('xch.report.rateFail')}</span>}
        </p>
      </Section>

      <Section title={x('xch.report.next')} id="r-next">
        <Card className="!p-4"><p className="text-[14px] leading-snug">{x('xch.report.nextBody')}</p>
          <Button variant="soft" className="mt-3" onClick={() => navigate(r.nextLesson?.route || '/journey')}>{x('xch.report.nextBtn')}</Button></Card>
        <Button variant="ghost" className="mt-2" onClick={() => navigate('/exchange/matches')}>{x('xch.report.another')}</Button>
      </Section>

      <Section title={x('xch.report.problem')} id="r-problem">
        {safety ? <p role="status" className="flex items-start gap-2 text-[14px] text-mint"><Check size={18} className="shrink-0 mt-0.5" aria-hidden />{safety === 'reported' ? x('xch.report.reported') : x('xch.report.blocked')}</p>
          : last?.uid ? (
            <div className="flex flex-col gap-2">
              <Button variant="ghost" data-testid="report-btn" icon={<Flag size={16} aria-hidden />} onClick={() => setSheet('report')}>{x('xch.report.reportBtn')}</Button>
              <Button variant="ghost" data-testid="block-btn" icon={<Ban size={16} aria-hidden />} onClick={() => setSheet('block')}>{x('xch.report.blockBtn')}</Button>
            </div>
          ) : <p className="text-[13px] text-muted">{x('xch.report.noPartner')}</p>}
        <Button variant="ghost" className="mt-2" onClick={() => navigate('/exchange/safety')}>{x('xch.home.safety')}</Button>
      </Section>
      {last?.uid && <ReportSheet open={sheet === 'report'} onClose={() => setSheet('')} uid={last.uid} username={last.name} callId={callId} onDone={() => { setSafety('reported'); setSheet(''); }} />}
      {last?.uid && <BlockSheet open={sheet === 'block'} onClose={() => setSheet('')} uid={last.uid} username={last.name} onDone={() => { setSafety('blocked'); setSheet(''); }} />}
    </div>
  );
}

export default function ExchangeReport() {
  const x = useXT();
  return <ExFrame title={x('xch.report.title')}><Body /></ExFrame>;
}
