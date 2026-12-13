// The speaking and role-play block (M7-B): a short spoken conversation with the AI tutor, turn by turn (POST .../tutor/turn).
// Honest states: when the AI is down the server answers `degraded` with an authored practice prompt - we show it as a practice prompt, never as a
// tutor reply, and say that the turn was not counted. A used-up daily allowance (429 DAILY_LIMIT) and a full block (409 BLOCK_FULL) are shown kindly.
import { Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BoloReact } from '@/components/engage/BoloReact';
import { Button } from '@/components/ui';
import { dayApi, dayProblem, type BlockContentView, type PromptView, type RoleplayView } from '@/lib/learning/day';
import { newRequestId } from '@/lib/learning-api';
import { useLT } from '@/lib/learning/text';
import { speak, stopSpeaking } from '@/lib/voice';
import { Note, SpeakPad, SpeakerButton, type Heard } from './day-parts';
import { LevelLocked } from './level-parts';

interface Msg { id: number; role: 'user' | 'assistant' | 'practice'; text: string; correction?: { wrong: string; right: string; tip?: string } | null; suggestions?: string[]; notCounted?: boolean; frames?: string[] }
type Limit = '' | 'daily' | 'budget' | 'full';

export function TutorChat({ enrollmentId, seq, blockKey, content, lang, onFinish }: {
  enrollmentId: number; seq: number; blockKey: 'speaking' | 'roleplay' | 'ext'; content: BlockContentView; lang: string;
  onFinish: (r: { texts: { promptId: string; text: string }[]; turns: number; degraded: number }) => void;
}) {
  const l = useLT();
  const roleplay: RoleplayView | null = blockKey === 'roleplay' ? (content.roleplay ?? null) : null;
  const prompt: PromptView | null = blockKey !== 'roleplay' ? (content.prompts?.[0] ?? null) : null;
  const promptId = roleplay?.id ?? prompt?.id ?? '';
  const maxTurns = content.tutor?.maxTurns ?? 14;
  const slow = !!content.tutor?.slowAi || roleplay?.tier?.aiSpeed === 'slow';
  const [msgs, setMsgs] = useState<Msg[]>(() => (roleplay?.openingLine ? [{ id: 0, role: 'assistant', text: roleplay.openingLine }] : []));
  const [turns, setTurns] = useState(0);
  const [degraded, setDegraded] = useState(0);
  const [busy, setBusy] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [limit, setLimit] = useState<Limit>('');
  const [fail, setFail] = useState<'' | 'send' | 'long' | 'locked'>('');
  const [done, setDone] = useState(false);
  const [spoken, setSpoken] = useState<{ counted: number; needed: number } | null>(null);
  const texts = useRef<{ promptId: string; text: string }[]>([]);
  const pending = useRef<{ id: string; h: Heard; uid: number } | null>(null);
  const seqId = useRef(1);
  const bottom = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSpeaking(); }; }, []);
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: 'nearest' }); }, [msgs.length, thinking]);
  useEffect(() => { if (roleplay?.openingLine) void speak(roleplay.openingLine, { lang, rate: slow ? 0.8 : 1 }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const history = (list: Msg[]) => list.filter((m) => m.role !== 'practice' && !m.notCounted).slice(-8).map((m) => ({ role: m.role as 'user' | 'assistant', text: m.text }));

  const send = async (h: Heard, reuse?: string) => {
    if (busy || limit) return;
    const rid = reuse ?? newRequestId();
    const uid = reuse && pending.current ? pending.current.uid : seqId.current++;
    pending.current = { id: rid, h, uid };
    setBusy(true); setFail(''); setThinking(true);
    if (!reuse) setMsgs([...msgs, { id: uid, role: 'user', text: h.text }]);
    try {
      const body = {
        clientRequestId: rid, history: history(reuse ? msgs.filter((m) => m.id !== uid) : msgs),
        turn: { text: h.text, ms: Math.min(3600000, h.speech?.durationMs ?? 5000), ...(h.receipt ? { receipt: h.receipt } : {}), ...(h.speech ? { speech: { words: h.speech.words, speechMs: h.speech.speechMs, pauses: h.speech.pauses, durationMs: h.speech.durationMs } } : {}) },
      };
      const out = await dayApi.turn(enrollmentId, seq, blockKey, body);
      if (!alive.current) return;
      pending.current = null;
      if (out.degraded) {
        setDegraded((n) => n + 1);
        setMsgs((cur) => [...cur.map((m) => (m.id === uid ? { ...m, notCounted: true } : m)), { id: seqId.current++, role: 'practice', text: out.fallback.text, frames: out.fallback.frames ?? [] }]);
      } else {
        texts.current = [...texts.current, { promptId, text: h.text }].slice(-6);
        setTurns((n) => n + 1);
        if (out.spoken) setSpoken(out.spoken);
        setMsgs((cur) => [...cur, { id: seqId.current++, role: 'assistant', text: out.reply, correction: out.correction, suggestions: out.suggestions }]);
        void speak(out.reply, { lang, rate: slow ? 0.8 : 1 });
        if (out.blockDone || (out.maxTurns && out.turn && out.turn >= out.maxTurns)) setDone(true);
      }
    } catch (e) {
      if (!alive.current) return;
      const p = dayProblem(e);
      if (p === 'daily') setLimit('daily');
      else if (p === 'budget') setLimit('budget');
      else if (p === 'full') { setLimit('full'); setDone(true); }
      else if (p === 'toolong') setFail('long');
      else if (p === 'levellocked') setFail('locked');
      else setFail('send');
    } finally { if (alive.current) { setBusy(false); setThinking(false); } }
  };

  const finish = () => onFinish({ texts: texts.current, turns, degraded });
  const canFinish = true;
  const goal = turns >= (prompt?.expectedTurns ?? roleplay?.tier?.turns ?? 4);

  return (
    <div className="flex flex-col gap-sec" data-chat={blockKey} data-turns={turns}>
      {roleplay ? (
        <div className="glass rounded-[22px] p-card flex flex-col gap-1.5" data-testid="role-card">
          {roleplay.title && <div className="font-display font-extrabold text-[17px]">{roleplay.title}</div>}
          {roleplay.situation && <p className="text-[15px] leading-snug">{roleplay.situation}</p>}
          <p className="text-[13px] text-muted">{l('learning.dayx.role.you', { role: roleplay.learnerRole })} · {l('learning.dayx.role.ai', { role: roleplay.aiRole })}</p>
          {roleplay.tier?.twist && <p className="text-[13px] text-amber">{l('learning.dayx.role.twist', { text: roleplay.tier.twist })}</p>}
          {!!roleplay.objectives?.length && <p className="text-[13px] text-muted">{l('learning.dayx.role.goals')}: {roleplay.objectives.join(' · ')}</p>}
        </div>
      ) : prompt ? (
        <div className="glass rounded-[22px] p-card flex flex-col gap-2" data-testid="prompt-card">
          <div className="text-[13px] font-bold text-muted">{l('learning.dayx.chat.task')}</div>
          <p className="font-display font-extrabold text-[19px] leading-snug [html[lang=hi]_&]:leading-[1.5]">{prompt.text}</p>
          {!!prompt.frames.length && <div className="flex flex-wrap gap-1.5" data-testid="frames">{prompt.frames.map((f) => <span key={f} className="px-2.5 py-1 rounded-full bg-cyan/10 text-cyan text-[13px] font-bold">{f}</span>)}</div>}
          {!!prompt.targetItems.length && <div className="text-[13px] text-muted">{l('learning.dayx.chat.targets')}: {prompt.targetItems.map((t) => t.text).join(', ')}</div>}
        </div>
      ) : (
        <Note testId="no-task">{l('learning.dayx.role.none')}</Note>
      )}

      {!!content.microDrills?.length && (
        <div className="glass rounded-[22px] p-card" data-testid="micro">
          <div className="font-display font-extrabold text-[15px] mb-2">{l('learning.dayx.micro.title')}</div>
          <div className="flex flex-col gap-2">
            {content.microDrills.flatMap((d) => d.pairs).slice(0, 4).map((p) => (
              <div key={p.id} className="flex items-center gap-2"><SpeakerButton text={p.a} lang={lang} label={p.a} testId={`micro-${p.id}-a`} /><span className="font-bold">{p.a}</span><span className="text-muted">/</span><SpeakerButton text={p.b} lang={lang} label={p.b} testId={`micro-${p.id}-b`} /><span className="font-bold">{p.b}</span></div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2.5" aria-live="polite" data-testid="chat-log">
        {msgs.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'self-end max-w-[88%]' : 'self-start max-w-[92%]'} data-role={m.role}>
            {m.role === 'practice' ? (
              <div className="rounded-[18px] p-3 bg-amber/10 border border-amber/40" data-testid="degraded-prompt">
                <div className="font-display font-extrabold text-[14px] text-amber">{l('learning.dayx.chat.practicePrompt')}</div>
                <p className="text-[15px] mt-1 leading-snug">{m.text}</p>
                {!!m.frames?.length && <div className="flex flex-wrap gap-1.5 mt-2">{m.frames.map((f) => <span key={f} className="px-2.5 py-1 rounded-full bg-amber/15 text-[13px] font-bold">{f}</span>)}</div>}
              </div>
            ) : (
              <div className={`rounded-[18px] px-3.5 py-2.5 flex items-start gap-2 ${m.role === 'user' ? 'bg-cyan/15' : 'glass'}`}>
                <p className="text-[15px] leading-snug flex-1">{m.text}</p>
                {m.role === 'assistant' && <button aria-label={l('learning.dayx.chat.hearAgain')} onClick={() => void speak(m.text, { lang, rate: slow ? 0.8 : 1 })} className="w-11 h-11 -m-2 shrink-0 grid place-items-center text-cyan"><Volume2 size={18} aria-hidden /></button>}
              </div>
            )}
            {m.notCounted && <p className="text-[12.5px] text-muted mt-1 text-right">{l('learning.dayx.chat.notCounted')}</p>}
            {m.correction && (
              <div className="mt-1.5 rounded-[16px] p-3 bg-mint/10 border border-mint/40 text-[14px]" data-testid="correction">
                <div className="font-extrabold text-mint">{l('learning.dayx.chat.fix')}</div>
                <p className="mt-0.5">{l('learning.dayx.chat.wrongRight', { wrong: m.correction.wrong, right: m.correction.right })}</p>
                {m.correction.tip && <p className="text-muted mt-0.5">{m.correction.tip}</p>}
              </div>
            )}
            {!!m.suggestions?.length && m === msgs[msgs.length - 1] && <p className="text-[13px] text-muted mt-1.5">{l('learning.dayx.chat.suggest')}: {m.suggestions.join(' · ')}</p>}
          </div>
        ))}
        {thinking && (
          <div className="self-start flex items-center gap-2" data-testid="chat-thinking">
            <BoloReact mood="idle" size={36} />
            <p className="text-[14px] text-muted" role="status">{l('learning.dayx.chat.thinking')}</p>
          </div>
        )}
        <div ref={bottom} />
      </div>

      {spoken && spoken.needed > 0 && <p role="status" className="text-[13px] text-muted text-center leading-snug" data-testid="spoken-counted">{l('learning.lv.counted', { n: Math.min(spoken.counted, spoken.needed), total: spoken.needed })}</p>}
      {degraded > 0 && <Note tone="warn" title={l('learning.dayx.chat.degradedTitle')} testId="degraded-note">{l('learning.block.degraded')}</Note>}
      {limit === 'daily' && <Note tone="warn" role="alert" title={l('learning.dayx.err.dailyTitle')} testId="daily-limit">{l('learning.dayx.err.daily')}</Note>}
      {limit === 'budget' && <Note tone="warn" role="alert" testId="budget-stop">{l('learning.err.budget')}</Note>}
      {limit === 'full' && <Note tone="good" testId="block-full">{l('learning.dayx.chat.full')}</Note>}
      {done && !limit && <Note tone="good" testId="block-done-hint">{l('learning.dayx.chat.enough')}</Note>}
      {fail === 'locked' && <LevelLocked />}
      {fail === 'long' && <Note tone="warn" role="alert">{l('learning.dayx.chat.tooLong')}</Note>}
      {fail === 'send' && (
        <Note tone="warn" role="alert" testId="send-fail">
          {l('learning.dayx.chat.sendFail')}
          {pending.current && <Button variant="soft" className="mt-2" onClick={() => pending.current && void send(pending.current.h, pending.current.id)}>{l('learning.common.retry')}</Button>}
        </Note>
      )}

      {!limit && !done && fail !== 'locked' && (roleplay || prompt) && (
        <div>
          <div className="text-[13px] font-bold text-muted text-center mb-2" data-testid="turn-count">{l('learning.dayx.chat.turnOf', { n: Math.min(turns + 1, maxTurns), max: maxTurns })}</div>
          <SpeakPad lang={lang} busy={busy} onUse={(h) => void send(h)} />
        </div>
      )}

      {canFinish && (
        <Button variant={goal || done || limit ? 'primary' : 'ghost'} onClick={finish} data-testid="finish-block">{turns === 0 && !degraded ? l('learning.dayx.chat.skipBlock') : l('learning.dayx.chat.finish')}</Button>
      )}
    </div>
  );
}
