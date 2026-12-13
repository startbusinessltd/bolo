// FEAT-021 M6: the pieces of the beginner unit path (/learn). Bolo's own "Sky" look: each unit is a soft sky card with
// clouds, the lessons are round stepping stones on a dotted road, and Kai's orb waits beside the lesson to play next.
// Pure display: LearnPath.tsx decides the states and what a tap does.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Lock, MessageCircle, RotateCcw, Star, Volume2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MiniOrb } from '@/components/Orb';
import { haptic } from '@/lib/store';
import type { SkelLesson, SkelUnit } from '@/lib/course/types';
import type { LocaleGroup } from './localeGroup';
import { translate, useUiLang, type Key, type UiLang } from '@/lib/i18n';
import { en } from '@/locales';

/** The path.* strings from src/locales (LearnPath reads them in the app language). */
export type PathStrings = LocaleGroup<'path'>;
export const fmt = (s: string, p: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(p[k] ?? ''));

/** A course gloss (skeleton.json, English) in the app language. English always shows the course text itself.
 *  `id` = unit or lesson id; `goal` = the unit's "I can …" line. */
export function courseText(lang: UiLang, id: string, english: string, goal = false): string {
  const k = `talk.course.${id}${goal ? '.goal' : ''}`;
  return lang !== 'en' && k in en ? translate(lang, k as Key) : english;
}

/** The reserved lesson id of "Fix my mistakes" (/learn/review-mistakes, FEAT-021 M8) and how many missed items one round takes (newest first). */
export const REVIEW_ID = 'review-mistakes';
export const REVIEW_MAX = 8;

/** locked = not open yet; current = the lesson to play next; open = open but not next (an old copy merged in); done / perfect = finished. */
export type NodeState = 'locked' | 'current' | 'open' | 'done' | 'perfect';

/** Sideways step of each lesson stone (px from the middle), so the road winds; the talk stone sits in the middle. */
const OFFSETS = [0, 62, 0, -62];
const ROW = 118;            // height of one lesson row
const TALK_ROW = 104;
const NODE = 76;            // stone size (the current one is a little bigger)
const NODE_CUR = 86;
const TOP = 18;             // stone top inside its row

/** Width of an element, kept up to date (the dotted road is drawn in pixels). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(el.clientWidth);
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A few soft clouds drifting behind a unit (decoration only). */
function Clouds({ seed }: { seed: number }) {
  const spots = [
    { top: 96 + (seed % 3) * 30, left: 6, w: 74 },
    { top: 260 + (seed % 2) * 40, right: 4, w: 92 },
    { top: 430, left: 10 + (seed % 4) * 6, w: 64 },
  ];
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
      {spots.map((c, i) => (
        <span key={i} className="absolute" style={{ top: c.top, left: c.left, right: c.right, width: c.w, height: c.w * 0.42 }}>
          <span className="absolute bottom-0 left-0 right-0 rounded-full bg-surface/70" style={{ height: '62%' }} />
          <span className="absolute rounded-full bg-surface/70" style={{ width: '46%', height: '86%', left: '14%', bottom: '18%' }} />
          <span className="absolute rounded-full bg-surface/70" style={{ width: '38%', height: '70%', right: '14%', bottom: '22%' }} />
        </span>
      ))}
    </div>
  );
}

/** The dotted road through the stone centres. */
function Road({ points }: { points: { x: number; y: number }[] }) {
  if (points.length < 2) return null;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], h = (b.y - a.y) / 2;
    d += ` C ${a.x} ${a.y + h}, ${b.x} ${b.y - h}, ${b.x} ${b.y}`;
  }
  const H = points[points.length - 1].y + 10;
  return (
    <svg aria-hidden className="absolute left-0 top-0 pointer-events-none" width="100%" height={H}>
      <path d={d} fill="none" stroke="rgb(var(--cyan) / 0.32)" strokeWidth={9} strokeLinecap="round" strokeDasharray="0.1 17" />
    </svg>
  );
}

/** Three small stars on a pill (the best run of a finished lesson); `replay` adds a small "play again" arrow (fewer than 3 stars). */
export function StarRow({ stars, size = 14, label, replay = false }: { stars: number; size?: number; label: string; replay?: boolean }) {
  return (
    <span role="img" aria-label={label} className="inline-flex items-center gap-0.5 px-2 h-6 rounded-full bg-surface hairline" data-replay={replay ? '1' : undefined}>
      {[1, 2, 3].map((n) => <Star key={n} size={size} fill="currentColor" strokeWidth={1.5} aria-hidden className={n <= stars ? 'text-amber' : 'text-ink/15'} />)}
      {replay && <RotateCcw size={size - 2} strokeWidth={2.6} aria-hidden className="ml-1 text-cyan" />}
    </span>
  );
}

