// The content validator (contract 4.5, rules V1..V20). Pure over files: it reads a content folder (or a ready bundle) and
// returns { ok, failures:[{rule,file,path,msg}], stats }. Used by validate-content.mjs, seed-content.mjs and (later) the admin route.
import fs from 'node:fs';
import path from 'node:path';
import { parseStrict } from './jsonscan.mjs';
import { BANDS, BLOCK_KEYS, DAY_TYPES, DURATION, MILESTONE_DAYS, PROGRAM_CODES, UNIT_CODES, minimaFor, UNITS } from './catalogue.mjs';
import { RULE_RANGES, RULE_REQUIRED_OTHER } from './rules-schema.mjs';

const TOP = {
  unit: { schema: 'bolo.unit/1', keys: ['schema', 'version', 'lang', 'code', 'status', 'levelBand', 'title', 'canDo', 'sets', 'items', 'patterns', 'listening', 'speaking', 'roleplays', 'exercises', 'minimalPairs'] },
  program: { schema: 'bolo.program/1', keys: ['schema', 'version', 'code', 'durationDays', 'label', 'badge', 'goalText', 'dailyMinutes', 'phases', 'blocks', 'extension', 'requiredBlocks', 'newItemsCap', 'exposureExtra', 'revision', 'targets', 'gating', 'milestones', 'weeklyReviewDays', 'catchup', 'finalUnlock', 'maxDaysPerIstDay'] },
  days: { schema: 'bolo.days/1', keys: ['schema', 'version', 'lang', 'program', 'days'] },
  rules: { schema: 'bolo.rules/1', keys: ['schema', 'version', 'scoring', 'rules', 'errorPatterns', 'recommend', 'placement', 'credit', 'catchup', 'gates', 'assessment', 'planner', 'retention', 'intelligence'] },
  bank: { schema: 'bolo.bank/1', keys: ['schema', 'version', 'lang', 'items'] },
  banned: { schema: 'bolo.banned/1', keys: ['schema', 'version', 'deny', 'allow', 'allowedRepeats'] },
};
const KINDS = ['mcq_meaning', 'gap_fill', 'order_words', 'listen_pick', 'say_it', 'match_pairs'];
const TIERS = ['support', 'core', 'stretch'];
const SKILLS = ['vocabulary', 'grammar', 'listening', 'pronunciation'];
const BANK_KINDS = { listen_mcq: 'listening', vocab_mcq: 'vocabulary', grammar_gap: 'grammar', read_aloud: 'pronunciation', speak_open: 'speaking' };
const NINE = ['title', 'objective', 'vocabPhrases', 'speaking', 'listening', 'grammar', 'roleplay', 'homework', 'expectedOutcome'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;
const en = (t) => (isObj(t) && isStr(t.en) ? t.en : isStr(t) ? t : '');
const get = (o, p) => p.split('.').reduce((a, k) => (a !== undefined && a !== null ? a[k] : undefined), o);

/** Reads a content folder into a bundle. Never throws; a file that cannot be read becomes a V1 failure when validated. */
export function loadBundle(root, lang = 'en') {
  const b = { root, lang, programs: new Map(), rules: null, banned: null, units: new Map(), days: new Map(), bank: null };
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  const read = (p, kind) => {
    const e = { kind, file: rel(p), data: null, dups: [], error: '' };
    try { const r = parseStrict(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); e.data = r.value; e.dups = r.duplicates; } catch (err) { e.error = err.message; }
    return e;
  };
  const ls = (d) => { try { return fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort(); } catch { return []; } };
  for (const f of ls(path.join(root, 'programs'))) { const e = read(path.join(root, 'programs', f), 'program'); e.name = f.replace(/\.json$/, ''); b.programs.set(e.name, e); }
  if (fs.existsSync(path.join(root, 'rules', 'adaptation.rules.json'))) b.rules = read(path.join(root, 'rules', 'adaptation.rules.json'), 'rules');
  if (fs.existsSync(path.join(root, 'banned-phrases.json'))) b.banned = read(path.join(root, 'banned-phrases.json'), 'banned');
  for (const f of ls(path.join(root, 'units', lang))) { const e = read(path.join(root, 'units', lang, f), 'unit'); e.name = f.replace(/\.json$/, ''); b.units.set(e.name, e); }
  for (const f of ls(path.join(root, 'days', lang))) { const e = read(path.join(root, 'days', lang, f), 'days'); e.name = f.replace(/\.days\.json$/, ''); b.days.set(e.name, e); }
  const bankFile = path.join(root, 'bank', lang, 'assessment.items.json');
  if (fs.existsSync(bankFile)) b.bank = read(bankFile, 'bank');
  return b;
}

/**
 * options: { minima: 'contract' | 'mini', strict: bool (all 25 units, 3 days files, bank, rules, banned required),
 *            only: subset of programs|rules|units|days|bank, publish: bool (V20 on every unit) }
 */
export function validateBundle(b, options = {}) {
  const minima = options.minima || 'contract';
  const only = options.only && options.only.length ? new Set(options.only) : null;
  const want = (x) => !only || only.has(x);
  const failures = [];
  const fail = (rule, file, p, msg) => failures.push({ rule, file, path: p, msg });
  const stats = { units: b.units.size, days: b.days.size, programs: b.programs.size, bankItems: 0, avgNew: {} };

  // ---------------------------------------------------------------- V1 files, schema, version, lang, unknown keys, duplicate keys
  const entries = [...b.programs.values(), ...(b.rules ? [b.rules] : []), ...(b.banned ? [b.banned] : []), ...b.units.values(), ...b.days.values(), ...(b.bank ? [b.bank] : [])];
  const ok = new Set();
  for (const e of entries) {
    const spec = TOP[e.kind];
    if (e.error) { fail('V1', e.file, '$', `does not parse: ${e.error}`); continue; }
    for (const d of e.dups) fail('V1', e.file, d, 'duplicate JSON key');
    const d = e.data;
    if (!isObj(d)) { fail('V1', e.file, '$', 'top level is not an object'); continue; }
    let fine = true;
    if (d.schema !== spec.schema) { fail('V1', e.file, '$.schema', `must be "${spec.schema}"`); fine = false; }
    if (!Number.isInteger(d.version) || d.version < 1) { fail('V1', e.file, '$.version', 'must be an integer >= 1'); fine = false; }
    if (['unit', 'days', 'bank'].includes(e.kind) && d.lang !== b.lang) { fail('V1', e.file, '$.lang', `must be "${b.lang}"`); fine = false; }
    for (const k of Object.keys(d)) if (!spec.keys.includes(k)) { fail('V1', e.file, `$.${k}`, 'unknown top-level key'); fine = false; }
    if ((e.kind === 'unit' || e.kind === 'program') && d.code !== e.name) { fail('V1', e.file, '$.code', `must equal the file name "${e.name}"`); fine = false; }
    if (e.kind === 'days' && d.program !== e.name) { fail('V1', e.file, '$.program', `must equal "${e.name}"`); fine = false; }
    if (fine) ok.add(e);
  }
  const good = (e) => !!e && ok.has(e);

  if (options.strict) {
    for (const c of PROGRAM_CODES) if (!good(b.programs.get(c))) fail('V1', `programs/${c}.json`, '$', 'file missing');
    for (const c of PROGRAM_CODES) if (!good(b.days.get(c))) fail('V2', `days/${b.lang}/${c}.days.json`, '$', 'file missing');
    for (const c of UNIT_CODES) if (!good(b.units.get(c))) fail('V17', `units/${b.lang}/${c}.json`, '$', 'unit file missing');
    if (!good(b.rules)) fail('V16', 'rules/adaptation.rules.json', '$', 'file missing');
    if (!good(b.bank)) fail('V15', `bank/${b.lang}/assessment.items.json`, '$', 'file missing');
    if (!good(b.banned)) fail('V12', 'banned-phrases.json', '$', 'file missing');
  }
  const rulesData = good(b.rules) ? b.rules.data : null;

  // ---------------------------------------------------------------- V12 banned phrases and V19 characters (every string of every file)
  const bannedData = good(b.banned) ? b.banned.data : null;
  const deny = []; const allow = [];
  if (bannedData) {
    for (const s of Array.isArray(bannedData.deny) ? bannedData.deny : []) { try { deny.push(new RegExp(s, 'i')); } catch { fail('V12', b.banned.file, '$.deny', `bad regular expression ${s}`); } }
    for (const s of Array.isArray(bannedData.allow) ? bannedData.allow : []) { try { allow.push(new RegExp(s, 'i')); } catch { fail('V12', b.banned.file, '$.allow', `bad regular expression ${s}`); } }
  }
  const walkStrings = function* (v, p) {
    if (isStr(v)) yield [p, v];
    else if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield* walkStrings(v[i], `${p}[${i}]`);
    else if (isObj(v)) for (const k of Object.keys(v)) yield* walkStrings(v[k], `${p}.${k}`);
  };
  const scanBanned = (text) => {
    const hits = [];
    for (const sentence of text.split(/(?<=[.!?\n])\s+/)) for (const re of deny) if (re.test(sentence) && !allow.some((a) => a.test(sentence))) hits.push(sentence);
    return hits;
  };
  for (const e of entries) {
    if (!good(e) || e.kind === 'banned') continue;
    for (const [p, s] of walkStrings(e.data, '$')) {
      if (s !== s.normalize('NFC')) fail('V19', e.file, p, 'text is not Unicode NFC');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) fail('V19', e.file, p, 'control character in text');
      if (s.includes('|||')) fail('V19', e.file, p, 'contains |||');
      if (['unit', 'days', 'bank'].includes(e.kind) && /<\/?[a-z][^>]*>/i.test(s)) fail('V19', e.file, p, 'looks like HTML');
      if (deny.length && !p.endsWith('.schema')) for (const h of scanBanned(s)) fail('V12', e.file, p, `banned phrase in: "${h.slice(0, 120)}"`);
    }
  }

  // ---------------------------------------------------------------- V16 rules file
  if (want('rules') && rulesData) {
    const f = b.rules.file;
    for (const [k, [lo, hi]] of Object.entries(RULE_RANGES)) {
      const v = get(rulesData, k);
      if (v === undefined) fail('V16', f, `$.${k}`, 'missing');
      else if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) fail('V16', f, `$.${k}`, `must be a number from ${lo} to ${hi} (is ${JSON.stringify(v)})`);
    }
    for (const k of RULE_REQUIRED_OTHER) if (get(rulesData, k) === undefined) fail('V16', f, `$.${k}`, 'missing');
    for (let i = 1; i <= 10; i++) if (!isObj(get(rulesData, `rules.R${i}`))) fail('V16', f, `$.rules.R${i}`, 'rule missing');
    const rs = rulesData.rules || {};
    if (isObj(rs.R3) && rs.R3.masteryMin >= rs.R3.masteryMax) fail('V16', f, '$.rules.R3', 'masteryMin must be below masteryMax');
    if (isObj(rs.R2) && isObj(rs.R3) && rs.R2.masteryBelow > rs.R3.masteryMin) fail('V16', f, '$.rules.R2.masteryBelow', 'must not be above R3.masteryMin');
    if (isObj(rs.R3) && isObj(rs.R4) && rs.R3.masteryMax > rs.R4.masteryAbove) fail('V16', f, '$.rules.R4.masteryAbove', 'must not be below R3.masteryMax');
    if (Array.isArray(rs.R2?.repeatAfterDays) && (rs.R2.repeatAfterDays.length !== 2 || !rs.R2.repeatAfterDays.every((n) => Number.isInteger(n) && n >= 1 && n <= 30))) fail('V16', f, '$.rules.R2.repeatAfterDays', 'must be two whole days from 1 to 30');
    const sumW = (o) => Object.values(o || {}).reduce((a, n) => a + (typeof n === 'number' ? n : 0), 0);
    const w = rulesData.scoring?.overallWeights; if (w && Math.abs(sumW(w) - 1) > 0.001) fail('V16', f, '$.scoring.overallWeights', 'weights must add up to 1');
    for (const k of ['fluency.w', 'speaking.w', 'communication.w', 'mastery.w']) { const o = get(rulesData.scoring || {}, k); if (o && Math.abs(sumW(o) - 1) > 0.001) fail('V16', f, `$.scoring.${k}`, 'weights must add up to 1'); }
    const bands = rulesData.scoring?.bands;
    if (Array.isArray(bands)) {
      let prev = -1;
      for (const [i, x] of bands.entries()) { if (!isObj(x) || !Number.isInteger(x.max) || !BANDS.concat(['C1', 'C2']).includes(x.band) || x.max <= prev) fail('V16', f, `$.scoring.bands[${i}]`, 'bands must be ordered {max, band} entries'); else prev = x.max; }
      if (!bands.length || bands[bands.length - 1].max !== 100) fail('V16', f, '$.scoring.bands', 'the last band must end at 100');
    }
    const ep = rulesData.errorPatterns;
    if (isObj(ep)) for (const [k, v] of Object.entries(ep)) if (!/^(gram|sound)\.[a-z_]+$/.test(k) || !isObj(v) || !['grammar', 'sound'].includes(v.kind)) fail('V16', f, `$.errorPatterns.${k}`, 'key must be gram.x or sound.x with kind grammar or sound');
    if (isObj(rs.R6?.sound_map)) for (const [k, v] of Object.entries(rs.R6.sound_map)) if (!Array.isArray(v) || !v.length || !v.every(isStr)) fail('V16', f, `$.rules.R6.sound_map.${k}`, 'must be a non-empty list of words');
    if (isObj(rulesData.credit?.byProgram)) for (const c of PROGRAM_CODES) if (rulesData.credit.byProgram[c] === undefined) fail('V16', f, `$.credit.byProgram.${c}`, 'missing');
  }
  const errorKeys = new Set(rulesData && isObj(rulesData.errorPatterns) ? Object.keys(rulesData.errorPatterns) : []);

  // ---------------------------------------------------------------- programs: V1/V2 numbers, V3, V8 caps, V9, V10, V11
  const prog = (c) => (good(b.programs.get(c)) ? b.programs.get(c).data : null);
  if (want('programs')) {
    for (const [name, e] of b.programs) {
      if (!good(e)) continue;
      const p = e.data; const f = e.file;
      if (!PROGRAM_CODES.includes(name)) { fail('V1', f, '$.code', 'program code must be p20, p30 or p45'); continue; }
      const N = DURATION[name];
      if (p.durationDays !== N) fail('V2', f, '$.durationDays', `must be ${N}`);
      if (!isObj(p.dailyMinutes) || !['min', 'target', 'max'].every((k) => Number.isInteger(p.dailyMinutes[k]))) fail('V9', f, '$.dailyMinutes', 'needs integer min, target, max');
      const blocks = Array.isArray(p.blocks) ? p.blocks : [];
      let sum = 0;
      for (const [i, bl] of blocks.entries()) {
        if (!isObj(bl) || !BLOCK_KEYS.includes(bl.key) || bl.key === 'ext') { fail('V9', f, `$.blocks[${i}]`, 'block needs a valid key'); continue; }
        for (const k of ['min', 'minMin', 'priority']) if (!Number.isInteger(bl[k])) fail('V9', f, `$.blocks[${i}].${k}`, 'must be an integer');
        if (typeof bl.ai !== 'boolean') fail('V9', f, `$.blocks[${i}].ai`, 'must be true or false');
        if (Number.isInteger(bl.min) && Number.isInteger(bl.minMin) && bl.minMin > bl.min) fail('V9', f, `$.blocks[${i}]`, 'minMin is above min');
        sum += Number.isInteger(bl.min) ? bl.min : 0;
      }
      if (new Set(blocks.map((x) => x?.priority)).size !== blocks.length) fail('V9', f, '$.blocks', 'priorities must be different');
      if (isObj(p.dailyMinutes) && sum !== p.dailyMinutes.target) fail('V9', f, '$.blocks', `block minutes add up to ${sum}, dailyMinutes.target is ${p.dailyMinutes.target}`);
      const target = { p20: 55, p30: 40, p45: 30 }[name];
      if (isObj(p.dailyMinutes) && p.dailyMinutes.target !== target) fail('V9', f, '$.dailyMinutes.target', `must be ${target} for ${name}`);
      if (name === 'p45') { if (!isObj(p.extension) || p.extension.min !== 15 || p.extension.key !== 'ext') fail('V9', f, '$.extension', 'p45 needs { min: 15, key: "ext" }'); }
      else if (p.extension !== null) fail('V9', f, '$.extension', 'extension is only for p45 (must be null)');
      for (const k of p.requiredBlocks || []) if (!blocks.some((x) => x.key === k)) fail('V9', f, '$.requiredBlocks', `${k} is not a block of this program`);
      const exp = { p20: [12, 4, 'soft'], p30: [10, 4, 'soft'], p45: [8, 4, 'hard'] }[name];
      if (p.newItemsCap !== exp[0]) fail('V8', f, '$.newItemsCap', `must be ${exp[0]}`);
      if (p.exposureExtra !== exp[1]) fail('V8', f, '$.exposureExtra', `must be ${exp[1]}`);
      if (p.gating !== exp[2]) fail('V9', f, '$.gating', `must be ${exp[2]}`);
      const ph = Array.isArray(p.phases) ? p.phases : [];
      let next = 1;
      for (const [i, x] of ph.entries()) {
        if (!isObj(x) || !Array.isArray(x.days) || x.days.length !== 2 || !x.days.every(Number.isInteger) || x.days[0] > x.days[1]) { fail('V11', f, `$.phases[${i}]`, 'needs key, label and days [from, to]'); continue; }
        if (x.days[0] !== next) fail('V11', f, `$.phases[${i}].days`, `phase starts at day ${x.days[0]}, expected ${next} (gap or overlap)`);
        next = x.days[1] + 1;
      }
      if (next !== N + 1) fail('V11', f, '$.phases', `phases end at day ${next - 1}, program has ${N} days`);
      const exm = MILESTONE_DAYS[name]; const ms = Array.isArray(p.milestones) ? p.milestones : [];
      for (const [d, [key]] of Object.entries(exm)) { const m = ms.find((x) => x?.day === Number(d)); if (!m || m.key !== key) fail('V3', f, '$.milestones', `day ${d} must be milestone ${key}`); }
      for (const [i, m] of ms.entries()) if (!isObj(m) || !exm[m.day]) fail('V3', f, `$.milestones[${i}]`, 'milestone on a day that is not allowed');
      if (ms.length !== Object.keys(exm).length) fail('V3', f, '$.milestones', `needs exactly ${Object.keys(exm).length} milestones`);
      for (const m of ms) if (isObj(m) && m.target && m.kind !== 'repair' && !(isObj(p.targets) && isObj(p.targets[m.target]))) fail('V11', f, '$.milestones', `${m.key}: target "${m.target}" is not in targets`);
      const expWr = { p20: [], p30: [7, 14, 21], p45: [9, 18, 27, 36] }[name];
      if (JSON.stringify(p.weeklyReviewDays || []) !== JSON.stringify(expWr)) fail('V11', f, '$.weeklyReviewDays', `must be ${JSON.stringify(expWr)}`);
      const expL = { p20: [1, 3], p30: [1, 3, 6], p45: [1, 3, 7, 14] }[name];
      if (JSON.stringify(p.revision?.ladderDays) !== JSON.stringify(expL)) fail('V9', f, '$.revision.ladderDays', `must be ${JSON.stringify(expL)}`);
    }
    const m = PROGRAM_CODES.map((c) => prog(c)?.dailyMinutes?.target);
    if (m.every((x) => Number.isInteger(x)) && !(m[0] > m[1] && m[1] > m[2])) fail('V10', 'programs', '$', `core minutes must fall p20 > p30 > p45 (are ${m.join(', ')})`);
  }

  // ---------------------------------------------------------------- units: V7, V13, V14, V17, V18, V19 lengths, V20
  const unitIds = new Map();
  const strLen = (file, p, s, max, what) => { if (isStr(s) && s.length > max) fail('V19', file, p, `${what} is ${s.length} characters, limit ${max}`); };
  const ltext = (file, p, t, max, what) => { if (isObj(t)) for (const [k, v] of Object.entries(t)) strLen(file, `${p}.${k}`, v, max, what); else strLen(file, p, t, max, what); };
  function checkExercise(file, p, x, ids) {
    if (!isObj(x) || !isStr(x.id)) { fail('V14', file, p, 'exercise needs an id'); return; }
    if (!KINDS.includes(x.kind)) fail('V14', file, `${p}.kind`, `kind must be one of ${KINDS.join(', ')}`);
    if (!TIERS.includes(x.tier)) fail('V14', file, `${p}.tier`, 'tier must be support, core or stretch');
    if (!SKILLS.includes(x.skill)) fail('V14', file, `${p}.skill`, `skill must be one of ${SKILLS.join(', ')}`);
    for (const r of x.itemRefs || []) if (!ids.items.has(r) && !ids.patterns.has(r)) fail('V7', file, `${p}.itemRefs`, `unknown item ${r}`);
    ltext(file, `${p}.prompt`, x.prompt, 240, 'prompt'); ltext(file, `${p}.explain`, x.explain, 300, 'explain');
    const opts = x.options;
    const checkOptions = () => {
      if (!Array.isArray(opts) || opts.length < 2 || !opts.every(isStr)) { fail('V14', file, `${p}.options`, 'needs at least 2 text options'); return; }
      if (new Set(opts.map((o) => o.trim().toLowerCase())).size !== opts.length) fail('V14', file, `${p}.options`, 'two options are identical');
      opts.forEach((o, i) => strLen(file, `${p}.options[${i}]`, o, 60, 'option'));
      if (!Number.isInteger(x.answer) || x.answer < 0 || x.answer >= opts.length) fail('V14', file, `${p}.answer`, 'answer is not an index inside options');
    };
    if (x.kind === 'mcq_meaning' || x.kind === 'listen_pick') checkOptions();
    else if (x.kind === 'gap_fill') {
      if (!isStr(x.stem) || x.stem.split('___').length !== 2) fail('V14', file, `${p}.stem`, 'stem must contain exactly one ___');
      checkOptions();
    } else if (x.kind === 'order_words') {
      const t = x.tokens;
      if (!Array.isArray(t) || t.length < 2 || !t.every(isStr)) fail('V14', file, `${p}.tokens`, 'needs at least 2 tokens');
      else if (!Array.isArray(x.answer) || x.answer.length !== t.length || [...x.answer].sort((a, c) => a - c).some((v, i) => v !== i)) fail('V14', file, `${p}.answer`, 'answer must be a permutation of the token indexes');
    } else if (x.kind === 'say_it') {
      if (!isStr(x.target) || !x.target.trim()) fail('V14', file, `${p}.target`, 'say_it needs a target sentence');
    } else if (x.kind === 'match_pairs') {
      const pr = x.pairs;
      if (!Array.isArray(pr) || pr.length < 2 || !pr.every((q) => isObj(q) && isStr(q.left) && isStr(q.right) && q.left && q.right)) fail('V14', file, `${p}.pairs`, 'needs at least 2 pairs {left,right}');
      else {
        if (new Set(pr.map((q) => q.left.toLowerCase())).size !== pr.length || new Set(pr.map((q) => q.right.toLowerCase())).size !== pr.length) fail('V14', file, `${p}.pairs`, 'a left or right side is repeated');
        pr.forEach((q, i) => { strLen(file, `${p}.pairs[${i}].left`, q.left, 60, 'option'); strLen(file, `${p}.pairs[${i}].right`, q.right, 60, 'option'); });
      }
    }
  }
  const idSet = (file, p, arr, what) => {
    const s = new Set();
    for (const [i, x] of (Array.isArray(arr) ? arr : []).entries()) {
      if (!isObj(x) || !isStr(x.id) || !x.id) { fail('V13', file, `${p}[${i}]`, `${what} needs an id`); continue; }
      if (s.has(x.id)) fail('V13', file, `${p}[${i}].id`, `duplicate ${what} id ${x.id}`);
      s.add(x.id);
    }
    return s;
  };
  for (const [name, e] of b.units) {
    if (!good(e) || !want('units')) continue;
    const u = e.data; const f = e.file;
    if (!UNIT_CODES.includes(name)) { fail('V17', f, '$.code', `${name} is not in the unit catalogue`); continue; }
    if (!BANDS.includes(u.levelBand)) fail('V18', f, '$.levelBand', 'must be A1, A2, B1 or B2');
    if (!['draft', 'reviewed', 'published'].includes(u.status)) fail('V1', f, '$.status', 'must be draft, reviewed or published');
    const arr = (k) => (Array.isArray(u[k]) ? u[k] : []);
    const items = arr('items'); const patterns = arr('patterns'); const listening = arr('listening'); const speaking = arr('speaking'); const roleplays = arr('roleplays'); const exercises = arr('exercises');
    const ids = { items: idSet(f, '$.items', items, 'item'), patterns: idSet(f, '$.patterns', patterns, 'pattern'), speaking: idSet(f, '$.speaking', speaking, 'speaking prompt'), listening: idSet(f, '$.listening', listening, 'listening script'), roleplays: idSet(f, '$.roleplays', roleplays, 'roleplay'), sets: new Map() };
    unitIds.set(name, ids);
    idSet(f, '$.exercises', exercises, 'exercise');
    const mm = minimaFor(name, minima);
    const sets = arr('sets');
    if (!sets.length) fail('V13', f, '$.sets', 'unit has no sets');
    const inSet = new Set();
    for (const [i, s] of sets.entries()) {
      if (!isObj(s) || !isStr(s.key) || !s.key) { fail('V13', f, `$.sets[${i}]`, 'set needs a key'); continue; }
      if (ids.sets.has(s.key)) fail('V13', f, `$.sets[${i}].key`, `duplicate set ${s.key}`);
      ids.sets.set(s.key, s);
      const si = Array.isArray(s.itemIds) ? s.itemIds : []; const sp = Array.isArray(s.patternIds) ? s.patternIds : [];
      if (!si.length && !sp.length) fail('V13', f, `$.sets[${i}]`, `set ${s.key} is empty`);
      for (const r of si) { if (!ids.items.has(r)) fail('V7', f, `$.sets[${i}].itemIds`, `unknown item ${r}`); inSet.add(r); }
      for (const r of sp) if (!ids.patterns.has(r)) fail('V7', f, `$.sets[${i}].patternIds`, `unknown pattern ${r}`);
    }
    let nWord = 0; let nPhrase = 0;
    for (const [i, it] of items.entries()) {
      const p = `$.items[${i}]`;
      if (!isObj(it)) continue;
      if (it.type === 'word') nWord++; else if (it.type === 'phrase') nPhrase++; else fail('V13', f, `${p}.type`, 'type must be word or phrase');
      if (!isStr(it.text) || !it.text) fail('V13', f, `${p}.text`, 'missing text');
      if (!isStr(it.gloss) || words(it.gloss) < 2 || words(it.gloss) > 10) fail('V13', f, `${p}.gloss`, 'gloss must be simple English of 2 to 10 words');
      if (!isObj(it.meanings) || !isStr(it.meanings.hi) || !it.meanings.hi.trim()) fail('V13', f, `${p}.meanings.hi`, 'Hindi meaning is required');
      const ex = it.examples;
      if (!Array.isArray(ex) || ex.length < 1 || ex.length > 2) fail('V13', f, `${p}.examples`, 'needs 1 or 2 examples');
      else ex.forEach((x, j) => {
        if (!isObj(x) || !isStr(x.text) || !x.text) fail('V13', f, `${p}.examples[${j}]`, 'example needs text'); else strLen(f, `${p}.examples[${j}].text`, x.text, 160, 'example');
        if ((u.status === 'published' || options.publish) && !(isObj(x?.meanings) && isStr(x.meanings.hi) && x.meanings.hi.trim())) fail('V20', f, `${p}.examples[${j}].meanings.hi`, 'published unit needs a Hindi meaning on every example');
      });
      if (!Number.isInteger(it.difficulty) || it.difficulty < 1 || it.difficulty > 3) fail('V13', f, `${p}.difficulty`, 'difficulty must be 1 to 3');
      if (typeof it.taught !== 'boolean') fail('V13', f, `${p}.taught`, 'taught must be true or false');
      if (it.taught === true && !inSet.has(it.id)) fail('V13', f, `${p}.id`, 'taught item is in no set');
      if (it.soundTags !== undefined) { const sm = rulesData?.rules?.R6?.sound_map; if (!Array.isArray(it.soundTags) || (sm && it.soundTags.some((t) => !Object.hasOwn(sm, t)))) fail('V13', f, `${p}.soundTags`, 'soundTags must be keys of rules.R6.sound_map'); }
    }
    if (nWord < mm.V) fail('V13', f, '$.items', `${nWord} words, need at least ${mm.V}`);
    if (nPhrase < mm.P) fail('V13', f, '$.items', `${nPhrase} phrases, need at least ${mm.P}`);
    if (patterns.length < mm.PT) fail('V13', f, '$.patterns', `${patterns.length} patterns, need at least ${mm.PT}`);
    for (const [i, pt] of patterns.entries()) {
      const p = `$.patterns[${i}]`; if (!isObj(pt)) continue;
      if (!Array.isArray(pt.examples) || !pt.examples.length) fail('V13', f, `${p}.examples`, 'pattern needs examples');
      else pt.examples.forEach((x, j) => strLen(f, `${p}.examples[${j}].text`, x?.text, 160, 'example'));
      ltext(f, `${p}.explain`, pt.explain, 300, 'explain');
      for (const k of pt.errorKeys || []) if (!errorKeys.has(k)) fail('V17', f, `${p}.errorKeys`, `error key ${k} is not in rules.errorPatterns`);
    }
    if (listening.length < mm.L) fail('V13', f, '$.listening', `${listening.length} listening scripts, need at least ${mm.L}`);
    const lqTiers = new Set();
    for (const [i, l] of listening.entries()) {
      const p = `$.listening[${i}]`; if (!isObj(l)) continue;
      const sc = Array.isArray(l.script) ? l.script : [];
      if (sc.length < 3 || sc.length > 12 || !sc.every((x) => isObj(x) && isStr(x.speaker) && isStr(x.text) && x.text)) fail('V13', f, `${p}.script`, 'script needs 3 to 12 lines {speaker,text}');
      const qs = Array.isArray(l.questions) ? l.questions : [];
      if (qs.length < 2) fail('V13', f, `${p}.questions`, 'each script needs at least 2 questions');
      for (const [j, q] of qs.entries()) {
        const qp = `${p}.questions[${j}]`; if (!isObj(q)) continue;
        if (!TIERS.includes(q.tier)) fail('V13', f, `${qp}.tier`, 'tier must be support, core or stretch'); else lqTiers.add(q.tier);
        ltext(f, `${qp}.prompt`, q.prompt, 240, 'prompt');
        if (q.type === 'tf' && typeof q.answer === 'boolean') continue;
        if (!Array.isArray(q.options) || q.options.length < 2 || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) fail('V14', f, `${qp}.answer`, 'answer is not an index inside options');
        else { if (new Set(q.options.map((o) => String(o).trim().toLowerCase())).size !== q.options.length) fail('V14', f, `${qp}.options`, 'two options are identical'); q.options.forEach((o, k) => strLen(f, `${qp}.options[${k}]`, o, 60, 'option')); }
      }
    }
    if (listening.length && lqTiers.size < (minima === 'mini' ? 1 : 3)) fail('V13', f, '$.listening', 'listening questions must cover all three tiers');
    if (speaking.length < mm.S) fail('V13', f, '$.speaking', `${speaking.length} speaking prompts, need at least ${mm.S}`);
    for (const t of TIERS) { const n = speaking.filter((x) => x?.tier === t).length; if (n < mm.perTier) fail('V13', f, '$.speaking', `${n} ${t} speaking prompts, need at least ${mm.perTier}`); }
    for (const [i, s] of speaking.entries()) {
      const p = `$.speaking[${i}]`; if (!isObj(s)) continue;
      ltext(f, `${p}.prompt`, s.prompt, 240, 'prompt');
      if (s.tier === 'support' && !(Array.isArray(s.frames) && s.frames.length)) fail('V13', f, `${p}.frames`, 'support prompts need sentence frames');
      for (const r of s.targetItemIds || []) if (!ids.items.has(r)) fail('V7', f, `${p}.targetItemIds`, `unknown item ${r}`);
      for (const r of s.targetPatternIds || []) if (!ids.patterns.has(r)) fail('V7', f, `${p}.targetPatternIds`, `unknown pattern ${r}`);
    }
    if (roleplays.length < mm.R) fail('V13', f, '$.roleplays', `${roleplays.length} roleplays, need at least ${mm.R}`);
    for (const [i, r] of roleplays.entries()) if (isObj(r)) for (const t of TIERS) if (!isObj(r.tiers?.[t])) fail('V13', f, `$.roleplays[${i}].tiers`, `missing tier ${t}`);
    if (name === 'OPENCONV' && minima !== 'mini') {
      const tags = new Set(roleplays.flatMap((r) => (Array.isArray(r?.goalTags) ? r.goalTags : [])));
      for (const g of ['daily', 'travel', 'work', 'study', 'confidence']) if (!tags.has(g)) fail('V13', f, '$.roleplays', `no roleplay has goalTag ${g}`);
    }
    const taughtSkills = new Set(['vocabulary']); if (patterns.length) taughtSkills.add('grammar'); if (listening.length) taughtSkills.add('listening');
    if (exercises.some((x) => x?.skill === 'pronunciation') || items.some((x) => x?.soundTags)) taughtSkills.add('pronunciation');
    for (const [i, x] of exercises.entries()) checkExercise(f, `$.exercises[${i}]`, x, ids);
    for (const sk of taughtSkills) for (const t of TIERS) { const n = exercises.filter((x) => x?.skill === sk && x?.tier === t).length; if (n < mm.X) fail('V13', f, '$.exercises', `${n} ${sk} exercises at tier ${t}, need at least ${mm.X}`); }
    if (new Set(exercises.map((x) => x?.kind)).size < 3) fail('V13', f, '$.exercises', 'exercises must use at least 3 different kinds');
    for (const [i, it] of items.entries()) {
      if (!isObj(it) || it.taught !== true) continue;
      for (const t of TIERS) if (!exercises.some((x) => x?.skill === 'vocabulary' && x?.tier === t && Array.isArray(x.itemRefs) && x.itemRefs.includes(it.id))) fail('V14', f, `$.items[${i}]`, `taught item ${it.id} is in no vocabulary exercise at tier ${t}`);
    }
    if (name === 'PRONUN') { const mp = Array.isArray(u.minimalPairs) ? u.minimalPairs : []; const need = minima === 'mini' ? 1 : 20; if (mp.length < need) fail('V13', f, '$.minimalPairs', `${mp.length} minimal pairs, need at least ${need}`); }
  }

  // ---------------------------------------------------------------- days: V2..V8, V11, V17, V18
  const dayText = (c) => ({ speaking: en(c.speaking?.task), listening: en(c.listening?.task), roleplay: en(c.roleplay?.scenario), homework: en(c.homework?.task) });
  const allowedRepeats = new Set((bannedData?.allowedRepeats || []).map((s) => String(s).trim().toLowerCase()));
  const VAGUE = [/^improve speaking\b/i, /^practice\b/i, /^learn english\b/i];
  for (const [name, e] of b.days) {
    if (!want('days') || !good(e)) continue;
    const f = e.file; const d = e.data; const N = DURATION[name];
    if (!PROGRAM_CODES.includes(name)) { fail('V2', f, '$.program', 'program must be p20, p30 or p45'); continue; }
    const cards = Array.isArray(d.days) ? d.days : [];
    if (cards.length !== N) fail('V2', f, '$.days', `${cards.length} cards, ${name} needs ${N}`);
    cards.forEach((c, i) => { if (!isObj(c) || c.day !== i + 1) fail('V2', f, `$.days[${i}].day`, `expected day ${i + 1} (numbers must be 1..${N} in order)`); });
    const pgm = prog(name); const exm = MILESTONE_DAYS[name];
    const titles = new Map(); const seen = { speaking: new Map(), listening: new Map(), roleplay: new Map(), homework: new Map() };
    let newSum = 0; let newN = 0;
    for (const [i, c] of cards.entries()) {
      if (!isObj(c)) continue;
      const p = `$.days[${i}]`; const dayNo = i + 1;
      const ex = exm[dayNo];
      if (!DAY_TYPES.includes(c.type)) fail('V3', f, `${p}.type`, `type must be one of ${DAY_TYPES.join(', ')}`);
      else if (ex) { if (c.type !== ex[1]) fail('V3', f, `${p}.type`, `day ${dayNo} must be ${ex[1]}`); if (c.milestone?.key !== ex[0]) fail('V3', f, `${p}.milestone`, `day ${dayNo} must have milestone ${ex[0]}`); }
      else { if (c.type !== 'LESSON') fail('V3', f, `${p}.type`, `day ${dayNo} must be a plain LESSON (only the milestone days have another type)`); if (c.milestone) fail('V3', f, `${p}.milestone`, `day ${dayNo} must not have a milestone`); }
      for (const k of NINE) if (!(k in c)) fail('V4', f, `${p}.${k}`, 'element missing');
      const texts = { title: c.title, objective: c.objective, 'speaking.task': c.speaking?.task, 'listening.task': c.listening?.task, 'grammar.pattern': c.grammar?.pattern, 'roleplay.scenario': c.roleplay?.scenario, 'homework.task': c.homework?.task, expectedOutcome: c.expectedOutcome };
      for (const [k, t] of Object.entries(texts)) {
        const s = en(t).trim();
        if (!s) { fail('V4', f, `${p}.${k}`, 'empty'); continue; }
        if (k !== 'title' && words(s) < 4) fail('V4', f, `${p}.${k}`, `"${s}" has fewer than 4 words`);
        if (VAGUE.some((re) => re.test(s))) fail('V4', f, `${p}.${k}`, `"${s.slice(0, 60)}" is too vague`);
        ltext(f, `${p}.${k}`, t, 400, 'text');
      }
      const vp = c.vocabPhrases;
      const nIds = isObj(vp) ? (vp.newItemIds || []).length + (vp.exposureItemIds || []).length + (vp.patternIds || []).length : 0;
      if (!isObj(vp) || (!nIds && !vp.adaptive)) fail('V4', f, `${p}.vocabPhrases`, 'empty: needs items, patterns or an adaptive list');
      const t = en(c.title).trim().toLowerCase();
      if (t) { if (titles.has(t)) fail('V5', f, `${p}.title`, `title repeats day ${titles.get(t)}`); else titles.set(t, dayNo); }
      for (const [k, s] of Object.entries(dayText(c))) {
        const key = s.trim().toLowerCase(); if (!key) continue;
        if (allowedRepeats.has(key)) continue;
        if (seen[k].has(key)) fail('V6', f, p, `${k} text copies day ${seen[k].get(key)}: "${s.slice(0, 70)}"`); else seen[k].set(key, dayNo);
      }
      const refs = Array.isArray(c.unitRefs) ? c.unitRefs : [];
      const used = [];
      for (const [j, r] of refs.entries()) {
        const rp = `${p}.unitRefs[${j}]`;
        if (!isObj(r) || !isStr(r.unit)) { fail('V7', f, rp, 'needs unit, set, role'); continue; }
        if (!UNIT_CODES.includes(r.unit)) { fail('V17', f, `${rp}.unit`, `${r.unit} is not in the unit catalogue`); continue; }
        const uid = unitIds.get(r.unit);
        if (!uid) { fail('V7', f, `${rp}.unit`, `unit file ${r.unit}.json does not exist`); continue; }
        used.push(uid);
        if (!uid.sets.has(r.set)) fail('V7', f, `${rp}.set`, `unit ${r.unit} has no set "${r.set}"`);
        if (!['primary', 'secondary', 'review'].includes(r.role)) fail('V7', f, `${rp}.role`, 'role must be primary, secondary or review');
        const ub = b.units.get(r.unit)?.data?.levelBand;
        if (name === 'p20' && BANDS.indexOf(ub) > BANDS.indexOf('B1')) fail('V18', f, rp, `unit ${r.unit} is above B1 in the 20-day path`);
      }
      const chk = (kind, list, field) => { for (const id of list || []) if (used.length ? !used.some((u) => u[kind].has(id)) : true) fail('V7', f, `${p}.${field}`, `${id} is not in the referenced unit(s)`); };
      chk('items', vp?.newItemIds, 'vocabPhrases.newItemIds'); chk('items', vp?.exposureItemIds, 'vocabPhrases.exposureItemIds');
      chk('patterns', vp?.patternIds, 'vocabPhrases.patternIds'); chk('patterns', c.grammar?.patternIds, 'grammar.patternIds');
      chk('speaking', c.speaking?.promptIds, 'speaking.promptIds'); chk('listening', c.listening?.scriptIds, 'listening.scriptIds');
      if (c.roleplay?.roleplayId) chk('roleplays', [c.roleplay.roleplayId], 'roleplay.roleplayId');
      if (c.milestone && pgm && !(Array.isArray(pgm.milestones) && pgm.milestones.some((m) => m.key === c.milestone.key && m.day === dayNo))) fail('V11', f, `${p}.milestone`, `milestone ${c.milestone.key} is not on day ${dayNo} in the program file`);
      if (pgm && isObj(vp)) {
        const nNew = (vp.newItemIds || []).length; const nExp = (vp.exposureItemIds || []).length;
        const isReview = (pgm.weeklyReviewDays || []).includes(dayNo);
        if (c.type === 'LESSON' && !isReview) {
          const lone = refs.length > 0 && refs.every((r) => r.unit === 'OPENCONV');
          if (nNew < 1 && !lone) fail('V8', f, `${p}.vocabPhrases.newItemIds`, 'a LESSON day needs at least 1 new item');
          if (nNew > pgm.newItemsCap) fail('V8', f, `${p}.vocabPhrases.newItemIds`, `${nNew} new items, cap is ${pgm.newItemsCap}`);
          if (nNew + nExp > pgm.newItemsCap + pgm.exposureExtra) fail('V8', f, `${p}.vocabPhrases`, `new + exposure items ${nNew + nExp} above ${pgm.newItemsCap + pgm.exposureExtra}`);
          if (!lone) { newSum += nNew; newN++; }
        }
      }
    }
    stats.avgNew[name] = newN ? Math.round((newSum / newN) * 100) / 100 : null;
  }
  if (want('days')) {
    const a = PROGRAM_CODES.map((c) => stats.avgNew[c]);
    if (a.every((x) => typeof x === 'number') && !(a[0] > a[1] && a[1] > a[2])) fail('V8', 'days', '$', `average new items per lesson day must fall p20 > p30 > p45 (are ${a.join(', ')})`);
  }

  // ---------------------------------------------------------------- bank: V14, V15, V17
  if (want('bank') && good(b.bank)) {
    const f = b.bank.file; const items = Array.isArray(b.bank.data.items) ? b.bank.data.items : [];
    stats.bankItems = items.length;
    const codes = new Set(); const groups = new Map(); const kinds = {};
    const listenLevels = new Map(); let slow = 0; let normal = 0;
    for (const [i, it] of items.entries()) {
      const p = `$.items[${i}]`;
      if (!isObj(it)) { fail('V15', f, p, 'item is not an object'); continue; }
      if (!isStr(it.code) || !/^[A-Za-z0-9._-]{1,40}$/.test(it.code)) fail('V15', f, `${p}.code`, 'bad code'); else if (codes.has(it.code)) fail('V15', f, `${p}.code`, `duplicate code ${it.code}`); else codes.add(it.code);
      if (!Object.hasOwn(BANK_KINDS, it.kind)) { fail('V15', f, `${p}.kind`, `kind must be one of ${Object.keys(BANK_KINDS).join(', ')}`); continue; }
      kinds[it.kind] = (kinds[it.kind] || 0) + 1;
      if (it.skill !== BANK_KINDS[it.kind]) fail('V15', f, `${p}.skill`, `kind ${it.kind} needs skill ${BANK_KINDS[it.kind]}`);
      if (!Number.isInteger(it.difficulty) || it.difficulty < 1 || it.difficulty > 5) fail('V15', f, `${p}.difficulty`, 'difficulty must be 1 to 5');
      if (!isStr(it.variantGroup) || !it.variantGroup) fail('V15', f, `${p}.variantGroup`, 'variantGroup missing'); else groups.set(it.variantGroup, (groups.get(it.variantGroup) || 0) + 1);
      if (it.unit !== undefined && it.unit !== null) {
        if (!UNIT_CODES.includes(it.unit)) fail('V17', f, `${p}.unit`, `${it.unit} is not in the unit catalogue`);
        else if ((options.strict || minima === 'mini') && !b.units.has(it.unit)) fail('V15', f, `${p}.unit`, `unit file ${it.unit}.json does not exist`);
      }
      const mcq = () => {
        if (!Array.isArray(it.options) || it.options.length < 2 || !it.options.every(isStr) || !Number.isInteger(it.answer) || it.answer < 0 || it.answer >= it.options.length) fail('V14', f, `${p}.answer`, 'answer is not an index inside options');
        else { if (new Set(it.options.map((o) => o.trim().toLowerCase())).size !== it.options.length) fail('V14', f, `${p}.options`, 'two options are identical'); it.options.forEach((o, k) => strLen(f, `${p}.options[${k}]`, o, 60, 'option')); }
      };
      if (it.kind === 'listen_mcq') {
        mcq();
        if (!Array.isArray(it.script) || it.script.length < 1) fail('V15', f, `${p}.script`, 'listening item needs a script');
        if (!['slow', 'normal', 'fast'].includes(it.speed)) fail('V15', f, `${p}.speed`, 'speed must be slow, normal or fast');
        listenLevels.set(it.difficulty, (listenLevels.get(it.difficulty) || 0) + 1);
        if (it.speed === 'slow') slow++; else if (it.speed === 'normal') normal++;
        ltext(f, `${p}.question`, it.question, 240, 'prompt');
      } else if (it.kind === 'vocab_mcq') { mcq(); ltext(f, `${p}.prompt`, it.prompt, 240, 'prompt'); }
      else if (it.kind === 'grammar_gap') {
        mcq();
        if (!isStr(it.stem) || it.stem.split('___').length !== 2) fail('V14', f, `${p}.stem`, 'stem must contain exactly one ___');
        if (it.errorKey !== undefined && (!isStr(it.errorKey) || (rulesData && !errorKeys.has(it.errorKey)))) fail('V17', f, `${p}.errorKey`, `errorKey ${it.errorKey} is not in rules.errorPatterns`);
      } else if (it.kind === 'read_aloud') { if (!isStr(it.target) || !it.target.trim()) fail('V15', f, `${p}.target`, 'read_aloud needs a target'); }
      else if (it.kind === 'speak_open') { ltext(f, `${p}.prompt`, it.prompt, 240, 'prompt'); if (!Number.isInteger(it.minWords) || it.minWords < 1) fail('V15', f, `${p}.minWords`, 'minWords must be a positive integer'); }
    }
    for (const [g, n] of groups) if (n < 3) fail('V15', f, '$.items', `variantGroup ${g} has ${n} item(s), needs at least 3`);
    const need = { listen_mcq: 12, vocab_mcq: 20, grammar_gap: 18, read_aloud: 8, speak_open: 6 };
    for (const [k, n] of Object.entries(need)) if ((kinds[k] || 0) < n) fail('V15', f, '$.items', `${kinds[k] || 0} ${k} items, need at least ${n}`);
    for (let lv = 1; lv <= 5; lv++) if ((listenLevels.get(lv) || 0) < 2) fail('V15', f, '$.items', `listen_mcq needs at least 2 items at difficulty ${lv}`);
    if (slow + normal < 6 || slow < 3 || normal < 3) fail('V15', f, '$.items', `listening items need slow/normal pairs: at least 3 slow and 3 normal (are ${slow} and ${normal})`);
    const placementUnits = minima === 'mini' ? UNITS.filter((u) => u.placement && b.units.has(u.code)) : UNITS.filter((u) => u.placement);
    for (const u of placementUnits) { const n = items.filter((x) => x?.unit === u.code).length; if (n < 3) fail('V15', f, '$.items', `placement unit ${u.code} has ${n} bank item(s), needs at least 3`); }
  }

  const byRule = {};
  for (const x of failures) byRule[x.rule] = (byRule[x.rule] || 0) + 1;
  return { ok: failures.length === 0, failures, stats: { ...stats, byRule } };
}

export function validateContent(root, options = {}) {
  return validateBundle(loadBundle(path.resolve(root), options.lang || 'en'), options);
}
