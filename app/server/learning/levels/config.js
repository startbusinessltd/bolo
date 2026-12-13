// Level system switches (docs/features/level-progression-CONTRACT.md). Read when used, so a test can change the environment.
//   LEVELS_ON=1          level rules, locks and routes (needs PROGRAMS_ON=1). Default off.
//   LEVEL_PASS_PCT       checkpoint pass mark, 1-100 (default 70); LEVEL_PASS_PCT_P20 / _P30 / _P45 override per plan.
import { switchOn } from '../../db/config.js';
import { featureState } from '../gate.js';

export const DEFAULT_PASS_PCT = 70;
export const levelsOn = () => switchOn('LEVELS_ON') && featureState('programs').on;
const pct = (v) => { const n = Number(String(v ?? '').trim()); return Number.isInteger(n) && n >= 1 && n <= 100 ? n : null; };
export const passPctOf = (program) => pct(process.env[`LEVEL_PASS_PCT_${String(program).toUpperCase()}`]) ?? pct(process.env.LEVEL_PASS_PCT) ?? DEFAULT_PASS_PCT;
