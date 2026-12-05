// One English Path unit: 1 key phrases (listen, say it, we check), 2 practice, 3 a role-play with the AI tutor,
// 4 the unit test (6 of 8 passes). Scores are saved per step (lab 'path'); the role-play counts once a talk is saved.
import { motion } from 'framer-motion';
import { BookOpenText, Check, ChevronRight, ClipboardCheck, Drama, Mic, PenLine, Square, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, EmptyState, Screen, item, spring, stagger } from '@/components/ui';
import { api } from '@/lib/api';
import { PASS, PATH_UNITS, stepScore, unitById, type StepId } from '@/lib/course/path';
import { useT, type Key } from '@/lib/i18n';
import { markDone, useStudio } from '@/lib/studio/progress';
import { haptic, useStore } from '@/lib/store';
import { ensureMic, listenOnce, speak, stopListening, stopSpeaking } from '@/lib/voice';
import { McqRun } from '../parts/McqRun';

type View = 'menu' | 'phrases' | 'practice' | 'test' | { result: 'practice' | 'test'; right: number; total: number };
const words = (s: string) => s.toLowerCase().replace(/[^a-z'\s]/g, ' ').split(/\s+/).filter(Boolean);
/** Share of the target's words that were heard (0-100), when no pronunciation score comes back. */
const overlap = (target: string, heard: string) => { const h = new Set(words(heard)); const w = words(target); return w.length ? Math.round((100 * w.filter((x) => h.has(x)).length) / w.length) : 0; };

export default function PathUnitScreen() {
  const { id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  useStudio();
  const u = unitById(id);
  const sessions = useStore((s) => s.sessions);
  const played = useMemo(() => new Set(sessions.map((s) => s.scenario).filter((x): x is string => !!x)), [sessions]);
  const [view, setView] = useState<View>('menu');
  const [said, setSaid] = useState<Record<number, number>>({});
  const [mic, setMic] = useState<{ i: number; state: 'listening' | 'thinking' } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopSpeaking(); stopListening(false); }; }, []);
  useEffect(() => { setView('menu'); setSaid({}); }, [id]);
  if (!u) return <Screen back><EmptyState icon={<BookOpenText size={26} />} title={t('epath.notFound')} action={t('epath.title')} onAction={() => navigate('/path', { replace: true })} /></Screen>;
  const lang = t.lang === 'hi' ? 'hi' : 'en';
  const idx = PATH_UNITS.indexOf(u);
  const nextU = PATH_UNITS[idx + 1];
  const labels = { question: t('epath.qOf', { n: '{n}', t: '{t}' }), next: t('epath.next'), finish: t('epath.finish'), correct: t('epath.correct'), wrong: t('epath.wrong') };

  const sayIt = async (i: number, target: string) => {
    if (mic?.i === i && mic.state === 'listening') { stopListening(true); return; }
    if (mic) return;
    if (!(await ensureMic())) return;
    stopSpeaking(); setMic({ i, state: 'listening' });
    const r = await listenOnce({ noSpeechMs: 5000, maxMs: 9000 });
    if (!alive.current) return;
    if (!r.blob) { setMic(null); return; }
    setMic({ i, state: 'thinking' });
    const got = await api.sttScored(r.blob, 'en', target).catch(() => null);
    if (!alive.current) return;
    setMic(null);
    if (!got) return;
    const score = got.pron?.measured ? Math.round(got.pron.score) : overlap(target, got.text);
    setSaid((m) => ({ ...m, [i]: Math.max(m[i] ?? 0, score) }));
  };

  const steps: { id: StepId; Icon: typeof Mic; open: () => void }[] = [
    { id: 'phrases', Icon: Volume2, open: () => setView('phrases') },
    { id: 'practice', Icon: PenLine, open: () => setView('practice') },
    { id: 'speak', Icon: Drama, open: () => navigate(`/scenario/path-${u.id}`) },
    { id: 'test', Icon: ClipboardCheck, open: () => setView('test') },
  ];

  const back = view === 'menu' ? true : () => { stopSpeaking(); setView('menu'); };
  return (
    <Screen back={back} title={`${u.emoji} ${u.title[lang]}`}>
      {view === 'menu' && (
        <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col gap-3 pt-1 pb-6" data-testid="path-unit">
          <motion.div variants={item} className="glass rounded-[22px] p-4">
            <div className="text-[11px] font-extrabold tracking-[0.08em] uppercase text-cyan">{t('epath.goal', { level: u.level })}</div>
            <p className="mt-1 font-display font-extrabold text-[17px] leading-snug">{u.canDo[lang]}</p>
          </motion.div>
          {steps.map((s, i) => {
            const sc = stepScore(u, s.id, played);
            return (
              <motion.button key={s.id} variants={item} whileTap={{ scale: 0.98 }} transition={spring} onClick={() => { haptic(); s.open(); }} data-step={s.id}
                className="glass w-full rounded-[20px] min-h-[68px] px-3.5 py-3 flex items-center gap-3 text-left">
                <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${sc !== null ? 'bg-mint text-surface' : 'bg-cyan/10 text-cyan'}`}>{sc !== null ? <Check size={19} strokeWidth={3} /> : <s.Icon size={19} />}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[11px] font-extrabold text-muted [html[lang=hi]_&]:text-[13px]">{t('epath.stepN', { n: i + 1 })}</span>
                  <span className="block font-display font-extrabold text-[15px] leading-tight">{t(`epath.step.${s.id}` as Key)}</span>
                  <span className="block text-[13px] text-muted">{s.id === 'speak' ? u.speak.title : sc !== null && s.id !== 'phrases' ? t('epath.best', { n: sc }) : t(`epath.step.${s.id}Sub` as Key)}</span>
                </span>
                <ChevronRight size={18} className="text-dim shrink-0" />
              </motion.button>
            );
          })}
        </motion.div>
      )}

      {view === 'phrases' && (
        <div className="flex flex-col gap-2.5 pt-1 pb-6" data-testid="path-phrases">
          <p className="text-[14px] text-muted px-1">{t('epath.phrasesLead')}</p>
          {u.phrases.map((p, i) => (
            <div key={i} className="glass rounded-[20px] p-3.5">
              <p lang="en" className="font-display font-extrabold text-[17px] leading-snug">{p.en}</p>
              <p className="text-[14px] text-muted mt-0.5">{lang === 'hi' ? p.hi : p.meaning}</p>
              {p.note && <p className="text-[13px] text-amber mt-1 leading-snug">{p.note[lang]}</p>}
              <div className="mt-2.5 flex items-center gap-2">
                <button onClick={() => { haptic(); void speak(p.en, { lang: 'en' }); }} className="min-h-[44px] px-3.5 rounded-full bg-cyan/10 text-cyan font-display font-extrabold text-[13px] inline-flex items-center gap-1.5"><Volume2 size={16} />{t('epath.listen')}</button>
                <button onClick={() => void sayIt(i, p.en)} className={`min-h-[44px] px-3.5 rounded-full font-display font-extrabold text-[13px] inline-flex items-center gap-1.5 ${mic?.i === i ? 'btn-mint' : 'glass'}`}>
                  {mic?.i === i && mic.state === 'listening' ? <Square size={15} /> : <Mic size={16} />}{mic?.i === i ? (mic.state === 'listening' ? t('epath.listening') : '…') : t('epath.sayIt')}
                </button>
                {said[i] !== undefined && <span className={`ml-auto text-[13px] font-extrabold tabular-nums ${said[i] >= 70 ? 'text-mint' : 'text-amber'}`}>{said[i]}%</span>}
              </div>
            </div>
          ))}
          <Button className="mt-2" onClick={() => {
            const vals = Object.values(said);
            markDone('path', `${u.id}:phrases`, vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / u.phrases.length) : 100);
            setView('menu');
          }}>{t('epath.phrasesDone')}</Button>
        </div>
      )}

      {(view === 'practice' || view === 'test') && (
        <div className="pt-1 pb-6">
          <McqRun key={view} items={view === 'practice' ? u.practice : u.test} lang={lang} labels={labels}
            onDone={(right) => { const total = (view === 'practice' ? u.practice : u.test).length; markDone('path', `${u.id}:${view}`, Math.round((100 * right) / total)); setView({ result: view, right, total }); }} />
        </div>
      )}

      {typeof view === 'object' && (() => {
        const pct = Math.round((100 * view.right) / view.total);
        const passed = view.result === 'test' && pct >= PASS;
        return (
          <div className="flex flex-col items-center text-center gap-3 pt-8 pb-6" data-testid="path-result" data-passed={passed ? '1' : '0'}>
            <div className="text-[54px]" aria-hidden>{passed ? '🎉' : view.result === 'test' ? '💪' : '✅'}</div>
            <div className="font-display font-extrabold text-[28px] tabular-nums">{view.right} / {view.total}</div>
            <p className="text-[15px] text-muted max-w-[300px]">{view.result === 'practice' ? t('epath.practiceDone') : passed ? t('epath.unitPassed') : t('epath.testAgain', { n: Math.ceil((PASS / 100) * view.total) })}</p>
            <div className="w-full flex flex-col gap-2 mt-2">
              {passed && nextU && <Button onClick={() => navigate(`/path/${nextU.id}`)}>{t('epath.nextUnit')}</Button>}
              {view.result === 'practice' && <Button onClick={() => navigate(`/scenario/path-${u.id}`)}>{t('epath.toSpeak')}</Button>}
              {view.result === 'test' && !passed && <Button onClick={() => setView('test')}>{t('epath.retry')}</Button>}
              <Button variant="ghost" onClick={() => setView('menu')}>{t('epath.backToUnit')}</Button>
            </div>
          </div>
        );
      })()}
    </Screen>
  );
}
