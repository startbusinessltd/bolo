// Seed logic (contract 4.8): validated JSON files -> MySQL content tables. Idempotent, versioned, checksum-guarded.
// Never touches learner tables and never changes the status of an existing row. Needs the MYSQL_* settings in the environment
// (the CLI loads --env-file first). Never prints a password.
import { canonical, sha256 } from '../../../db/canon.js';
import { loadBundle, validateBundle } from './validate.mjs';
import { PROGRAM_CODES } from './catalogue.mjs';

const STATUSES = ['draft', 'reviewed', 'published'];
const sum = (v) => sha256(canonical(v));

/** Builds every row the files would produce (no database needed). */
export function buildRows(bundle) {
  const lang = bundle.lang;
  const rows = { programs: [], units: [], days: [], rules: [], bank: [], files: {} };
  const rel = (e) => e.file;
  for (const [code, e] of bundle.programs) {
    if (!e.data || !PROGRAM_CODES.includes(code)) continue;
    const checksum = sum(e.data);
    rows.programs.push({ code, version: e.data.version, duration: e.data.durationDays, config: e.data, checksum, source: rel(e) });
  }
  for (const [code, e] of bundle.units) {
    if (!e.data) continue;
    const checksum = sum(e.data);
    rows.units.push({ code, version: e.data.version, lang, band: e.data.levelBand, title: String(e.data.title?.en || code).slice(0, 120), count: (e.data.items || []).length, content: e.data, checksum, source: rel(e) });
  }
  for (const [code, e] of bundle.days) {
    if (!e.data) continue;
    const fileSum = sum(e.data);
    rows.files[`days:${code}`] = { version: e.data.version, checksum: fileSum };
    for (const card of e.data.days || []) {
      const primary = (card.unitRefs || []).find((r) => r.role === 'primary')?.unit || null;
      rows.days.push({ program: code, version: e.data.version, lang, day: card.day, type: card.type, primary, card, checksum: sum(card), source: rel(e) });
    }
  }
  if (bundle.rules?.data) rows.rules.push({ version: bundle.rules.data.version, config: bundle.rules.data, checksum: sum(bundle.rules.data) });
  if (bundle.bank?.data) {
    const v = bundle.bank.data.version;
    rows.files.bank = { version: v, checksum: sum(bundle.bank.data) };
    for (const it of bundle.bank.data.items || []) {
      const { code, kind, skill, unit, difficulty, variantGroup, ...rest } = it;
      rows.bank.push({ code, version: v, lang, kind, skill, unit: unit || null, difficulty, group: variantGroup, payload: rest, checksum: sum(it) });
    }
  }
  return rows;
}

/** The manifest of one release: which versions and unit versions it holds, and the checksum over all their checksums. */
export function buildManifests(bundle, rows) {
  const units = {}; const parts = [];
  for (const u of rows.units) { units[u.code] = u.version; parts.push(`unit:${u.code}:${u.version}:${u.checksum}`); }
  const rules = rows.rules[0];
  const bank = rows.files.bank;
  const out = [];
  if (!rules || !bank) return out;
  for (const p of rows.programs) {
    const dayFile = rows.files[`days:${p.code}`];
    if (!dayFile) continue;
    const manifest = sha256([`program:${p.code}:${p.version}:${p.checksum}`, `days:${p.code}:${dayFile.version}:${dayFile.checksum}`, `rules:${rules.version}:${rules.checksum}`, `bank:${bank.version}:${bank.checksum}`, ...parts.sort()].join('\n'));
    out.push({ program: p.code, programVersion: p.version, daysVersion: dayFile.version, rulesVersion: rules.version, bankVersion: bank.version, units, manifest });
  }
  return out;
}

const refuse = (file, v) => `file ${file} changed but version is still ${v}: raise version`;

/**
 * options: { root, lang, status, dryRun, minima, strict, log, query, tx }  (query/tx default to the shared pool)
 * Returns { ok, refused:[msg], failures (validator), plan:{ table:{insert,skip} }, wrote:bool }.
 */
