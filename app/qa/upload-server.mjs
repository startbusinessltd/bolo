// Tiny local receiver: the Gemini tab POSTs a generated image blob here and it is saved as a web-sized JPG source.
// Local only (127.0.0.1). Usage: node qa/upload-server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'D:/frontend/bolo-language-tutor/gemini-originals';
fs.mkdirSync(OUT, { recursive: true });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Private-Network': 'true' };

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const name = (new URL(req.url, 'http://x').searchParams.get('name') || '').replace(/[^a-z0-9_]/gi, '');
  if (req.method !== 'POST' || !name) { res.writeHead(400, cors); return res.end('bad request'); }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const buf = Buffer.concat(chunks);
    fs.writeFileSync(path.join(OUT, `${name}.png`), buf);
    console.log('saved', name, buf.length);
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, bytes: buf.length }));
  });
}).listen(8799, '127.0.0.1', () => console.log('upload receiver on 127.0.0.1:8799'));
