// CI gate for the app's two screen languages (no server, no browser):  node qa/i18n-check.mjs
//   1 every phrase book has the same keys in English and Hindi, with the same {holes}, <em> and line breaks
//   2 no Hindi value is empty
//   3 no screen text is typed straight into the source (qa/i18n-scan.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { scan } from './i18n-scan.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0; let passed = 0;
const check = (name, ok, detail) => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${JSON.stringify(detail).slice(0, 500)}`}`); };

/** Every exported object of string values in a phrase book: name -> Map(key, value). */
function books(file) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out = new Map();
  const visit = (n) => {
    let init = ts.isVariableDeclaration(n) ? n.initializer : undefined;
    while (init && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init))) init = init.expression;
    if (init && ts.isObjectLiteralExpression(init)) {
      const m = new Map();
      for (const p of init.properties) if (ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer)) m.set(p.name.text, p.initializer.text);
      if (m.size || /(En|Hi|en|hi)$/.test(n.name.getText())) out.set(n.name.getText(), m);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
const all = new Map();
for (const f of fs.readdirSync(path.join(APP, 'src', 'locales')).filter((x) => x !== 'index.ts')) for (const [k, v] of books(path.join(APP, 'src', 'locales', f))) all.set(k, v);
const pairs = [...all.keys()].filter((k) => /En$|^en$/.test(k)).map((k) => [k, k === 'en' ? 'hi' : k.replace(/En$/, 'Hi')]);
const holes = (s) => (s.match(/\{\w+\}|<\/?em>|\n/g) || []).sort().join('|');
check('phrase books found', pairs.length >= 8, pairs.map((p) => p[0]));
for (const [a, b] of pairs) {
  const en = all.get(a); const hi = all.get(b);
  if (!hi) { check(`${a}: a Hindi book exists`, false, b); continue; }
  const missing = [...en.keys()].filter((k) => !hi.has(k)); const extra = [...hi.keys()].filter((k) => !en.has(k));
  check(`${a}: ${en.size} keys, the same in Hindi`, !missing.length && !extra.length, { missing, extra });
  check(`${a}: same {holes} and line breaks, no empty Hindi`, [...en].every(([k, v]) => !hi.has(k) || (holes(v) === holes(hi.get(k)) && (!v || hi.get(k).trim()))), [...en].filter(([k, v]) => hi.has(k) && (holes(v) !== holes(hi.get(k)) || (v && !hi.get(k).trim()))).map(([k]) => k));
}
// data.ts is translated by the English text (src/locales/app-data.ts): every display string needs an entry
{
  const FIELDS = new Set(['label', 'role', 'tags', 'topics', 'title', 'place', 'you', 'ai', 'missions', 'blurb', 'previously', 'opening', 'line', 'sub', 'how', 'skills']);
  const file = path.join(APP, 'src', 'lib', 'data.ts');
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const want = new Set();
  const visit = (n) => {
    if (ts.isPropertyAssignment(n) && FIELDS.has(n.name.getText())) {
      const v = n.initializer;
      if (ts.isStringLiteralLike(v)) want.add(v.text); else if (ts.isArrayLiteralExpression(v)) v.elements.forEach((e) => ts.isStringLiteralLike(e) && want.add(e.text));
    }
    if (ts.isVariableDeclaration(n) && n.name.getText() === 'INTERESTS') (n.initializer.expression ?? n.initializer).elements?.forEach((e) => want.add(e.text));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  const have = all.get('dataHi') ?? new Map();
  const missing = [...want].filter((x) => !have.has(x) && !/^[ABC][12]$/.test(x));
  check(`data.ts: all ${want.size} display strings have Hindi`, want.size > 200 && !missing.length, missing);
}
const found = scan();
check('no screen text typed into the source', !found.length, found.slice(0, 8).map((f) => `${f.file}:${f.line} ${f.text.slice(0, 40)}`));
console.log(`\ni18n-check: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
