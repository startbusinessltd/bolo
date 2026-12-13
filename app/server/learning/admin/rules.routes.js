// Admin: rule overrides (contract 8.4, G8, D-28). The admin may change only the numbers in ADMIN_EDITABLE (and the numeric targets of a path,
// "p30:targets.checkpoint.speaking"), each inside its range, whole numbers where the default is a whole number. Every change and every reset writes
// learning_admin_audit with before and after (no mobile number). The planner reads the merged rules (getRules), so the next planned day uses the new number.
//   GET    /api/admin/learning/rules
//   PUT    /api/admin/learning/rules          { key, value }          (POST with the same body also works: the admin page only sends GET and POST)
//   DELETE /api/admin/learning/rules/:key     reset to the file value (POST /api/admin/learning/rules/reset { key } does the same)
//   GET    /api/admin/learning/audit          the latest 200 audit rows
import { all, query } from '../repo/db.js';
import { ADMIN_EDITABLE, applyOverrides, checkOverride, forgetFiles, getRules, loadFiles } from '../rules.js';
import { RULE_RANGES } from '../tools/lib/rules-schema.mjs';
import { validateBundle } from '../tools/lib/validate.mjs';
import { now } from '../clock.js';
import { HttpError, wrap } from '../programs/common.js';
import { audit, isoOrNull } from './common.js';

const at = (obj, dotted) => dotted.split('.').reduce((a, k) => (a !== null && typeof a === 'object' ? a[k] : undefined), obj);
const place = (key, files) => { const m = /^(p\d\d):(.*)$/.exec(key); return m ? { root: files.programs[m[1]], path: m[2] } : { root: files.rules, path: key }; };

/** { ok } or { ok:false, error, detail } for one change: editable, in range, a real key, whole number where the default is whole, and the rules file still passes V16 with it. */
export function checkChange(key, value, overrides) {
  const c = checkOverride(key, value);
  if (!c.ok) return { ok: false, error: c.error };
  const files = loadFiles();
  const { root, path } = place(key, files);
  const def = root ? at(root, path) : undefined;
  if (typeof def !== 'number') return { ok: false, error: 'NOT_EDITABLE' };
  if (Number.isInteger(def) && !Number.isInteger(value)) return { ok: false, error: 'BAD_VALUE', detail: 'whole number needed' };
  const next = applyOverrides(files, [...overrides.filter((o) => o.rule_key !== key), { rule_key: key, value }]);
  const bundle = { root: 'db', lang: 'en', programs: new Map(), rules: { kind: 'rules', file: 'rules/adaptation.rules.json', data: next.rules, dups: [], error: '', name: 'adaptation.rules' }, banned: null, units: new Map(), days: new Map(), bank: null };
  const r = validateBundle(bundle, { only: ['rules'] });
  if (!r.ok) return { ok: false, error: 'BAD_VALUE', detail: r.failures[0]?.msg || 'the rules would not be valid' };
  return { ok: true, def };
}

export function mount(router, deps) {
  const { adminGate, learningAdminOn } = deps;
  const base = [adminGate, learningAdminOn];
  const current = async () => (await all('SELECT rule_key, value, updated_at, updated_by FROM rule_overrides ORDER BY rule_key')).map((r) => ({ rule_key: r.rule_key, value: typeof r.value === 'string' ? JSON.parse(r.value) : r.value, updated_at: r.updated_at, updated_by: r.updated_by }));

  router.get('/learning/rules', ...base, wrap(async (_req, res) => {
    const merged = await getRules({ fresh: true });
    const files = loadFiles();
    const over = await current();
    res.json({
      overrides: over.map((o) => ({ key: o.rule_key, value: o.value, updatedAt: isoOrNull(o.updated_at), by: o.updated_by })),
      editable: ADMIN_EDITABLE.map((k) => ({ key: k, min: RULE_RANGES[k][0], max: RULE_RANGES[k][1], value: at(merged.rules, k), default: at(files.rules, k), overridden: over.some((o) => o.rule_key === k) })),
      targets: Object.fromEntries(Object.entries(merged.programs).map(([p, cfg]) => [p, cfg.targets || {}])),
      rules: merged.rules, overridesActive: merged.overrides,
    });
  }));

  const put = wrap(async (req, res) => {
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (typeof b.key !== 'string' || b.key.length > 80 || !('value' in b)) throw new HttpError(400, 'BAD_INPUT');
    const over = await current();
    const c = checkChange(b.key, b.value, over);
    if (!c.ok) throw new HttpError(400, c.error, c.detail ? { message: c.detail } : {});
    const merged = await getRules({ fresh: true });
    const { root, path } = place(b.key, { rules: merged.rules, programs: merged.programs });
    const before = at(root, path);
    await query('INSERT INTO rule_overrides (rule_key, value, updated_at, updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)', [b.key, JSON.stringify(b.value), new Date(now()), 'admin']);
    forgetFiles();
    await audit('admin', 'rule_override', b.key, { before, after: b.value, default: c.def });
    res.json({ ok: true, key: b.key, before, value: b.value, default: c.def });
  });
  router.put('/learning/rules', ...base, put);
  router.post('/learning/rules', ...base, put);

  const reset = async (key, res) => {
    if (typeof key !== 'string' || !key || key.length > 80) throw new HttpError(400, 'BAD_INPUT');
    const [rows] = await query('SELECT value FROM rule_overrides WHERE rule_key = ?', [key]);
    if (!rows.length) throw new HttpError(404, 'NO_OVERRIDE');
    const before = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
    await query('DELETE FROM rule_overrides WHERE rule_key = ?', [key]);
    forgetFiles();
    const files = loadFiles();
    const { root, path } = place(key, files);
    await audit('admin', 'rule_reset', key, { before, after: at(root, path) });
    res.json({ ok: true, key, value: at(root, path) });
  };
  router.delete('/learning/rules/:key', ...base, wrap(async (req, res) => reset(req.params.key, res)));
  router.post('/learning/rules/reset', ...base, wrap(async (req, res) => reset(req.body?.key, res)));

  router.get('/learning/audit', ...base, wrap(async (_req, res) => {
    const rows = await all('SELECT id, at, actor, action, target, detail FROM learning_admin_audit ORDER BY id DESC LIMIT 200');
    res.json({ audit: rows.map((r) => ({ id: Number(r.id), at: isoOrNull(r.at), actor: r.actor, action: r.action, target: r.target, detail: typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail })) });
  }));
}
