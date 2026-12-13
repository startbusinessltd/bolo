// /journey/start: the setup steps of a new path. language + explain language -> goal -> time + deadline -> (saved to the server) -> the offer of a
// starting-point check. The microphone is asked only on the last step, when the learner chooses the check (just in time). Skipping is allowed.
import { Check, Mic, MicOff, ShieldCheck, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flag } from '@/components/Flag';
import { Button, Segmented } from '@/components/ui';
import { EXPLAIN_LANGS, LANGUAGES, langByCode, type LangCode } from '@/lib/data';
import { GOALS, LearningError, learningApi, problemOf, type Goal } from '@/lib/learning-api';
import { addDaysIso, dayLabel, istToday, useLT } from '@/lib/learning/text';
import { haptic, useStore } from '@/lib/store';
import { ensureMic, micProblem, type MicProblem } from '@/lib/voice';
import { ErrorCard, Frame, Option, StepTitle, draft, emptyDraft } from './parts';

type Step = 'lang' | 'goal' | 'time' | 'offer';
const STEPS: Step[] = ['lang', 'goal', 'time', 'offer'];
const MINUTES = [15, 20, 30, 45, 60];
const DEADLINES: { id: string; days: number | null; key: 'learning.deadline.none' | 'learning.deadline.w2' | 'learning.deadline.w3' | 'learning.deadline.w5' | 'learning.deadline.w6' | 'learning.deadline.w8' }[] = [
  { id: 'none', days: null, key: 'learning.deadline.none' }, { id: 'w2', days: 14, key: 'learning.deadline.w2' }, { id: 'w3', days: 21, key: 'learning.deadline.w3' },
  { id: 'w5', days: 35, key: 'learning.deadline.w5' }, { id: 'w6', days: 42, key: 'learning.deadline.w6' }, { id: 'w8', days: 56, key: 'learning.deadline.w8' },
];
const GOAL_ICON: Record<Goal, string> = { daily: '🏠', travel: '✈️', work: '💼', study: '🎓', confidence: '💬' };

