// Finds text typed straight into app source instead of a phrase book (src/locales/). Parses with the TypeScript compiler, so comments,
// class names and imports are not counted.   node qa/i18n-scan.mjs [--list] [--json <file>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// attributes and object fields whose text a person reads (or hears from a screen reader)
const ATTR = new Set(['placeholder', 'title', 'alt', 'label', 'aria-label', 'aria-description', 'sub', 'subtitle', 'meta', 'hint', 'note', 'heading', 'cta', 'message', 'body', 'desc', 'description', 'text', 'tag', 'caption', 'empty', 'actionLabel', 'confirmLabel', 'blurb', 'line', 'name']);
const CALLS = /^(setError|setErr|setMsg|setMessage|setNote|setStatus|setInfo|setToast|setWarn|setProblem|setFeedback|setHint|toast|alert|confirm|notify|showToast)$/;

const words = (s) => /[ऀ-ॿ]{2,}/.test(s) || /\b[A-Za-z]{2,}\b.*\s.*\b[A-Za-z]{2,}\b/.test(s) || /^\s*[A-Z][a-z]{2,}[.!?…]?\s*$/.test(s);
const notText = (s) => /^(https?:|\/|#|\.|data:|var\(|rgba?\()/.test(s.trim()) || /^[a-z0-9_.:-]+$/.test(s.trim()) || /(^|\s)(w|h|p|m|px|py|pt|pb|mt|mb|text|bg|flex|grid|rounded|gap|min|max|decoration|underline)-[\w[\]/.%-]+/.test(s);

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'locales' ? [] : files(p);
    return /\.tsx?$/.test(d.name) && !d.name.endsWith('.d.ts') ? [p] : [];
  });
}

export function scan() {
  const found = [];
  for (const file of files(path.join(APP, 'src'))) {
    const src = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const rel = path.relative(APP, file).replace(/\\/g, '/');
    if (/^\/\/ i18n-source:/m.test(src)) continue;          // the file says why its text is not screen text, or is translated by id elsewhere
    const add = (node, kind, value) => {
      const s = value.replace(/\s+/g, ' ').trim();
      if (!s || !words(s) || notText(s)) return;
      const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (/i18n-ok/.test(src.split('\n')[line - 1])) return;                  // marked on purpose: brand, example of the learned language
      found.push({ file: rel, line, kind, text: s.slice(0, 160) });
    };
    // every string that can end up on screen under an expression: literals, template heads, both sides of ?: || && +
    const strings = (e, kind) => {
      if (!e) return;
      if (ts.isStringLiteralLike(e)) add(e, kind, e.text);
      else if (ts.isTemplateExpression(e)) add(e, kind, [e.head.text, ...e.templateSpans.map((x) => x.literal.text)].join(' … '));
      else if (ts.isConditionalExpression(e)) { strings(e.whenTrue, kind); strings(e.whenFalse, kind); }
      else if (ts.isBinaryExpression(e) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.PlusToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind)) { strings(e.left, kind); strings(e.right, kind); }
      else if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) strings(e.expression, kind);
    };
    const visit = (n) => {
      if (ts.isJsxText(n)) add(n, 'jsx', n.text);
      else if (ts.isJsxExpression(n) && n.parent && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) strings(n.expression, 'jsx');
      else if (ts.isJsxAttribute(n) && ATTR.has(n.name.getText())) {
        if (n.initializer && ts.isStringLiteral(n.initializer)) add(n.initializer, `attr ${n.name.getText()}`, n.initializer.text);
        else if (n.initializer && ts.isJsxExpression(n.initializer)) strings(n.initializer.expression, `attr ${n.name.getText()}`);
      } else if (ts.isPropertyAssignment(n) && ATTR.has(n.name.getText().replace(/['"]/g, ''))) strings(n.initializer, `field ${n.name.getText()}`);
      else if (ts.isCallExpression(n) && CALLS.test(n.expression.getText())) n.arguments.forEach((a) => strings(a, 'message'));
      else if (ts.isNewExpression(n) && n.expression.getText() === 'Notification') n.arguments?.forEach((a) => strings(a, 'notification'));
      else if (ts.isVariableDeclaration(n) && /(_TEXT|_MSG|_HELP|_LABEL|_COPY|TITLE|LABELS|MESSAGES)/.test(n.name.getText())) strings(n.initializer, 'constant');
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = scan();
  const by = {};
  for (const f of found) (by[f.file] ||= []).push(f);
  for (const [f, l] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) console.log(`${String(l.length).padStart(4)}  ${f}`);
  console.log(`\n${found.length} hardcoded strings in ${Object.keys(by).length} files`);
  if (process.argv.includes('--list')) for (const f of found) console.log(`${f.file}:${f.line} [${f.kind}] ${f.text}`);
  const j = process.argv.indexOf('--json');
  if (j > 0) fs.writeFileSync(process.argv[j + 1], JSON.stringify(found));
}
