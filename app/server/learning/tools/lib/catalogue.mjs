// Contract 5.1: the 25 unit codes and their minima. V words, P phrases, PT patterns, L listening scripts, S speaking prompts
// (at least 2 per tier), R roleplays, X exercises per tier per skill. `placement` = may be credited by the initial assessment.
const U = (code, title, band, V, P, PT, L, S, R, X, placement, batch) => ({ code, title, band, V, P, PT, L, S, R, X, placement, batch });
export const UNITS = [
  U('GREET', 'Greetings, names and the alphabet', 'A1', 12, 8, 2, 4, 6, 3, 6, true, 'A'),
  U('PERSON', 'About me', 'A1', 18, 10, 4, 6, 8, 4, 6, true, 'A'),
  U('OBJECTS', 'Things and places around me', 'A1', 14, 8, 3, 4, 6, 3, 6, true, 'A'),
  U('FAMILY', 'Family and people', 'A1', 14, 8, 3, 4, 6, 3, 6, true, 'A'),
  U('SENTENCE', 'Sentence building and word order', 'A1', 10, 8, 3, 3, 6, 3, 6, true, 'A'),
  U('ROUTINE', 'Daily routine, time and appointments', 'A1', 24, 12, 4, 6, 8, 4, 6, true, 'A'),
  U('QUESTIONS', 'Asking questions', 'A1', 10, 12, 3, 4, 6, 3, 6, true, 'A'),
  U('RESCUE', 'Survival and rescue phrases', 'A1', 8, 12, 2, 3, 6, 3, 6, false, 'A'),
  U('FOOD', 'Food, drink and ordering', 'A1', 18, 12, 3, 5, 6, 4, 6, true, 'B'),
  U('SHOP', 'Shopping, money and prices', 'A2', 16, 10, 3, 5, 6, 3, 6, true, 'B'),
  U('DIRECT', 'Places, directions and transport', 'A2', 18, 12, 4, 6, 6, 4, 6, true, 'B'),
  U('HEALTH', 'Health and emergencies', 'A2', 14, 10, 2, 4, 6, 3, 6, true, 'B'),
  U('PHONE', 'Phone calls, invitations and plans', 'A2', 12, 12, 3, 5, 6, 3, 6, false, 'B'),
  U('PAST', 'Talking about the past', 'A2', 12, 8, 3, 4, 6, 3, 6, true, 'B'),
  U('FUTURE', 'Future plans and goals', 'A2', 12, 8, 3, 4, 6, 3, 6, true, 'B'),
  U('OPINION', 'Opinions, likes, describing, comparing', 'A2', 20, 12, 5, 6, 8, 4, 6, false, 'B'),
  U('TRAVELP', 'Travel problems, hotel and settling in', 'B1', 16, 12, 3, 5, 6, 4, 6, false, 'C'),
  U('WORKSTUDY', 'Work and study situations', 'B1', 24, 16, 5, 6, 8, 5, 6, false, 'C'),
  U('STORY', 'Telling a story', 'B1', 18, 10, 4, 5, 8, 4, 6, false, 'C'),
  U('DISCUSS', 'Group discussion, presentation and debate', 'B1', 24, 20, 5, 6, 10, 5, 6, false, 'C'),
  U('CLARIFY', 'Handling misunderstandings and idioms', 'B1', 12, 10, 2, 4, 6, 3, 6, false, 'C'),
  U('ADVICE', 'Giving advice and instructions', 'B1', 12, 8, 3, 3, 6, 3, 6, false, 'C'),
  U('LISTENSKILL', 'Listening skills', 'A2', 12, 10, 2, 12, 6, 3, 6, false, 'C'),
  U('PRONUN', 'Pronunciation clinic', 'A2', 10, 6, 2, 4, 6, 2, 6, false, 'C'),
  U('OPENCONV', 'Open conversation, mock and final tests', 'B1', 20, 20, 0, 6, 12, 6, 6, false, 'C'),
];
export const UNIT_CODES = UNITS.map((u) => u.code);
export const unitInfo = (code) => UNITS.find((u) => u.code === code) || null;
/** Test-only profile used by the fixture mini-release (never for real content). */
export const MINI_MINIMA = { V: 6, P: 4, PT: 1, L: 2, S: 3, R: 1, X: 1 };
export const minimaFor = (code, profile) => {
  const u = unitInfo(code);
  if (!u) return null;
  if (profile === 'mini') return { V: MINI_MINIMA.V, P: MINI_MINIMA.P, PT: Math.min(u.PT, MINI_MINIMA.PT), L: MINI_MINIMA.L, S: MINI_MINIMA.S, R: MINI_MINIMA.R, X: MINI_MINIMA.X, perTier: 1 };
  return { V: u.V, P: u.P, PT: u.PT, L: u.L, S: u.S, R: u.R, X: u.X, perTier: 2 };
};
export const BANDS = ['A1', 'A2', 'B1', 'B2'];
export const PROGRAM_CODES = ['p20', 'p30', 'p45'];
export const DURATION = { p20: 20, p30: 30, p45: 45 };
/** Contract V3: the milestone days of each program and the card type each must have. */
export const MILESTONE_DAYS = {
  p20: { 5: ['cp1', 'LESSON_CHECKPOINT'], 10: ['cp2', 'LESSON_CHECKPOINT'], 15: ['cp3', 'LESSON_CHECKPOINT'], 20: ['final', 'FINAL'] },
  p30: { 6: ['cp1', 'LESSON_CHECKPOINT'], 13: ['cp2', 'LESSON_CHECKPOINT'], 17: ['lc1', 'LESSON_CHECKPOINT'], 20: ['cp3', 'LESSON_CHECKPOINT'], 28: ['repair', 'REVISION_CATCHUP'], 30: ['final', 'FINAL'] },
  p45: { 9: ['stage1', 'REVIEW_STAGE'], 18: ['stage2', 'REVIEW_STAGE'], 27: ['stage3', 'REVIEW_STAGE'], 36: ['stage4', 'REVIEW_STAGE'], 45: ['final', 'FINAL'] },
};
export const DAY_TYPES = ['LESSON', 'LESSON_CHECKPOINT', 'REVISION_CATCHUP', 'REVIEW_STAGE', 'FINAL'];
export const BLOCK_KEYS = ['warmup', 'vocab', 'speaking', 'listening', 'grammar', 'roleplay', 'wrapup', 'ext'];
