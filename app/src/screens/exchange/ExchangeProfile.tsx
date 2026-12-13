// /exchange/profile: languages, level, goal, call type, session length, topics, availability, hints preference, on/off and a 7 day break.
import { Check, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Chip, Segmented, Toggle } from '@/components/ui';
import {
  CALL_PREFS, EX_LANGS, GOALS, HINTS_PREFS, LEVELS, SESSION_MINUTES, TOPIC_CODES, exchangeApi,
  type Level, type ProfileChange, type Slot, type XProfileAnswer,
} from '@/lib/exchange-api';
import { useXT } from '@/lib/exchange/text';
import { ErrorCard, ExFrame, Heading, Loading, NotEligible, Section, errorLine, langName, useLoad, whenLabel } from './parts';

/** Free times are chosen in three blocks a day (India time). 7 days x 3 blocks = 21 slots, the most the server accepts. */
const BLOCKS = [{ key: 'morning', startMin: 360, endMin: 720 }, { key: 'afternoon', startMin: 720, endMin: 1020 }, { key: 'evening', startMin: 1020, endMin: 1380 }] as const;
const slotKey = (s: Slot) => `${s.dow}:${s.startMin}:${s.endMin}`;
const blockKeys = new Set(BLOCKS.flatMap((b) => [0, 1, 2, 3, 4, 5, 6].map((d) => `${d}:${b.startMin}:${b.endMin}`)));