export default function StartFlow() {
  const l = useLT();
  const navigate = useNavigate();
  const storeLearn = useStore((s) => s.learnLang);
  const storeExplain = useStore((s) => s.explainLang);
  const init = useRef(draft.get() ?? emptyDraft(storeLearn || 'en', storeExplain || 'hi')).current;
  const [step, setStep] = useState<Step>('lang');
  const [lang, setLang] = useState(init.lang);
  const [explain, setExplain] = useState(init.explain);
  const [goal, setGoal] = useState<Goal | ''>(init.goal);
  const [minutes, setMinutes] = useState<number | null>(init.minutes ?? 30);
  const [deadlineId, setDeadlineId] = useState<string>(init.deadlineOn ? 'picked' : 'none');
  const [deadlineOn, setDeadlineOn] = useState<string | null>(init.deadlineOn);
  const [ready, setReady] = useState<'checking' | 'yes' | 'no' | 'error'>('checking');
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<ReturnType<typeof problemOf> | null>(null);
  const [mic, setMic] = useState<'idle' | 'asking' | MicProblem>('idle');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // do lessons exist for the chosen language? (only published releases are listed)
  useEffect(() => {
    let on = true; setReady('checking');
    learningApi.programs(lang).then((r) => { if (on) setReady(r.programs.length ? 'yes' : 'no'); }, () => { if (on) setReady('error'); });
    return () => { on = false; };
  }, [lang]);

  const idx = STEPS.indexOf(step);
  const back = () => { if (idx > 0) setStep(STEPS[idx - 1]); else navigate('/journey', { replace: true }); };
  const nm = (c: string) => { const x = langByCode(c); return l.lang === 'en' ? x.name : x.native; };

  const save = async () => {
    if (!goal || !minutes) return;
    setSaving(true); setSaveErr(null);
    draft.set({ ...(draft.get() ?? emptyDraft()), lang, explain, goal, minutes, deadlineOn });
    const change = { explainLang: explain, targetLang: lang, goal, minutesPerDay: minutes, deadlineOn };
    try {
      let p = await learningApi.profile();
      try { await learningApi.saveProfile(p.profile.version, change); }
      catch (e) { if (e instanceof LearningError && e.status === 409) { p = await learningApi.profile(); await learningApi.saveProfile(p.profile.version, change); } else throw e; }
      if (!alive.current) return;
      setStep('offer');
    } catch (e) { if (alive.current) setSaveErr(problemOf(e)); } finally { if (alive.current) setSaving(false); }
  };

  const takeCheck = async () => {
    if (mic === 'asking') return;
    setMic('asking');
    const ok = await ensureMic();
    if (!alive.current) return;
    if (ok) {
      draft.patch({ assessmentId: null, assessmentStatus: '' });
      void learningApi.profile().then((p) => learningApi.saveProfile(p.profile.version, { prefs: { micOk: true } })).catch(() => { /* a nicety only */ });
      haptic(20); navigate('/journey/assessment');
    } else setMic(micProblem() ?? 'other');
  };
  const withoutMic = () => { draft.patch({ assessmentId: null, assessmentStatus: '' }); navigate('/journey/assessment'); };
  const skipCheck = () => { draft.patch({ assessmentId: null, assessmentStatus: 'skipped' }); navigate('/journey/choose'); };

  const footer = step === 'lang' ? <Button disabled={ready !== 'yes'} onClick={() => { haptic(); setStep('goal'); }} data-testid="start-next">{l('learning.common.next')}</Button>
    : step === 'goal' ? <Button disabled={!goal} onClick={() => { haptic(); setStep('time'); }} data-testid="start-next">{l('learning.common.next')}</Button>
    : step === 'time' ? <Button disabled={!minutes || saving} onClick={() => void save()} data-testid="start-next">{saving ? l('learning.start.saving') : l('learning.common.next')}</Button>
    : undefined;

  return (
    <Frame title={l('learning.start.title')} back={back} footer={footer}>
      <div className="pb-4" data-step={step}>
        <div className="flex gap-1.5 mb-4" role="img" aria-label={l('learning.common.stepOf', { n: idx + 1, total: STEPS.length })}>
          {STEPS.map((s, i) => <span key={s} className={`flex-1 h-1.5 rounded-full ${i <= idx ? 'bg-amber' : 'bg-cyan/15'}`} />)}
        </div>

        {step === 'lang' && (
          <div>
            <StepTitle title={l('learning.start.lang.title')} sub={l('learning.start.lang.sub')} />
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={l('learning.start.lang.title')}>
              {LANGUAGES.map((x) => (
                <button key={x.code} role="radio" aria-checked={lang === x.code} onClick={() => { haptic(); setLang(x.code); }} data-lang={x.code}
                  className={`min-h-[56px] rounded-[18px] px-3 flex items-center gap-2.5 text-left ${lang === x.code ? 'bg-cyan/10 border-2 border-cyan' : 'glass border-2 border-transparent'}`}>
                  <Flag code={x.code} size={26} />
                  <span className="flex-1 min-w-0 font-display font-bold text-[15px] truncate">{nm(x.code)}</span>
                  {lang === x.code && <Check size={18} className="text-cyan shrink-0" aria-hidden />}
                </button>
              ))}
            </div>
            <p role="status" data-ready={ready} className={`mt-3 text-[14px] ${ready === 'no' ? 'text-amber' : 'text-muted'}`}>
              {ready === 'checking' ? l('learning.start.lang.checking') : ready === 'yes' ? l('learning.start.lang.ready') : ready === 'no' ? l('learning.start.lang.notReady') : l('learning.err.unreachable')}
            </p>
            <div className="mt-4">
              <StepTitle title={l('learning.start.explain.title')} sub={l('learning.start.explain.sub')} />
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={l('learning.start.explain.title')}>
                {EXPLAIN_LANGS.map((c: LangCode) => (
                  <button key={c} role="radio" aria-checked={explain === c} onClick={() => { haptic(); setExplain(c); }} data-explain={c}
                    className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold ${explain === c ? 'bg-ink text-bg' : 'border border-ink/15 text-ink/85'}`}>{nm(c)}</button>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 'goal' && (
          <div>
            <StepTitle title={l('learning.start.goal.title')} sub={l('learning.start.goal.sub')} />
            <div className="flex flex-col gap-2.5" role="radiogroup">
              {GOALS.map((g) => (
                <Option key={g} testId={`goal-${g}`} selected={goal === g} onClick={() => { haptic(); setGoal(g); }} title={l(`learning.goal.${g}` as 'learning.goal.daily')} sub={l(`learning.goal.${g}Sub` as 'learning.goal.dailySub')}
                  right={<span aria-hidden className="text-[24px]">{GOAL_ICON[g]}</span>} />
              ))}
            </div>
          </div>
        )}

        {step === 'time' && (
          <div>
            <StepTitle title={l('learning.start.time.title')} sub={l('learning.start.time.sub')} />
            <p data-testid="minutes-hero" aria-live="polite" className="mt-1 mb-3 text-center font-display font-extrabold text-[30px] leading-tight text-cyan tabular-nums">{l('learning.time.minutes', { n: minutes ?? 30 })} <span className="text-[17px] font-bold text-muted">{l('learning.time.perDay')}</span></p>
            <div role="radiogroup" aria-label={l('learning.start.time.title')} className="grid grid-cols-5 gap-2">
              {MINUTES.map((m) => {
                const on = (minutes ?? 30) === m;
                return (
                  <button key={m} type="button" role="radio" aria-checked={on} onClick={() => { haptic(); setMinutes(m); }}
                    className={`min-h-[60px] rounded-[18px] border-2 grid place-items-center font-display font-extrabold text-[20px] tabular-nums transition-colors ${on ? 'bg-cyan/15 border-cyan text-cyan' : 'glass !border-transparent text-ink'}`}>{m}</button>
                );
              })}
            </div>
            <div className="mt-7 pt-5 border-t border-ink/10">
              <h3 className="font-display font-extrabold text-[18px] text-ink leading-snug">{l('learning.start.deadline.title')}</h3>
              <p className="text-[14px] text-muted mt-0.5 mb-3 leading-snug [html[lang=hi]_&]:leading-relaxed">{l('learning.start.deadline.sub')}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={l('learning.start.deadline.title')}>
                {DEADLINES.map((d) => (
                  <button key={d.id} role="radio" aria-checked={deadlineId === d.id} data-deadline={d.id}
                    onClick={() => { haptic(); setDeadlineId(d.id); setDeadlineOn(d.days === null ? null : addDaysIso(istToday(), d.days)); }}
                    className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold ${deadlineId === d.id ? 'bg-ink text-bg' : 'border border-ink/15 text-ink/85'}`}>{l(d.key)}</button>
                ))}
              </div>
              <label className="mt-3 flex items-center gap-3 text-[14px] text-muted">
                <span className="shrink-0">{deadlineOn ? l('learning.deadline.picked', { date: dayLabel(deadlineOn, l.lang) }) : l('learning.deadline.orPick')}</span>
                <input type="date" min={istToday()} value={deadlineOn ?? ''} onChange={(ev) => { setDeadlineOn(ev.target.value || null); setDeadlineId(ev.target.value ? 'picked' : 'none'); }}
                  className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-surface2 px-3 text-ink" aria-label={l('learning.start.deadline.title')} />
              </label>
            </div>
            {saveErr && <ErrorCard problem={saveErr} onRetry={() => void save()} />}
          </div>
        )}

        {step === 'offer' && (
          <div>
            <StepTitle title={l('learning.start.offer.title')} sub={l('learning.start.offer.body')} />
            <div className="glass rounded-[22px] p-card flex flex-col gap-3">
              <h2 className="font-display font-extrabold text-[17px]">{l('learning.mic.title')}</h2>
              <p className="text-[14px] text-muted leading-snug">{l('learning.mic.sub')}</p>
              <ul className="flex flex-col gap-2 text-[14px]">
                <li className="flex items-center gap-2"><ShieldCheck size={18} className="text-mint shrink-0" aria-hidden />{l('learning.mic.p1')}</li>
                <li className="flex items-center gap-2"><VideoOff size={18} className="text-mint shrink-0" aria-hidden /><span data-testid="camera-not-needed">{l('learning.mic.cameraNo')}</span></li>
                <li className="flex items-center gap-2"><Check size={18} className="text-mint shrink-0" aria-hidden />{l('learning.mic.p3')}</li>
              </ul>
            </div>
            {mic !== 'idle' && mic !== 'asking' && (
              <div role="alert" data-mic={mic} className="mt-3 rounded-[20px] p-card bg-rose/10 border border-rose/40">
                <div className="flex items-center gap-2 font-display font-bold text-rose"><MicOff size={18} aria-hidden />{l(mic === 'busy' ? 'learning.mic.busy' : mic === 'missing' ? 'learning.mic.missing' : 'learning.mic.denied')}</div>
                {(mic === 'denied' || mic === 'other') && <p className="text-[14px] text-ink/85 mt-2">{l('learning.mic.deniedHelp')}</p>}
                <Button variant="ghost" className="mt-3" onClick={withoutMic} data-testid="check-without-mic">{l('learning.start.offer.take')} ({l('learning.assess.typeInstead')})</Button>
              </div>
            )}
            <div className="mt-4 flex flex-col gap-2.5">
              <Button icon={mic === 'asking' ? undefined : <Mic size={20} />} disabled={mic === 'asking'} onClick={() => void takeCheck()} data-testid="take-check">{mic === 'asking' ? l('learning.mic.waiting') : mic === 'idle' ? l('learning.mic.turnOn') : l('learning.common.retry')}</Button>
              <Button variant="ghost" onClick={skipCheck} data-testid="skip-check">{l('learning.start.offer.skip')}</Button>
              <p className="text-[13px] text-muted leading-snug text-center" data-testid="skip-note">{l('learning.start.offer.skipNote')}</p>
            </div>
          </div>
        )}
      </div>
    </Frame>
  );
}
