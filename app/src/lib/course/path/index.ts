// English Path A2 -> B2: all 30 units, their role-plays as scenarios, and progress (studio progress book, lab 'path').
import { SCENARIOS, type Scenario } from '@/lib/data';
import { scoreOf } from '@/lib/studio/progress';
import { A2_UNITS } from './a2';
import { B1_UNITS } from './b1';
import { B2_UNITS } from './b2';
import type { PathLevel, PathUnit } from './types';

export type { PathLevel, PathUnit };
export const PATH_UNITS: PathUnit[] = [...A2_UNITS, ...B1_UNITS, ...B2_UNITS];
export const PATH_LEVELS: PathLevel[] = ['A2', 'B1', 'B2'];
export const unitById = (id: string) => PATH_UNITS.find((u) => u.id === id) ?? null;
/** A unit test passes at 6 of 8 (75 %). */
export const PASS = 75;
/** Every this many passed units, the path suggests a new level check. */
export const RECHECK_EVERY = 5;

const SCENE = 'path-';
const IMAGE: Record<PathLevel, string> = { A2: '/img/scenes/cafe.jpg', B1: '/img/scenes/interview.jpg', B2: '/img/scenes/client.jpg' };
/** The unit's role-play as a scenario (opened by ScenarioBrief and Live like any other role-play). */
export function unitScenario(u: PathUnit): Scenario {
  return { id: SCENE + u.id, image: IMAGE[u.level], title: u.speak.title, place: u.speak.place, icon: 'MessagesSquare', level: u.level, minutes: 6,
    you: u.speak.you, ai: u.speak.ai, companionId: u.speak.companionId, hue: ['#8B74FF', '#B8A4FF'], missions: [...u.speak.missions], goal: 'confidence' };
}
/** Any role-play by id: the catalogue first, then the path units. Null when unknown. */
export function findScenario(id: string | null | undefined): Scenario | null {
  if (!id) return null;
  const s = SCENARIOS.find((x) => x.id === id);
  if (s) return s;
  const u = id.startsWith(SCENE) ? unitById(id.slice(SCENE.length)) : null;
  return u ? unitScenario(u) : null;
}

export type StepId = 'phrases' | 'practice' | 'speak' | 'test';
/** The best score of a unit step (0-100) or null when not done. `speak` is done when a role-play of this unit was saved. */
export function stepScore(u: PathUnit, step: StepId, playedScenarios: Set<string>): number | null {
  if (step === 'speak') return playedScenarios.has(SCENE + u.id) ? 100 : null;
  return scoreOf('path', `${u.id}:${step}`);
}
export const unitPassed = (u: PathUnit) => (scoreOf('path', `${u.id}:test`) ?? 0) >= PASS;
/** The first unit not passed yet (or the last one when all are). */
export const nextUnit = () => PATH_UNITS.find((u) => !unitPassed(u)) ?? PATH_UNITS[PATH_UNITS.length - 1];
