// Adaptive Learning switches and settings (contract 9.1). Everything defaults OFF. Read when used, so a test can change the environment.
import { switchOn } from '../db/config.js';

export const FEATURES = ['programs', 'learner', 'vision', 'exchange'];
const SWITCH = { programs: 'PROGRAMS_ON', learner: 'LEARNER_ON', vision: 'VISION_ON', exchange: 'EXCHANGE_ON' };
/** The environment switch of one feature: true only for 1 / true / yes / on. */
export const switchOf = (feature) => switchOn(SWITCH[feature]);
export const anySwitchOn = () => FEATURES.some(switchOf);
/** 'pending' until a real vision provider is configured and ready; PENDING never charges and never fakes a result. */
export function visionProvider() {
  const v = String(process.env.VISION_PROVIDER ?? '').trim().toLowerCase();
  return v && v !== 'pending' && v !== 'none' ? v : 'pending';
}
/** Captions in calls (CALL_CAPTIONS_ON): a separate small switch, off by default. */
export const captionsOn = () => switchOn('CALL_CAPTIONS_ON');
/** Test hook: only outside production. */
export const testMode = () => process.env.NODE_ENV !== 'production';
