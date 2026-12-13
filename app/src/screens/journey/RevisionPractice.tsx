// /journey/revision: optional revision of the words that are due (GET revision/due, POST revision/review). Always allowed, also on a day you already
// finished. Each word: see the meaning, think of the word, show it, hear it, say how it went (forgot / hard / good / easy). The phone sends only the grade:
// the server owns the stored card and computes the next one (a card made on the phone is refused when the word was seen before: 400 BAD_CARD).
// 404 NO_ITEM (the word left the list meanwhile) just moves on. States: loading, empty, error, route not there yet, done.
import { Eye, PartyPopper } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, Button } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { learningApi, newRequestId, type RevisionItem } from '@/lib/learning-api';
import { dayProblem, isNotThere, itemName, useWhere } from '@/lib/learning/day';
import { useLT } from '@/lib/learning/text';
import type { Grade } from '@/lib/srs';
import { Note, SpeakerButton } from './day-parts';
import { ErrorCard, Frame, Loading } from './parts';

export default function RevisionPractice() {
  const l = useLT();
  const navigate = useNavigate();
  const w = useWhere();
  const id = w.where?.enrollment.id ?? 0;
  const lang = w.where?.lang ?? 'en';
  const [items, setItems] = useState<RevisionItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<ReturnType<typeof dayProblem> | 'off' | null>(null);
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFail, setSaveFail] = useState(false);
  const [done, setDone] = useState(false);
  const count = useRef(0);

  const load = useCallback(async () => {
    if (!w.where) return;
    setLoading(true); setErr(null);
    try { const r = await learningApi.revisionDue(id, 20); setItems(r.items); setI(0); setShown(false); setDone(false); count.current = 0; }
    catch (e) { setErr(isNotThere(e) ? 'off' : dayProblem(e)); }
    finally { setLoading(false); }
  }, [w.where, id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const grade = async (g: Grade) => {
    if (!items || saving) return;
    const it = items[i];
    setSaving(true); setSaveFail(false);
    try {
      try { await learningApi.review(id, { itemKey: it.itemKey, grade: g, clientRequestId: newRequestId() }); count.current++; }
      catch (e) { if (!(e instanceof ApiError && e.status === 404 && e.code === 'NO_ITEM')) throw e; }   // the word left the list: go on
      setShown(false);
      if (i + 1 >= items.length) setDone(true); else setI(i + 1);
    } catch (e) { setSaveFail(true); if (isNotThere(e)) setErr('off'); } finally { setSaving(false); }
  };

  const meaningOf = (it: RevisionItem) => it.meaning ?? '';
  let body;
  if (w.loading || (loading && !items && !err)) body = <Loading />;
  else if (w.error) body = <ErrorCard problem={w.error} onRetry={w.reload} />;
  else if (w.none) body = <Note testId="no-path">{l('learning.dayx.noPath')}</Note>;
  else if (err === 'off') body = <div data-state="off-route"><Note tone="info" testId="rev-off" title={l('learning.stub.title')}>{l('learning.dayx.rev.notAvailable')}</Note></div>;
  else if (err) body = <ErrorCard problem={err === 'daily' ? 'rate' : (err as 'other')} onRetry={() => void load()} />;
  else if (items && !items.length) {
    body = <div data-state="empty" className="flex flex-col gap-sec"><Note tone="good" testId="rev-empty">{l('learning.revision.empty')}</Note><Button onClick={() => navigate('/journey', { replace: true })}>{l('learning.dayx.sum.home')}</Button></div>;
  } else if (done) {
    body = (
      <div data-state="done" className="flex flex-col gap-sec items-center text-center py-4">
        <PartyPopper size={40} className="text-mint" aria-hidden />
        <h1 className="font-display font-extrabold text-[22px]">{l('learning.dayx.rev.doneTitle')}</h1>
        <p className="text-[15px] text-muted">{l('learning.dayx.rev.doneBody', { n: count.current })}</p>
        <Button onClick={() => navigate('/journey', { replace: true })} data-testid="rev-home">{l('learning.dayx.sum.home')}</Button>
        <Button variant="ghost" onClick={() => void load()}>{l('learning.dayx.rev.again')}</Button>
      </div>
    );
  } else if (items) {
    const it = items[i];
    body = (
      <div className="flex flex-col gap-sec pb-4" data-state="ready" data-item={it.itemKey}>
        <p className="text-[14px] text-muted" data-testid="rev-count">{l('learning.revision.count', { n: items.length })}</p>
        <div>
          <div className="text-[13px] font-bold text-muted mb-1.5">{l('learning.dayx.card.count', { n: i + 1, total: items.length })}</div>
          <Bar value={(i / items.length) * 100} color="rgb(var(--amber))" />
        </div>
        <div className="glass rounded-[24px] p-card flex flex-col gap-3 min-h-[140px]" data-testid="rev-card">
          <div className="text-[13px] font-bold text-muted">{l('learning.dayx.warm.askMeaning')}</div>
          <p className="font-display font-extrabold text-[26px] leading-snug [html[lang=hi]_&]:leading-[1.5]">{meaningOf(it) || itemName(it.itemKey)}</p>
          {shown && (
            <div className="flex items-center gap-3 border-t border-ink/10 pt-3">
              <p className="flex-1 font-display font-extrabold text-[24px]" data-testid="rev-word">{it.text || itemName(it.itemKey)}</p>
              <SpeakerButton text={it.text || itemName(it.itemKey)} lang={lang} />
            </div>
          )}
        </div>
        {!shown ? <Button icon={<Eye size={18} />} onClick={() => setShown(true)} data-testid="rev-show">{l('learning.dayx.warm.show')}</Button> : (
          <div>
            <p className="text-[14px] text-muted mb-2">{l('learning.dayx.grade.ask')}</p>
            <div className="grid grid-cols-2 gap-2.5">
              {([1, 2, 3, 4] as Grade[]).map((g) => <Button key={g} variant={g === 3 ? 'primary' : 'soft'} disabled={saving} onClick={() => void grade(g)} data-testid={`grade-${g}`}>{l(`learning.dayx.grade.${g}` as 'learning.dayx.grade.1')}</Button>)}
            </div>
          </div>
        )}
        {saveFail && <Note tone="warn" role="alert" testId="rev-save-fail">{l('learning.assess.sendFail')}</Note>}
      </div>
    );
  } else body = <Loading />;
  return <Frame title={l('learning.revision.title')} back={() => navigate('/journey', { replace: true })}>{body}</Frame>;
}
