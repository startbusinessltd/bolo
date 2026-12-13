// Try the camera on this computer: real Cloudflare (keys from app/.env), a throwaway bolo_test_* database, temporary data.
//   node qa/camera-local.mjs --env-file <MySQL test settings>      then open http://127.0.0.1:8941 ; Ctrl+C stops it
// Every photo you scan is sent to Cloudflare and uses a little of the allowance. Word explanations, grammar check and Tutor also need GROQ_API_KEY.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { APP, connectAdmin, dropAll, migrate, myEnv, newDb, q, run, startServer, stopAll } from './_v19-lib.mjs';

const API = 8940; const WEB = 8941;
const why = await connectAdmin();
if (why) { console.log('No MySQL:', why); process.exit(1); }
const db = await newDb();
const m = migrate(db);
if (m.code !== 0) { console.log('Database setup failed', m.out.slice(-300)); await dropAll(); process.exit(1); }
// the 20 / 30 / 45 day courses: put the draft course content into this throwaway database as published (never do this on a live one)
run('server/learning/tools/seed-content.mjs', ['--status', 'published'], myEnv(db));
await q(db, "UPDATE DB.content_releases SET status = 'published', published_at = NOW(3)");
const s = await startServer(API, { ...myEnv(db), VISION_ON: '1', PROGRAMS_ON: '1', LEARNER_ON: '1', LEVELS_ON: '1', VISION_PROVIDER: 'cloudflare', AGE_GATE: '1', MIN_AGE: '18' });
if (s.exited) { console.log('Server did not start', s.log().slice(-400)); await dropAll(); process.exit(1); }
const web = spawn(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(WEB), '--strictPort'], { cwd: APP, env: { ...process.env, BOLO_API_TARGET: s.base }, stdio: 'ignore' });
console.log(`Ready: open http://127.0.0.1:${WEB}  (sign in with 9000000001; the code fills in by itself). Ctrl+C to stop.`);
const stop = async () => { web.kill(); await stopAll(); await dropAll(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