/** A short line that slides up at the bottom of the stage and goes away by itself (e.g. "this lesson is locked"). */
export function PathToast({ text, id }: { text: string; id: number }) {
  const stage = typeof document !== 'undefined' ? document.getElementById('stage') : null;
  const body = (
    <div className="absolute inset-x-0 bottom-[calc(98px+env(safe-area-inset-bottom))] z-40 flex justify-center px-6 pointer-events-none" role="status" aria-live="polite">
      <AnimatePresence>
        {text && (
          <motion.div key={id} data-path-toast initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.2 }}
            className="max-w-[320px] rounded-[18px] bg-ink text-bg px-4 py-3 text-[15px] font-semibold leading-snug text-center shadow-[var(--card-shadow)]">
            {text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
  return stage ? createPortal(body, stage) : body;
}

/** Kai's orb beside the current stone: tap it and Kai says the unit's goal. */
function KaiOrb({ image, speaking, label, onTap, side }: { image: string; speaking: boolean; label: string; onTap: () => void; side: 'left' | 'right' }) {
  const reduce = useReducedMotion();
  return (
    <motion.button type="button" onClick={() => { haptic(); onTap(); }} aria-label={label} title={label} data-kai-orb aria-pressed={speaking}
      whileTap={{ scale: 0.92 }} className="absolute top-1/2 -translate-y-1/2 w-[56px] h-[56px] rounded-full grid place-items-center"
      style={side === 'right' ? { left: 'calc(100% + 10px)' } : { right: 'calc(100% + 10px)' }}>
      {!reduce && (
        <motion.span aria-hidden className="absolute inset-0 rounded-full border-2 border-cyan"
          animate={speaking ? { scale: [1, 1.35], opacity: [0.7, 0] } : { scale: [1, 1.18, 1], opacity: [0.45, 0.15, 0.45] }}
          transition={{ duration: speaking ? 0.9 : 3, repeat: Infinity, ease: 'easeOut' }} />
      )}
      <MiniOrb image={image} size={52} ring>K</MiniOrb>
      <span aria-hidden className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full grid place-items-center ${speaking ? 'bg-mint text-surface' : 'bg-surface text-cyan hairline'}`}><Volume2 size={13} strokeWidth={2.6} /></span>
    </motion.button>
  );
}

/** One lesson stone. */
function Stone({ lesson, state, stars, label, onTap, shake }: { lesson: SkelLesson; state: NodeState; stars: number; label: string; onTap: () => void; shake: number }) {
  const cur = state === 'current' || state === 'open';
  const size = state === 'current' ? NODE_CUR : NODE;
  const look = state === 'locked' ? 'bg-surface2 text-dim border-2 border-ink/10'
    : state === 'done' || state === 'perfect' ? 'btn-mint'
      : 'grad-btn lip';
  const ring = state === 'perfect' ? '0 0 0 4px rgb(var(--bg)), 0 0 0 9px #FFB84D, 0 5px 0 #1C9E70' : undefined;
  return (
    <motion.span key={shake} className="block" initial={{ x: 0 }} animate={shake ? { x: [0, -9, 9, -6, 6, -2, 0] } : { x: 0 }} transition={{ duration: 0.45 }}>
      <motion.button type="button" onClick={onTap} aria-label={label} data-node={lesson.id} data-state={state} data-stars={stars}
        whileTap={state === 'locked' ? undefined : { scale: 0.95 }}
        className={`relative rounded-full grid place-items-center ${look} ${state === 'locked' ? '' : 'active:translate-y-[3px]'}`}
        style={{ width: size, height: size, boxShadow: ring }}>
        {state === 'locked' ? <Lock size={26} strokeWidth={2.4} aria-hidden />
          : <span aria-hidden className="leading-none" style={{ fontSize: cur ? 38 : 32 }}>{lesson.concepts[0]?.emoji ?? '⭐'}</span>}
        {(state === 'done' || state === 'perfect') && (
          <span aria-hidden className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-surface text-mint grid place-items-center hairline"><Check size={16} strokeWidth={3.4} /></span>
        )}
      </motion.button>
    </motion.span>
  );
}

export interface UnitView {
  unit: SkelUnit;
  index: number;
  lessons: { lesson: SkelLesson; state: NodeState; stars: number }[];
  talk: 'locked' | 'open' | 'done';
}

/** One unit: the sky card with its banner, the four lesson stones on the road, and the talk with Kai at the end. */
export function UnitSection({ view, S, kaiImage, speaking, onSpeak, onLesson, onTalk, shake }: {
  view: UnitView; S: PathStrings; kaiImage: string; speaking: boolean;
  onSpeak: (unit: SkelUnit) => void; onLesson: (l: SkelLesson, s: NodeState) => void; onTalk: (unit: SkelUnit, s: UnitView['talk']) => void;
  shake: { id: string; n: number };
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const reduce = useReducedMotion();
  const { unit, index, lessons, talk } = view;
  const lang = useUiLang();
  const title = courseText(lang, unit.id, unit.titleGloss);
  const canDo = courseText(lang, unit.id, unit.canDoGloss, true);
  const done = lessons.filter((l) => l.state === 'done' || l.state === 'perfect').length;
  const unitStars = lessons.reduce((s, l) => s + l.stars, 0);
  const isCurrentUnit = lessons.some((l) => l.state === 'current');
  const allLocked = lessons.every((l) => l.state === 'locked');
  const mid = w / 2;
  const points = [
    ...lessons.map((l, i) => ({ x: mid + OFFSETS[i % OFFSETS.length], y: i * ROW + TOP + (l.state === 'current' ? NODE_CUR : NODE) / 2 })),
    { x: mid, y: lessons.length * ROW + TALK_ROW / 2 },
  ];
  const stateWord = (s: NodeState) => ({ locked: S.stLocked, current: S.stCurrent, open: S.stCurrent, done: S.stDone, perfect: S.stPerfect }[s]);

  return (
    <section aria-label={`${fmt(S.unit, { n: index + 1 })}: ${title}`} data-unit={unit.id}
      className={`relative overflow-hidden rounded-[32px] hairline ${allLocked ? 'opacity-80' : ''}`}
      style={{ background: 'linear-gradient(180deg, rgb(var(--cyan) / 0.16) 0%, rgb(var(--cyan) / 0.07) 45%, rgb(var(--surface) / 0.5) 100%)' }}>
      <Clouds seed={index} />

      {/* banner: unit number, title, the can-do goal (Kai can say it) */}
      <div className="relative px-4 pt-4 pb-3 flex items-start gap-3">
        <span aria-hidden className={`shrink-0 w-[52px] h-[52px] rounded-[18px] grid place-items-center text-[28px] ${allLocked ? 'bg-ink/5' : 'bg-surface shadow-[var(--card-shadow)]'}`}>{unit.emoji}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-extrabold tracking-[0.08em] uppercase text-cyan">{fmt(S.unit, { n: index + 1 })}</span>
            <span className="text-[12px] font-bold text-muted tabular-nums whitespace-nowrap">{fmt(S.unitDone, { n: done, t: lessons.length })} · ★ {unitStars}</span>
          </div>
          <h2 className="font-display font-extrabold text-[21px] leading-tight tracking-tight break-words">{title}</h2>
          <div className="mt-1.5 flex items-start gap-2">
            <p className="flex-1 min-w-0 text-[15px] leading-snug text-ink/85"><span className="font-bold text-ink">{S.goal}: </span>{canDo}</p>
            {!allLocked && (
              <button type="button" onClick={() => { haptic(); onSpeak(unit); }} aria-label={fmt(S.hearGoal, { goal: canDo })}
                className="shrink-0 -mt-2 -mr-1 w-11 h-11 rounded-full grid place-items-center text-cyan bg-surface/80 hairline" data-speak-goal={unit.id}>
                <Volume2 size={19} aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* the road */}
      {/* mt-6: room for the "Start" label over the first stone, so it never sits on the goal text above */}
      <div ref={ref} className="relative mt-6" style={{ height: lessons.length * ROW + TALK_ROW }}>
        {w > 0 && <Road points={points} />}
        {lessons.map((l, i) => {
          const off = OFFSETS[i % OFFSETS.length];
          const size = l.state === 'current' ? NODE_CUR : NODE;
          // "Perfect run": a finished lesson under 3 stars can be played again; the store keeps the best stars, so a replay only ever raises them
          const replay = l.state === 'done' && l.stars < 3;
          const name = courseText(lang, l.lesson.id, l.lesson.titleGloss);
          const label = `${fmt(S.lesson, { n: i + 1 })}: ${name}. ${stateWord(l.state)}${l.stars ? `. ${fmt(S.stars, { n: l.stars })}` : ''}${replay ? `. ${S.replay}` : ''}`;
          return (
            <div key={l.lesson.id} className="absolute left-0 right-0" style={{ top: i * ROW, height: ROW }}>
              <div className="absolute flex flex-col items-center" style={{ top: TOP, left: `calc(50% + ${off}px)`, transform: 'translateX(-50%)', width: size }}>
                {l.state === 'current' && (
                  <motion.span aria-hidden initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                    className="absolute bottom-[calc(100%+6px)] whitespace-nowrap px-3 h-7 rounded-full bg-surface text-cyan text-[13px] font-display font-extrabold inline-flex items-center shadow-[var(--card-shadow)]">
                    {S.start} · {name}
                  </motion.span>
                )}
                <div className="relative">
                  {l.state === 'current' && !reduce && (
                    <motion.span aria-hidden data-pulse className="absolute inset-0 rounded-full border-[3px] border-cyan" animate={{ scale: [1, 1.28], opacity: [0.55, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }} />
                  )}
                  <Stone lesson={l.lesson} state={l.state} stars={l.stars} label={label} onTap={() => onLesson(l.lesson, l.state)} shake={shake.id === l.lesson.id ? shake.n : 0} />
                  {l.state === 'current' && isCurrentUnit && (
                    <KaiOrb image={kaiImage} speaking={speaking} label={fmt(S.hearGoal, { goal: canDo })} onTap={() => onSpeak(unit)} side={off < 0 ? 'right' : off > 0 ? 'left' : 'right'} />
                  )}
                </div>
                {(l.state === 'done' || l.state === 'perfect') && <span className="-mt-2.5 relative"><StarRow stars={l.stars} label={fmt(S.stars, { n: l.stars })} replay={replay} /></span>}
              </div>
            </div>
          );
        })}

        {/* the talk with Kai at the end of the unit */}
        <div className="absolute left-0 right-0 flex justify-center items-center" style={{ top: lessons.length * ROW, height: TALK_ROW }}>
          <motion.span key={shake.id === `talk-${unit.id}` ? shake.n : 0} className="block" initial={{ x: 0 }} animate={shake.id === `talk-${unit.id}` && shake.n ? { x: [0, -9, 9, -6, 6, -2, 0] } : { x: 0 }} transition={{ duration: 0.45 }}>
            <TalkStone state={talk} label={`${S.talk}. ${talk === 'locked' ? S.stLocked : talk === 'done' ? S.talkDone : S.stCurrent}`} onTap={() => onTalk(unit, talk)} unitId={unit.id} kaiImage={kaiImage}>
              {talk === 'done' ? S.talkDone : S.talk}
            </TalkStone>
          </motion.span>
        </div>
      </div>
    </section>
  );
}

function TalkStone({ state, label, onTap, unitId, kaiImage, children }: { state: 'locked' | 'open' | 'done'; label: string; onTap: () => void; unitId: string; kaiImage: string; children: ReactNode }) {
  const look = state === 'locked' ? 'bg-surface2 text-dim border-2 border-ink/10' : state === 'done' ? 'btn-mint' : 'grad-btn lip';
  return (
    <motion.button type="button" onClick={onTap} aria-label={label} data-talk={unitId} data-state={state} whileTap={state === 'locked' ? undefined : { scale: 0.96 }}
      className={`min-h-[60px] max-w-[260px] pl-2 pr-5 rounded-full inline-flex items-center gap-2.5 font-display font-extrabold text-[16px] ${look}`}>
      <span className={`relative shrink-0 ${state === 'locked' ? 'grayscale opacity-60' : ''}`}><MiniOrb image={kaiImage} size={44}>K</MiniOrb></span>
      <span className="truncate">{children}</span>
      {state === 'locked' ? <Lock size={18} aria-hidden className="shrink-0" /> : state === 'done' ? <Check size={18} strokeWidth={3} aria-hidden className="shrink-0" /> : <MessageCircle size={18} aria-hidden className="shrink-0" />}
    </motion.button>
  );
}
