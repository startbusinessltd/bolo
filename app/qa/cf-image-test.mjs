// One-photo test for Cloudflare Workers AI (Gemma 4). Not used by the app.
// Run from the app/ folder:  node qa/cf-image-test.mjs <photo.jpg> [result.json]
// Sends ONE photo to Cloudflare. Never prints the token or account id.
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const accountId = (process.env.CF_ACCOUNT_ID || '').trim();
const token = (process.env.CF_AI_TOKEN || '').trim();
const [photo, outFile] = process.argv.slice(2);
if (!accountId || !token || !photo) {
  console.error('Usage (from app/, with CF_ACCOUNT_ID and CF_AI_TOKEN in .env): node qa/cf-image-test.mjs <photo.jpg> [result.json]');
  process.exit(1);
}
const safe = (t) => [accountId, token].reduce((s, x) => s.split(x).join('[hidden]'), String(t));

const bytes = readFileSync(photo);
if (!(bytes[0] === 0xff && bytes[1] === 0xd8) || bytes.length > 1024 * 1024) {
  console.error('Use a JPEG of 1 MB or less (the same limit as the app).');
  process.exit(1);
}

const prompt = `You help an English learner in India. Look at the photo and reply with JSON only, no other text:
{"safety":"ok|adult|child|violence|person|document",
 "scene":"one short English sentence about the photo",
 "objects":[{"name":"simple English noun","hi":"Hindi meaning in Devanagari","box":[ymin,xmin,ymax,xmax],"confidence":0.0,"parts":["visible part"]}]}
Rules: at most 8 objects, only things you can clearly see. box values are integers 0-1000 relative to the image. parts: at most 5, only visible ones.`;

const started = Date.now();
try {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${bytes.toString('base64')}` } },
        ],
      }],
      max_completion_tokens: 1500,
      temperature: 0.1,
      chat_template_kwargs: { enable_thinking: false },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const ms = Date.now() - started;
  console.log('HTTP status:', res.status, `(${ms} ms)`, '| photo size:', Math.round(bytes.length / 1024), 'KB');
  const data = await res.json();
  if (!res.ok || data.success === false) {
    console.error('API errors:', safe(JSON.stringify(data.errors ?? data).slice(0, 600)));
    process.exit(1);
  }
  const result = data.result ?? data;
  const reply = String(result.choices?.[0]?.message?.content ?? result.response ?? '').trim();
  console.log('Finish reason:', result.choices?.[0]?.finish_reason ?? '-');
  console.log('Usage:', result.usage ? JSON.stringify(result.usage) : 'not reported');

  let parsed = null;
  try {
    parsed = JSON.parse(reply.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    console.log('Reply was not clean JSON:\n' + safe(reply.slice(0, 1500)));
    process.exit(1);
  }
  console.log('Reply wrapped in code fence:', reply.startsWith('```') ? 'yes' : 'no');
  console.log(JSON.stringify(parsed, null, 1));
  if (outFile) writeFileSync(outFile, JSON.stringify(parsed, null, 2));
} catch (err) {
  console.error('Request failed:', err.name, safe(err.message), safe(err.cause?.code ?? ''));
  process.exit(1);
}
