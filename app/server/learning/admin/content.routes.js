// Admin: overview, content list, content preview, validator run on the stored rows (contract 8.4, 8.9).
//   GET  /api/admin/learning/overview
//   GET  /api/admin/learning/content
//   GET  /api/admin/learning/content/:kind/:code?version=&lang=     kind = program | unit | days | rules | bank (code is ignored for rules and bank)
//   POST /api/admin/learning/content/validate                       { lang?, program?, releaseId? } -> { ok, failures:[{rule,file,path,msg}], results }
// The validator is the same one the seed script uses (tools/lib/validate.mjs), run over a bundle built from the DB rows of the release(s).
// A run is stored in content_releases.validator_report of each release it covered. Publishing needs a stored passing report (releases.routes.js).
import fs from 'node:fs';
import path from 'node:path';
import { all, fromJson, one, query } from '../repo/db.js';
import { CONTENT_DIR } from '../rules.js';
import { featuresBody } from '../gate.js';
import { testMode } from '../config.js';
import { validateBundle } from '../tools/lib/validate.mjs';
import { parseStrict } from '../tools/lib/jsonscan.mjs';
import { now } from '../clock.js';
import { istDay } from '../clock.js';
import { HttpError, idOf, wrap, knownLang, PROGRAMS } from '../programs/common.js';
import { audit, isoOrNull } from './common.js';
import { runRetention } from '../learner/jobs.js';

const KINDS = ['program', 'unit', 'days', 'rules', 'bank'];

