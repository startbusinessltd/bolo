// Result sound + buzz in one call. The tone obeys Settings > Sound effects (settings.sound, default on; gated inside playTone),
// the buzz obeys Settings > Haptics. Never throws.
import { feedback, type Tone } from '@/lib/course/feedback';

export type Result = 'right' | 'wrong' | 'combo' | 'finish';
const MAP: Record<Result, Tone> = { right: 'correct', wrong: 'wrong', combo: 'combo', finish: 'finish' };

/** Play the tone and the haptic for one result. */
export function playResult(kind: Result): void { feedback(MAP[kind]); }
