// Parses JSON text and also reports duplicate object keys (JSON.parse silently keeps the last one). Small recursive-descent parser:
// returns { value, duplicates: ['$.a.b'] } or throws SyntaxError with the position.
export function parseStrict(text) {
  let i = 0; const dups = [];
  const ws = () => { while (i < text.length && ' \t\r\n'.includes(text[i])) i++; };
  const fail = (m) => { throw new SyntaxError(`${m} at position ${i}`); };
  function str() {
    const start = i; i++;
    while (i < text.length && text[i] !== '"') { if (text[i] === '\\') i++; i++; }
    if (i >= text.length) fail('unterminated string');
    i++;
    return JSON.parse(text.slice(start, i));
  }
  function val(path) {
    ws();
    const c = text[i];
    if (c === '{') {
      i++; const o = {}; const seen = new Set(); ws();
      if (text[i] === '}') { i++; return o; }
      for (;;) {
        ws(); if (text[i] !== '"') fail('object key expected');
        const k = str(); ws(); if (text[i] !== ':') fail('":" expected'); i++;
        if (seen.has(k)) dups.push(`${path}.${k}`);
        seen.add(k);
        Object.defineProperty(o, k, { value: val(`${path}.${k}`), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return o; }
        fail('"," or "}" expected');
      }
    }
    if (c === '[') {
      i++; const a = []; ws();
      if (text[i] === ']') { i++; return a; }
      for (;;) {
        a.push(val(`${path}[${a.length}]`)); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return a; }
        fail('"," or "]" expected');
      }
    }
    if (c === '"') return str();
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
    if (!m) fail('value expected');
    i += m[0].length;
    return JSON.parse(m[0]);
  }
  const value = val('$'); ws();
  if (i < text.length) fail('extra text after the JSON value');
  return { value, duplicates: dups };
}
