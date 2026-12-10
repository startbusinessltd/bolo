// FEAT-001 milestone 2: the tutor turn streamed piece by piece, so the phone can start speaking while the model is still writing.
//
//   GET  /api/chat/stream   what this server can do: { stream: false } or { stream: true, endSilence: { fastMs, slowMs, floorMs } }
//   POST /api/chat/stream   same body as POST /api/chat. Answers server-sent events (text/event-stream):
//        event: piece   data: { i, text }     one speakable piece (the same cut as chunkSpeech in tts.js / voice.ts), checked by the safety filter first
//        event: meta    data: { ttftMs, llmMs, provider, model, pieces }   numbers and names only (for the voice_turn timing event)
//        event: done    data: exactly what POST /api/chat answers for the same model text (reply, chunks, correction, ..., degraded)
//
// The switch: VOICE_STREAMING=1 turns it on (default off: POST answers 404 STREAM_OFF before anything is counted, and the app keeps the old loop).
// Same rules as /api/chat: sign-in, the shared per-minute limit, one daily 'chat' use per turn, the same prompt (chatInput) and answer (chatAnswer),
// the same degraded answer when the model fails. A piece is sent only after the whole reply text up to it passed the safety check; an unsafe
// sentence stops the stream (never sent) and the turn ends with the degraded answer. The learner closing the request (tap to interrupt) aborts the
// model call (error 'cancelled', never counted against the provider). Nothing here logs or stores any text.
import fs from 'node:fs';
import path from 'node:path';
import { chunkSpeech, prewarm } from './tts.js';
import { unsafeText } from './moderate.js';
import { daily, refundUse } from './usage.js';
import { limit } from './auth.js';

const truthy = (v) => ['1', 'on', 'true', 'yes'].includes(String(v ?? '').trim().toLowerCase());
/** VOICE_STREAMING=1 (read at call time, so a restart with the new value is all it takes). */
export const streamingOn = () => truthy(process.env.VOICE_STREAMING);
const envInt = (n, def, lo, hi) => { const raw = String(process.env[n] ?? '').trim(); const v = Number(raw); return raw !== '' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def; };

/**
 * The adaptive end-of-speech wait the phone uses while streaming is on: `fastMs` after clear speech, `slowMs` after a hesitation
 * (a very short last sound, or only a word or two so far), never below `floorMs`. Defaults 1100 / 1800 / 500.
 */
export function voiceSettings() {
  const floorMs = envInt('VOICE_END_SILENCE_FLOOR_MS', 500, 300, 3000);
  const fastMs = Math.max(floorMs, envInt('VOICE_END_SILENCE_FAST_MS', 1100, 300, 3000));
  const slowMs = Math.max(fastMs, envInt('VOICE_END_SILENCE_SLOW_MS', 1800, 300, 4000));
  return { fastMs, slowMs, floorMs };
}
export const capabilities = () => (streamingOn() ? { stream: true, endSilence: voiceSettings() } : { stream: false });

/** Reads the "reply" string out of a JSON answer while it is still being written. `text` = the decoded reply so far, `closed` = its closing quote arrived. */
export function replyReader() {
  let raw = ''; let i = -1; let out = ''; let closed = false;
  const KEY = /"reply"\s*:\s*"/;
  const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };
  return {
    push(d) {
      raw += d;
      if (closed) return;
      if (i < 0) { const m = KEY.exec(raw); if (!m) return; i = m.index + m[0].length; }
      while (i < raw.length) {
        const c = raw[i];
        if (c === '"') { closed = true; return; }
        if (c === '\\') {
          if (i + 1 >= raw.length) return;                      // the rest of the escape has not arrived yet
          const e = raw[i + 1];
          if (e === 'u') { if (i + 6 > raw.length) return; const hx = raw.slice(i + 2, i + 6); if (/^[0-9a-fA-F]{4}$/.test(hx)) out += String.fromCharCode(parseInt(hx, 16)); i += 6; continue; }
          out += Object.hasOwn(ESC, e) ? ESC[e] : e; i += 2; continue;
        }
        out += c; i++;
      }
    },
    get text() { return out; },
    get closed() { return closed; },
  };
}