const entry = (kind, file, data, name) => ({ kind, file, data, dups: [], error: '', name });
const readBanned = () => {
  const f = path.join(CONTENT_DIR, 'banned-phrases.json');
  try { return entry('banned', 'banned-phrases.json', parseStrict(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')).value, 'banned-phrases'); } catch { return null; }
};

/** A validator bundle made of the stored rows of the given releases (one per program). Returns { bundle, missing:[what]} . */
export async function bundleFromReleases(releases, lang) {
  const b = { root: 'db', lang, programs: new Map(), rules: null, banned: readBanned(), units: new Map(), days: new Map(), bank: null };
  const missing = [];
  for (const r of releases) {
    const prog = await one('SELECT config FROM programs WHERE code = ? AND version = ?', [r.program_code, r.program_version]);
    if (!prog) missing.push(`program ${r.program_code} v${r.program_version}`); else b.programs.set(r.program_code, entry('program', `programs/${r.program_code}.json`, fromJson(prog.config), r.program_code));
    const cards = await all('SELECT card FROM program_days WHERE program_code = ? AND days_version = ? AND language = ? ORDER BY day_no', [r.program_code, r.days_version, lang]);
    if (!cards.length) missing.push(`days ${r.program_code} v${r.days_version}`);
    else b.days.set(r.program_code, entry('days', `days/${lang}/${r.program_code}.days.json`, { schema: 'bolo.days/1', version: r.days_version, lang, program: r.program_code, days: cards.map((c) => fromJson(c.card)) }, r.program_code));
    const units = fromJson(r.units) || {};
    for (const [code, version] of Object.entries(units)) {
      const u = await one('SELECT content FROM topic_units WHERE code = ? AND version = ? AND language = ?', [code, version, lang]);
      if (!u) missing.push(`unit ${code} v${version}`);
      else if (!b.units.has(code) || (b.units.get(code).data?.version || 0) < version) b.units.set(code, entry('unit', `units/${lang}/${code}.json`, fromJson(u.content), code));
    }
    if (!b.rules) {
      const rs = await one('SELECT config FROM adaptation_rule_sets WHERE version = ?', [r.rules_version]);
      if (!rs) missing.push(`rules v${r.rules_version}`); else b.rules = entry('rules', 'rules/adaptation.rules.json', fromJson(rs.config), 'adaptation.rules');
    }
    if (!b.bank) {
      const items = await all("SELECT code, kind, skill, unit_code, difficulty, variant_group, payload FROM assessment_items WHERE version = ? AND language = ? AND status <> 'retired' ORDER BY code", [r.bank_version, lang]);
      if (!items.length) missing.push(`bank v${r.bank_version}`);
      else b.bank = entry('bank', `bank/${lang}/assessment.items.json`, { schema: 'bolo.bank/1', version: r.bank_version, lang, items: items.map((i) => ({ code: i.code, kind: i.kind, skill: i.skill, ...(i.unit_code ? { unit: i.unit_code } : {}), difficulty: i.difficulty, variantGroup: i.variant_group, ...fromJson(i.payload) })) }, 'assessment.items');
    }
  }
  return { bundle: b, missing };
}

export function mount(router, deps) {
  const { adminGate, learningAdminOn } = deps;
  const base = [adminGate, learningAdminOn];

  // the daily retention job, on demand (the same function the daily timer runs): counts only
  router.post('/learning/jobs/retention', ...base, wrap(async (_req, res) => {
    const r = await runRetention();
    await audit('admin', 'retention_run', 'retention', r);
    res.json({ ok: true, ...r });
  }));

  router.get('/learning/overview', ...base, wrap(async (_req, res) => {
    const [enr] = await query('SELECT program_code AS program, status, COUNT(*) AS n FROM enrollments GROUP BY program_code, status ORDER BY program_code, status');
    const today = istDay();
    const [[act]] = await query("SELECT COUNT(DISTINCT e.mobile) AS n FROM enrollment_days d JOIN enrollments e ON e.id = d.enrollment_id WHERE DATE(DATE_ADD(COALESCE(d.completed_at, d.started_at), INTERVAL 330 MINUTE)) = ?", [today]);
    const [rel] = await query("SELECT language, program_code AS program, SUM(status = 'published') AS published, SUM(status = 'reviewed') AS reviewed, SUM(status = 'draft') AS draft, SUM(status = 'retired') AS retired, MAX(CASE WHEN status = 'published' THEN release_no END) AS publishedNo FROM content_releases GROUP BY language, program_code ORDER BY language, program_code");
    const total = enr.reduce((a, r) => a + Number(r.n), 0);
    const completed = enr.filter((r) => r.status === 'completed').reduce((a, r) => a + Number(r.n), 0);
    res.json({
      enrollments: enr.map((r) => ({ program: r.program, status: r.status, count: Number(r.n) })), enrollmentsTotal: total, activeToday: Number(act.n),
      completionShare: total ? Math.round((completed / total) * 1000) / 10 : null, today,
      releases: rel.map((r) => ({ language: r.language, program: r.program, published: Number(r.published), reviewed: Number(r.reviewed), draft: Number(r.draft), retired: Number(r.retired), publishedNo: r.publishedNo === null ? null : Number(r.publishedNo) })),
      switches: featuresBody(),
    });
  }));

  router.get('/learning/content', ...base, wrap(async (_req, res) => {
    const [programs] = await query('SELECT code, version, duration_days, status, checksum, source_file, created_at FROM programs ORDER BY code, version');
    const [units] = await query('SELECT code, version, language, level_band, status, item_count, checksum, source_file FROM topic_units ORDER BY language, code, version');
    const [days] = await query('SELECT program_code, days_version, language, COUNT(*) AS n, MIN(checksum) AS first FROM program_days GROUP BY program_code, days_version, language ORDER BY program_code, days_version');
    const [bank] = await query('SELECT version, language, COUNT(*) AS n, SUM(status = \'retired\') AS retired FROM assessment_items GROUP BY version, language ORDER BY version');
    const [rules] = await query('SELECT version, status, checksum, created_at FROM adaptation_rule_sets ORDER BY version');
    const [releases] = await query('SELECT id, language, program_code, release_no, program_version, days_version, rules_version, bank_version, status, manifest_checksum, created_at, reviewed_at, published_at, JSON_EXTRACT(validator_report, \'$.ok\') AS report_ok FROM content_releases ORDER BY language, program_code, release_no');
    res.json({
      programs: programs.map((p) => ({ code: p.code, version: p.version, durationDays: p.duration_days, status: p.status, checksum: p.checksum, sourceFile: p.source_file })),
      units: units.map((u) => ({ code: u.code, version: u.version, language: u.language, levelBand: u.level_band, status: u.status, items: u.item_count, checksum: u.checksum, sourceFile: u.source_file })),
      days: days.map((d) => ({ program: d.program_code, version: d.days_version, language: d.language, cards: Number(d.n) })),
      bank: bank.map((b) => ({ version: b.version, language: b.language, items: Number(b.n), retired: Number(b.retired) })),
      rules: rules.map((r) => ({ version: r.version, status: r.status, checksum: r.checksum })),
      releases: releases.map((r) => ({ id: r.id, language: r.language, program: r.program_code, releaseNo: r.release_no, programVersion: r.program_version, daysVersion: r.days_version, rulesVersion: r.rules_version, bankVersion: r.bank_version, status: r.status, checksum: r.manifest_checksum, reportOk: r.report_ok === null || r.report_ok === undefined ? null : (r.report_ok === true || r.report_ok === 1 || r.report_ok === 'true'), createdAt: isoOrNull(r.created_at), publishedAt: isoOrNull(r.published_at) })),
    });
  }));

  router.get('/learning/content/:kind/:code', ...base, wrap(async (req, res) => {
    const kind = String(req.params.kind);
    if (!KINDS.includes(kind)) throw new HttpError(404, 'NOT_FOUND');
    const code = String(req.params.code);
    const lang = typeof req.query.lang === 'string' ? req.query.lang : 'en';
    if (!knownLang(lang) || !/^[A-Za-z0-9_.-]{1,40}$/.test(code)) throw new HttpError(400, 'BAD_INPUT');
    const v = req.query.version === undefined ? null : idOf(req.query.version);
    if (req.query.version !== undefined && !v) throw new HttpError(400, 'BAD_INPUT');
    let row = null;
    if (kind === 'program') row = await one(`SELECT config AS content, version FROM programs WHERE code = ? ${v ? 'AND version = ?' : ''} ORDER BY version DESC LIMIT 1`, v ? [code, v] : [code]);
    else if (kind === 'unit') row = await one(`SELECT content, version FROM topic_units WHERE code = ? AND language = ? ${v ? 'AND version = ?' : ''} ORDER BY version DESC LIMIT 1`, v ? [code, lang, v] : [code, lang]);
    else if (kind === 'rules') row = await one(`SELECT config AS content, version FROM adaptation_rule_sets ${v ? 'WHERE version = ?' : ''} ORDER BY version DESC LIMIT 1`, v ? [v] : []);
    else if (kind === 'days') {
      const dv = v || (await one('SELECT MAX(days_version) AS v FROM program_days WHERE program_code = ? AND language = ?', [code, lang]))?.v;
      const cards = dv ? await all('SELECT card FROM program_days WHERE program_code = ? AND days_version = ? AND language = ? ORDER BY day_no', [code, dv, lang]) : [];
      if (cards.length) row = { version: dv, content: { schema: 'bolo.days/1', version: dv, lang, program: code, days: cards.map((c) => fromJson(c.card)) } };
    } else {
      const bv = v || (await one('SELECT MAX(version) AS v FROM assessment_items WHERE language = ?', [lang]))?.v;
      const items = bv ? await all('SELECT code, kind, skill, unit_code, difficulty, variant_group, status, payload FROM assessment_items WHERE version = ? AND language = ? ORDER BY code', [bv, lang]) : [];
      if (items.length) row = { version: bv, content: { schema: 'bolo.bank/1', version: bv, lang, items: items.map((i) => ({ code: i.code, kind: i.kind, skill: i.skill, unit: i.unit_code, difficulty: i.difficulty, variantGroup: i.variant_group, status: i.status, ...fromJson(i.payload) })) } };
    }
    if (!row) throw new HttpError(404, 'NOT_FOUND');
    res.json({ kind, code, version: row.version, content: fromJson(row.content) });
  }));

  router.post('/learning/content/validate', ...base, wrap(async (req, res) => {
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const lang = b.lang === undefined ? 'en' : b.lang;
    if (!knownLang(lang)) throw new HttpError(400, 'BAD_INPUT');
    if (b.program !== undefined && !PROGRAMS.includes(b.program)) throw new HttpError(400, 'BAD_INPUT');
    if (b.releaseId !== undefined && !idOf(b.releaseId)) throw new HttpError(400, 'BAD_INPUT');
    let releases;
    if (b.releaseId !== undefined) releases = await all('SELECT * FROM content_releases WHERE id = ? AND language = ?', [b.releaseId, lang]);
    else {
      releases = [];
      for (const p of b.program ? [b.program] : PROGRAMS) {
        const r = await one("SELECT * FROM content_releases WHERE language = ? AND program_code = ? AND status <> 'retired' ORDER BY release_no DESC LIMIT 1", [lang, p]);
        if (r) releases.push(r);
      }
    }
    if (!releases.length) throw new HttpError(404, 'NO_RELEASE');
    const { bundle, missing } = await bundleFromReleases(releases, lang);
    const minima = b.minima === 'mini' && testMode() ? 'mini' : 'contract';
    const r = validateBundle(bundle, { minima, publish: true });
    const failures = [...missing.map((m) => ({ rule: 'V1', file: 'db', path: '$', msg: `stored row missing: ${m}` })), ...r.failures];
    const ok = failures.length === 0;
    const report = { ok, at: new Date(now()).toISOString(), failureCount: failures.length, failures: failures.slice(0, 50), stats: r.stats, minima };
    for (const rel of releases) await query('UPDATE content_releases SET validator_report = ? WHERE id = ?', [JSON.stringify(report), rel.id]);
    res.json({ ok, failures: failures.slice(0, 300), count: failures.length, results: releases.map((x) => ({ releaseId: x.id, program: x.program_code, ok })), stats: r.stats });
  }));
}
