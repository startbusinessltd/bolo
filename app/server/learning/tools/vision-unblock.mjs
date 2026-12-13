// Lifts a camera pause after a person at Bolo has decided. Run from app/:  node server/learning/tools/vision-unblock.mjs <10-digit mobile>
// Deletes that account's rows in vision_blocks. Uses the same MySQL settings as the server (.env or the environment).
import 'dotenv/config';
import { closePool, query } from '../../db/pool.js';

const mobile = String(process.argv[2] ?? '').trim();
if (!/^\d{10}$/.test(mobile)) { console.error('Give the 10-digit mobile number of the account.'); process.exit(1); }
const [r] = await query('DELETE FROM vision_blocks WHERE mobile = ?', [mobile]);
console.log(`Removed ${r.affectedRows} block record(s). The camera is open again for this account.`);
await closePool();