const END = /[.!?।॥。！？]\s/g;
/** The part of the text made of finished sentences (up to the last sentence mark that is followed by a space). '' when none is finished yet. */
export function finishedPart(s) {
  let last = -1; END.lastIndex = 0;
  for (let m = END.exec(s); m; m = END.exec(s)) last = m.index;
  return last < 0 ? '' : s.slice(0, last + 1);
}
const wc = (x) => x.split(' ').length;
/**
 * What can still be said when the model's answer is not valid JSON (used by chatAnswer for both routes): the "reply" string of a cut-off
 * answer (only its finished sentences when the string itself was cut), or the text itself when it is plain prose. '' = nothing safe to speak.
 */
export function salvageReply(raw) {
  const s = String(raw ?? '').trim();
  const rr = replyReader(); rr.push(s);
  if (rr.closed) return rr.text.trim();
  if (rr.text) return finishedPart(`${rr.text} `).trim();
  if (!s || /^\[|[{}]|"\w+"\s*:|```/.test(s)) return '';
  return s.length <= 300 ? s : finishedPart(`${s.slice(0, 300)} `) || s.slice(0, 300);
}
/**
 * The speakable pieces of `text` that can be sent now. Pieces are cut exactly like chunkSpeech(fullReply) would cut them (sentences never merge;
 * only the first piece may be split into a short reaction, and only when it is not followed by more pieces). So a lone first piece of 4 words or
 * fewer ("Nice!") goes out as soon as any further text has arrived (then the full reply surely has more pieces and keeps it whole), else it waits.
 */
export function readyPieces(text, final, more) {
  if (final) return chunkSpeech(text);
  // cut as if one more sentence followed (sentences never merge, so the pieces before it are exactly the final ones when more text comes)
  const pieces = chunkSpeech(`${text} Zq zq zq zq zq.`).slice(0, -1);
  // a lone short first sentence is split into a reaction only when the reply ends right there: wait until that is known
  return !more && pieces.length === 1 && wc(pieces[0]) <= 4 ? [] : pieces;
}

export function mountVoiceStream(app, { guard, chatLimit, chatInput, chatAnswer, degradedChat, llmStream }) {
  const on = (_req, res, next) => (streamingOn() ? next() : res.status(404).json({ error: 'STREAM_OFF' }));
  app.get('/api/chat/stream', guard, limit('voicecaps', 60), (_req, res) => res.json(capabilities()));

  app.post('/api/chat/stream', guard, on, chatLimit, daily('chat'), async (req, res) => {
    let ci;
    try { ci = chatInput(req.body, req); } catch { await refundUse(req); return res.json(degradedChat()); }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');                   // nginx: pass each event on at once
    res.flushHeaders?.();
    const send = (ev, data) => { try { if (!res.writableEnded && !res.destroyed) res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* the phone is gone */ } };
    const ac = new AbortController();
    let finished = false;
    res.on('close', () => { if (!finished) ac.abort(); });     // the learner interrupted (or the connection dropped): stop the model

    const rr = replyReader();
    const sent = [];
    let blocked = false;
    const flush = (final) => {
      if (blocked || ac.signal.aborted) return;
      const upto = (final ? rr.text : finishedPart(rr.text)).slice(0, 1200);
      if (!upto.trim()) return;
      if (unsafeText(upto)) { blocked = true; ac.abort(); return; }           // never send an unsafe sentence; the turn ends degraded
      const pieces = readyPieces(upto, final, rr.text.length > upto.length && rr.text.slice(upto.length).trim() !== '');
      for (let k = sent.length; k < pieces.length; k++) {
        sent.push(pieces[k]); send('piece', { i: k, text: pieces[k] });
        if (k < 3) prewarm([pieces[k]], ci.lang, ci.voice, 1);                 // the speech server starts on it before the phone asks
      }
    };

    const t0 = Date.now();
    let r;
    try {
      r = await llmStream(ci.messages, { maxTokens: 1200, task: ci.task, signal: ac.signal, onDelta: (d) => { rr.push(d); flush(rr.closed); } });
    } catch { r = { ok: false }; }
    finished = true;
    if (res.writableEnded || res.destroyed) return;             // interrupted: nothing more to send
    let body;
    if (blocked) { console.error('chat: model answer blocked by the safety check (stream)'); body = degradedChat(); }
    else if (!r?.ok) body = degradedChat();                     // why: in the server log (llm failed: ...)
    else body = chatAnswer(r.text, ci) || degradedChat();
    if (!body.degraded) {
      // the rest of the reply (and all of it when the model did not stream it inside a "reply" field): the phone speaks the same pieces as /api/chat
      const same = sent.every((p, k) => body.chunks[k] === p);
      if (same) for (let k = sent.length; k < body.chunks.length; k++) { sent.push(body.chunks[k]); send('piece', { i: k, text: body.chunks[k] }); }
    }
    // a degraded turn is given back, except one the safety check stopped
    if (body.degraded && !blocked && !ci.blocked) await refundUse(req, { billable: !!(r?.ok || r?.streamed) });
    send('meta', { ttftMs: Number.isFinite(r?.ttftMs) ? r.ttftMs : null, llmMs: Date.now() - t0, provider: r?.provider || null, model: r?.model || null, pieces: sent.length });
    send('done', body);
    res.end();
  });
}

// ---------------------------------------------------------------- admin "Voice speed" numbers (GET /api/admin/voice-speed, server/admin.js)
export const VOICE_TARGET_P95_MS = 1200;
export const PHASES = ['firstAudioMs', 'silenceMs', 'sttMs', 'replyMs', 'ttftMs', 'llmMs', 'ttsMs'];
/** Nearest-rank percentile of an ascending list (p in 0..100). null for an empty list. */
export function pct(sorted, p) { return sorted.length ? sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1] : null; }
const stat = (vals) => { const s = vals.slice().sort((a, b) => a - b); return { n: s.length, p50: pct(s, 50), p95: pct(s, 95) }; };
const IST = 5.5 * 3600000;
/**
 * The voice_turn events of the last `days` India days (today included), read from the raw event files: per phase n / p50 / p95 in ms, the same for
 * streaming on and off, and how many turns were degraded or interrupted. Counts and milliseconds only.
 */
export async function voiceSpeed(days, dir) {
  const vals = Object.fromEntries(PHASES.map((k) => [k, []]));
  const mode = { on: [], off: [] };
  let turns = 0; let degraded = 0; let cut = 0;
  const today = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(today - i * 86400000 + IST).toISOString().slice(0, 10);
    let text = '';
    try { text = await fs.promises.readFile(path.join(dir, `${day}.jsonl`), 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      if (!l.includes('"voice_turn"')) continue;
      let e; try { e = JSON.parse(l); } catch { continue; }
      if (e?.name !== 'voice_turn' || !e.props || typeof e.props !== 'object') continue;
      const p = e.props; turns++;
      if (p.degraded === true) degraded++;
      if (p.cut === true) cut++;
      for (const k of PHASES) if (Number.isFinite(p[k])) vals[k].push(p[k]);
      if (Number.isFinite(p.firstAudioMs)) mode[p.stream === true ? 'on' : 'off'].push(p.firstAudioMs);
    }
  }
  return {
    days, turns, degraded, cut, targetP95Ms: VOICE_TARGET_P95_MS,
    phases: Object.fromEntries(PHASES.map((k) => [k, stat(vals[k])])),
    stream: { on: stat(mode.on), off: stat(mode.off) },
  };
}
