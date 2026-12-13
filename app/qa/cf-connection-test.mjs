// Text-only connection test for Cloudflare Workers AI (Gemma 4).
// Run from the app/ folder:  node qa/cf-connection-test.mjs
// Sends one tiny request. Never prints the token or account id. Not used by the app.
import 'dotenv/config'; // same loader as server/index.js: reads .env from the current folder

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const accountId = (process.env.CF_ACCOUNT_ID || '').trim();
const token = (process.env.CF_AI_TOKEN || '').trim();

// Remove secrets from anything we print, in case an error message echoes them.
const safe = (text) =>
  [accountId, token].filter(Boolean).reduce((s, secret) => s.split(secret).join('[hidden]'), String(text));

console.log('CF_ACCOUNT_ID loaded:', accountId ? 'yes' : 'NO');
console.log('CF_AI_TOKEN loaded:  ', token ? 'yes' : 'NO');
if (!accountId || !token) {
  console.error('Add both lines to app/.env and run this from the app folder.');
  process.exit(1);
}

const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`;
const started = Date.now();
try {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Reply with one short English sentence that says hello.' }],
      max_completion_tokens: 60,
      chat_template_kwargs: { enable_thinking: false },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  console.log('HTTP status:', res.status, `(${Date.now() - started} ms)`);

  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    console.error('Reply was not JSON:', safe(raw.slice(0, 300)));
    process.exit(1);
  }

  if (!res.ok || data.success === false) {
    console.error('API errors:', safe(JSON.stringify(data.errors ?? data).slice(0, 500)));
    process.exit(1);
  }

  const result = data.result ?? data;
  const reply = result.choices?.[0]?.message?.content ?? result.response ?? '';
  console.log('Model answered:', reply.trim() ? 'yes' : 'NO (empty reply)');
  console.log('Reply:', safe(reply.trim()) || '-');
  console.log('Finish reason:', result.choices?.[0]?.finish_reason ?? '-');
  console.log('Usage:', result.usage ? JSON.stringify(result.usage) : 'not reported');
  if (!reply.trim()) {
    console.log('Result fields:', Object.keys(result).join(', '));
    process.exit(1);
  }
} catch (err) {
  console.error('Request failed:', err.name, safe(err.message), safe(err.cause?.code ?? ''));
  process.exit(1);
}