export async function seedContent(options) {
  const log = options.log || (() => {});
  const lang = options.lang || 'en';
  const status = options.status || 'draft';
  if (!STATUSES.includes(status)) throw new Error('--status must be draft, reviewed or published');
  const bundle = loadBundle(options.root, lang);
  const report = validateBundle(bundle, { minima: options.minima, strict: options.strict });
  if (!report.ok) {
    for (const f of report.failures.slice(0, 50)) log(`${f.rule}  ${f.file}  ${f.path}  ${f.msg}`);
    log(`validator: ${report.failures.length} failure(s); nothing written`);
    return { ok: false, validator: report, refused: [], plan: {}, wrote: false };
  }
  const rows = buildRows(bundle);
  const pool = options.query ? { query: options.query, tx: options.tx } : await import('../../../db/pool.js');
  const query = pool.query;

  const refused = [];
  const plan = { programs: { insert: [], skip: 0 }, units: { insert: [], skip: 0 }, days: { insert: [], skip: 0 }, rules: { insert: [], skip: 0 }, bank: { insert: [], skip: 0 }, releases: { insert: [], skip: 0 } };

  // programs, units, rules: one row per file
  for (const p of rows.programs) {
    const [[r]] = await query('SELECT checksum FROM programs WHERE code = ? AND version = ?', [p.code, p.version]);
    if (!r) plan.programs.insert.push(p); else if (r.checksum === p.checksum) plan.programs.skip++; else refused.push(refuse(p.source, p.version));
  }
  for (const u of rows.units) {
    const [[r]] = await query('SELECT checksum FROM topic_units WHERE code = ? AND version = ? AND language = ?', [u.code, u.version, u.lang]);
    if (!r) plan.units.insert.push(u); else if (r.checksum === u.checksum) plan.units.skip++; else refused.push(refuse(u.source, u.version));
  }
  for (const r0 of rows.rules) {
    const [[r]] = await query('SELECT checksum FROM adaptation_rule_sets WHERE version = ?', [r0.version]);
    if (!r) plan.rules.insert.push(r0); else if (r.checksum === r0.checksum) plan.rules.skip++; else refused.push(refuse('rules/adaptation.rules.json', r0.version));
  }
  // day cards: compared per file (every card row of a program + version + language)
  for (const code of new Set(rows.days.map((d) => d.program))) {
    const mine = rows.days.filter((d) => d.program === code);
    const v = mine[0].version;
    const [have] = await query('SELECT day_no, checksum FROM program_days WHERE program_code = ? AND days_version = ? AND language = ?', [code, v, lang]);
    if (!have.length) plan.days.insert.push(...mine);
    else if (have.length === mine.length && mine.every((d) => have.some((h) => h.day_no === d.day && h.checksum === d.checksum))) plan.days.skip += mine.length;
    else refused.push(refuse(mine[0].source, v));
  }
  if (rows.bank.length) {
    const v = rows.bank[0].version;
    const [have] = await query('SELECT code, checksum FROM assessment_items WHERE version = ? AND language = ?', [v, lang]);
    if (!have.length) plan.bank.insert.push(...rows.bank);
    else if (have.length === rows.bank.length && rows.bank.every((it) => have.some((h) => h.code === it.code && h.checksum === it.checksum))) plan.bank.skip += rows.bank.length;
    else refused.push(refuse(`bank/${lang}/assessment.items.json`, v));
  }
  const manifests = buildManifests(bundle, rows);
  const newManifests = [];
  for (const m of manifests) {
    const [[r]] = await query('SELECT id FROM content_releases WHERE language = ? AND program_code = ? AND manifest_checksum = ? LIMIT 1', [lang, m.program, m.manifest]);
    if (r) plan.releases.skip++; else newManifests.push(m);
  }
  plan.releases.insert = newManifests;

  const counts = Object.fromEntries(Object.entries(plan).map(([k, v]) => [k, { insert: v.insert.length, skip: v.skip }]));
  if (refused.length) {
    for (const m of refused) log(`REFUSED: ${m}`);
    log('nothing written');
    return { ok: false, validator: report, refused, plan: counts, wrote: false };
  }
  for (const [k, v] of Object.entries(counts)) log(`${k}: ${options.dryRun ? 'would insert' : 'insert'} ${v.insert}, unchanged ${v.skip}`);
  const total = Object.values(counts).reduce((a, v) => a + v.insert, 0);
  if (options.dryRun || total === 0) { if (!options.dryRun) log('nothing to write: everything is unchanged'); return { ok: true, validator: report, refused: [], plan: counts, wrote: false }; }

  const now = new Date();
  await pool.tx(async (t) => {
    for (const p of plan.programs.insert) await t.query('INSERT INTO programs (code, version, duration_days, config, status, checksum, source_file, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [p.code, p.version, p.duration, JSON.stringify(p.config), status, p.checksum, p.source, now, now]);
    for (const u of plan.units.insert) await t.query('INSERT INTO topic_units (code, version, language, level_band, status, title, item_count, content, checksum, source_file, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [u.code, u.version, u.lang, u.band, status, u.title, u.count, JSON.stringify(u.content), u.checksum, u.source, now, now]);
    for (const d of plan.days.insert) await t.query('INSERT INTO program_days (program_code, days_version, language, day_no, day_type, primary_unit, card, checksum, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [d.program, d.version, d.lang, d.day, d.type, d.primary, JSON.stringify(d.card), d.checksum, now]);
    for (const r of plan.rules.insert) await t.query('INSERT INTO adaptation_rule_sets (version, config, status, checksum, created_at) VALUES (?,?,?,?,?)', [r.version, JSON.stringify(r.config), status, r.checksum, now]);
    for (const it of plan.bank.insert) await t.query('INSERT INTO assessment_items (code, version, language, kind, skill, unit_code, difficulty, variant_group, status, payload, checksum, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [it.code, it.version, it.lang, it.kind, it.skill, it.unit, it.difficulty, it.group, status, JSON.stringify(it.payload), it.checksum, now]);
    const reportJson = JSON.stringify({ ok: true, at: now.toISOString(), failures: [], stats: report.stats });
    for (const m of plan.releases.insert) {
      const [[mx]] = await t.query('SELECT COALESCE(MAX(release_no), 0) AS n FROM content_releases WHERE language = ? AND program_code = ? FOR UPDATE', [lang, m.program]);
      await t.query('INSERT INTO content_releases (language, program_code, release_no, program_version, days_version, rules_version, bank_version, units, status, validator_report, manifest_checksum, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [lang, m.program, Number(mx.n) + 1, m.programVersion, m.daysVersion, m.rulesVersion, m.bankVersion, JSON.stringify(m.units), 'draft', reportJson, m.manifest, now]);
    }
  });
  log('done');
  return { ok: true, validator: report, refused: [], plan: counts, wrote: true };
}
