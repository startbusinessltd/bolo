// Shared setup for the Adaptive Learning HTTP tests that need seeded content (M4 and later). Not a test itself.
//   learningDb(): a fresh throwaway database bolo_test_* with every migration applied and the M1 mini-release fixture seeded and PUBLISHED.
//   learningServer(port, db): the real server with PROGRAMS_ON=1, AGE_GATE=1, MIN_AGE=18, the stub AI (BOLO_TEST_LLM=stub), fresh temp DATA_DIR.
//   adult(s): a new 90000xxxxx account signed in through the real OTP path and marked 18+.
import path from 'node:path';
import { APP, myEnv, migrate, newDb, q, run, setAdult, signIn, startServer } from './_v19-lib.mjs';

export const FIXTURE = path.join(APP, 'qa', 'fixtures', 'v19', 'mini-release');
export const AGE18 = { AGE_GATE: '1', MIN_AGE: '18' };

/** Fresh DB + migrations + seeded mini release (all three paths, status published). Returns the database name. */
export async function learningDb() {
  const db = await newDb();
  const m = migrate(db);
  if (m.code !== 0) throw new Error(`migrate failed: ${m.out.slice(-300)}`);
  const s = run('server/learning/tools/seed-content.mjs', ['--root', FIXTURE, '--minima', 'mini', '--status', 'published'], myEnv(db));
  if (s.code !== 0) throw new Error(`seed failed: ${s.out.slice(-500)}`);
  await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
  return db;
}
// tests walk many course days within one real day, so the daily AI allowances are raised (a test of a limit passes its own value in env)
const ROOMY = { DAILY_CHAT: '100000', DAILY_STT: '100000', DAILY_TTS: '100000', DAILY_OTHER: '100000', DAILY_LESSON: '100000' };
export const learningServer = (port, db, env = {}) => startServer(port, { ...myEnv(db), PROGRAMS_ON: '1', ...AGE18, BOLO_TEST_LLM: 'stub', ...ROOMY, ...env });
/** A new adult test account: { mobile, token }. */
export async function adult(s) { const u = await signIn(s); const r = await setAdult(s, u); if (r.status !== 200) throw new Error(`age failed ${r.status}`); return u; }