function Form({ data, reload }: { data: XProfileAnswer; reload: () => void }) {
  const x = useXT();
  const navigate = useNavigate();
  const p0 = data.profile;
  const [enabled, setEnabled] = useState(p0.enabled);
  const [native, setNative] = useState(p0.nativeLang);
  const [target, setTarget] = useState(p0.targetLang);
  const [level, setLevel] = useState<Level | null>(p0.selfLevel);
  const [goal, setGoal] = useState(p0.goal);
  const [callPref, setCallPref] = useState(p0.callPref);
  const [sessionMin, setSessionMin] = useState<15 | 25>(p0.sessionMin);
  const [topics, setTopics] = useState<string[]>(p0.topics);
  const [hints, setHints] = useState(p0.hintsPref);
  const [pausedUntil, setPausedUntil] = useState<string | null>(p0.pausedUntil && Date.parse(p0.pausedUntil) > Date.now() ? p0.pausedUntil : null);
  const [slots, setSlots] = useState<Set<string>>(() => new Set(data.availability.map(slotKey).filter((k) => blockKeys.has(k))));
  const extra = useMemo(() => data.availability.filter((s) => !blockKeys.has(slotKey(s))), [data.availability]);   // slots made elsewhere stay as they are
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'fail'>('');
  const [why, setWhy] = useState('');
  useEffect(() => { if (state === 'saved') { const t = window.setTimeout(() => setState(''), 2500); return () => window.clearTimeout(t); } return undefined; }, [state]);

  const same = !!native && native === target;
  const langsOk = !!native && !!target && !same;
  const toggleTopic = (c: string) => setTopics((t) => (t.includes(c) ? t.filter((v) => v !== c) : t.length >= 5 ? t : [...t, c]));
  const toggleSlot = (k: string) => setSlots((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const save = async () => {
    setState('saving'); setWhy('');
    const availability: Slot[] = [...[...slots].map((k) => { const [dow, startMin, endMin] = k.split(':').map(Number); return { dow, startMin, endMin }; }), ...extra].slice(0, 21);
    const body: ProfileChange = { enabled: enabled && langsOk, nativeLang: native, targetLang: target, selfLevel: level, goal, callPref, sessionMin, topics, hintsPref: hints, pausedUntil, availability };
    if (!native) delete body.nativeLang;
    if (!target) delete body.targetLang;
    try { await exchangeApi.saveProfile(body); setState('saved'); reload(); }
    catch (e) { setState('fail'); setWhy(errorLine(x, e)); }
  };

  const langRow = (value: string, set: (v: string) => void, label: string) => (
    <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar" role="group" aria-label={label}>
      {EX_LANGS.map((c) => <Chip key={c} active={value === c} className="shrink-0" onClick={() => set(c)}>{langName(c)}</Chip>)}
    </div>
  );
  const pauseDays = () => setPausedUntil(pausedUntil ? null : new Date(Date.now() + 7 * 86400000).toISOString());

  return (
    <div data-state="ready" className="pb-6">
      <Heading title={x('xch.profile.title')} sub={x('xch.profile.sub')} />
      <Section title={x('xch.profile.native')} id="p-native">{langRow(native, setNative, x('xch.profile.native'))}</Section>
      <Section title={x('xch.profile.target')} id="p-target">{langRow(target, setTarget, x('xch.profile.target'))}</Section>
      {same && <p role="alert" data-testid="lang-same" className="text-[13px] text-rose mt-2">{x('xch.profile.langSame')}</p>}

      <Section title={x('xch.profile.level')} sub={x('xch.profile.levelNote')} id="p-level">
        <div className="flex flex-wrap gap-2">
          <Chip active={level === null} onClick={() => setLevel(null)}>{x('xch.profile.levelNone')}</Chip>
          {LEVELS.map((l) => <Chip key={l} active={level === l} onClick={() => setLevel(l)}>{l}</Chip>)}
        </div>
      </Section>

      <Section title={x('xch.profile.goal')} id="p-goal">
        <div className="flex flex-wrap gap-2">{GOALS.map((g) => <Chip key={g} active={goal === g} onClick={() => setGoal(g)}>{x(`xch.profile.goal.${g}` as 'xch.profile.goal.daily')}</Chip>)}</div>
      </Section>

      <Section title={x('xch.profile.callPref')} sub={x('xch.profile.videoNote')} id="p-call">
        <Segmented id="callpref" value={callPref} onChange={setCallPref} options={CALL_PREFS.map((c) => ({ value: c, label: x(`xch.profile.callPref.${c}` as 'xch.profile.callPref.voice') }))} />
      </Section>

      <Section title={x('xch.profile.length')} id="p-len">
        <Segmented<number> id="sessionmin" value={sessionMin} onChange={(v) => setSessionMin(v === 15 ? 15 : 25)} options={SESSION_MINUTES.map((m) => ({ value: m, label: x(`xch.profile.length${m}` as 'xch.profile.length15') }))} />
      </Section>

      <Section title={x('xch.profile.topics', { n: 5 })} sub={topics.length >= 5 ? x('xch.profile.topicsMax', { n: 5 }) : undefined} id="p-topics">
        <div className="flex flex-wrap gap-2">{TOPIC_CODES.map((c) => <Chip key={c} active={topics.includes(c)} onClick={() => toggleTopic(c)}>{x(`xch.topic.${c}` as 'xch.topic.intro')}</Chip>)}</div>
      </Section>

      <Section title={x('xch.profile.avail')} sub={x('xch.profile.availNote')} id="p-avail">
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <div key={d} className="flex items-center gap-1.5">
              <span className="w-11 text-[13px] font-semibold text-muted shrink-0">{x(`xch.profile.dow.${d}` as 'xch.profile.dow.0')}</span>
              {BLOCKS.map((b) => { const k = `${d}:${b.startMin}:${b.endMin}`; return <Chip key={k} active={slots.has(k)} className="flex-1 !px-1 justify-center text-[13px]" onClick={() => toggleSlot(k)}>{x(`xch.profile.block.${b.key}` as 'xch.profile.block.morning')}</Chip>; })}
            </div>
          ))}
        </div>
      </Section>

      <Section title={x('xch.profile.hints')} id="p-hints">
        <div className="flex flex-col gap-2">
          {HINTS_PREFS.map((h) => <Chip key={h} active={hints === h} className="justify-start" onClick={() => setHints(h)}>{x(`xch.profile.hints.${h}` as 'xch.profile.hints.off')}</Chip>)}
        </div>
      </Section>

      <Section title={x('xch.profile.on')} sub={x('xch.profile.onNote')} id="p-on">
        <div className="glass rounded-[20px] px-4 py-2 flex items-center justify-between gap-3">
          <span className="text-[15px] font-semibold">{x('xch.profile.on')}</span>
          <Toggle on={enabled && langsOk} onChange={(v) => { if (langsOk || !v) setEnabled(v); }} label={x('xch.profile.on')} />
        </div>
        <button onClick={pauseDays} className="mt-2 min-h-[44px] text-[14px] font-bold text-cyan text-left" data-testid="pause">{pausedUntil ? x('xch.profile.pauseOn', { date: whenLabel(pausedUntil, x.lang) }) : x('xch.profile.pause')}</button>
      </Section>

      <div className="mt-6 flex flex-col gap-2">
        {state === 'fail' && <p role="alert" data-testid="save-error" className="text-[14px] text-rose">{x('xch.profile.saveFail')} {why}</p>}
        {state === 'saved' && <p role="status" data-testid="save-ok" className="text-[14px] text-mint flex items-center gap-1.5"><Check size={16} aria-hidden />{x('xch.profile.saved')}</p>}
        <Button data-testid="save" disabled={state === 'saving' || same} icon={state === 'saving' ? <Loader2 size={18} className="animate-spin" aria-hidden /> : undefined} onClick={() => void save()}>{state === 'saving' ? x('xch.common.saving') : x('xch.common.save')}</Button>
        {state === 'saved' && enabled && <Button variant="soft" onClick={() => navigate('/exchange/matches')}>{x('xch.home.find')}</Button>}
      </div>
    </div>
  );
}

function Body() {
  const prof = useLoad(() => exchangeApi.profile());
  if (prof.loading && !prof.data) return <Loading />;
  if (prof.error || !prof.data) return <ErrorCard problem={prof.error ?? 'other'} onRetry={prof.reload} />;
  if (!prof.data.eligible.ok) return <NotEligible why={prof.data.eligible.why || ''} />;
  // `reload` is not used to re-mount the form: the form keeps what the person typed, the saved answer comes back with the same values
  return <Form data={prof.data} reload={() => undefined} />;
}

export default function ExchangeProfile() {
  const x = useXT();
  return <ExFrame title={x('xch.profile.title')}><Body /></ExFrame>;
}
