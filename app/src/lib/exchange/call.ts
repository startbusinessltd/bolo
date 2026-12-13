// The exchange side of a call (M10): everything the live call engine (lib/rtc.ts) does not know about a language exchange.
// It listens to the server frames through the engine's tap (xjoin_state, start with `exchange`, captions_state, caption, hint, xstate_ok),
// sends the exchange frames (consents, segment, talk numbers, shared hints) and keeps the on-screen state: plan, topic, captions, hints.
// Rules it keeps: nothing is recorded; talk time is a number measured on this phone from the microphone level; captions run only while BOTH
// said yes (captions_state.active); a caption or hint problem never ends the call; video is not offered (the engine is voice only).
import { create } from 'zustand';
import { API_BASE, authHeaders } from '@/lib/config';
import { localLevel, micStream, sendFrame, setFrameTap, useCall } from '@/lib/rtc';
import { exchangeApi, type Hint, type Plan, type PlanSegment } from '@/lib/exchange-api';

export type JoinState = 'idle' | 'joining' | 'waiting' | 'both' | 'expired' | 'not_ready';
export interface CapLine { seq: number; from: 'you' | 'peer'; text: string; translated: string }
export interface CapState { you: boolean; peer: boolean; active: boolean; why: string }
export interface XPrefs { hintsPref: 'off' | 'private' | 'end'; level: string; nativeLang: string; targetLang: string; sessionMin: number }
export interface LastCall { callId: string; uid: string; name: string; invitationId: number; topicCode: string | null }

interface XCall {
  // context chosen in the waiting room
  invitationId: number; role: 'inviter' | 'invitee'; peerUid: string; peerName: string; prefs: XPrefs;
  wantCaptions: boolean; wantShareHints: boolean;
  // from the server
  join: JoinState; plan: Plan | null; topicCode: string | null; captionsAvail: boolean; serverCallId: string;
  caps: CapState; capWhy: string; lines: CapLine[];
  segIndex: number; switchedAt: number;
  hints: Hint[]; hintsBusy: boolean; hintsNote: '' | 'off' | 'end' | 'fail' | 'none' | 'ai';
  shareHints: boolean; incoming: { text: string; at: number }[]; sharedSent: number;
  hintsUsed: number;
  // setup
  prepare: (c: { invitationId: number; role: 'inviter' | 'invitee'; peerUid: string; peerName: string; prefs: XPrefs; wantCaptions: boolean; wantShareHints: boolean }) => void;
  setCaptions: (on: boolean) => void;
  setShareHints: (on: boolean) => void;
  sendHint: (text: string) => void;
  askHints: (ai?: boolean) => Promise<void>;
  flushTalk: () => void;
  clear: () => void;
}

const EMPTY_CAPS: CapState = { you: false, peer: false, active: false, why: 'off' };
const LAST_KEY = 'bolo-exchange-last';

export const saveLastCall = (c: LastCall | null) => { try { if (c) sessionStorage.setItem(LAST_KEY, JSON.stringify(c)); else sessionStorage.removeItem(LAST_KEY); } catch { /* storage off */ } };
export function readLastCall(callId?: string): LastCall | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(LAST_KEY) || 'null') as LastCall | null;
    return v && typeof v.callId === 'string' && v.callId && (!callId || v.callId === callId) ? v : null;
  } catch { return null; }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// ---- talk time (numbers only): the microphone level above a small threshold counts as talking
let talkMs = 0; let turns = 0; let lastVoice = 0; let speaking = false; let heard = false;
let meterT = 0; let tickT = 0; let sendT = 0;
const TALK_LEVEL = 0.06; const METER_MS = 200; const TURN_GAP_MS = 1200;

function startLoops() {
  stopLoops();
  talkMs = 0; turns = 0; lastVoice = 0; speaking = false; heard = false;
  meterT = window.setInterval(() => {
    const c = useCall.getState();
    if (c.status !== 'live' || c.muted) { speaking = false; return; }
    const voice = localLevel.get() > TALK_LEVEL;
    const now = Date.now();
    if (voice) {
      talkMs += METER_MS; heard = true;
      if (!speaking && now - lastVoice > TURN_GAP_MS) turns += 1;
      speaking = true; lastVoice = now;
    } else if (now - lastVoice > 400) speaking = false;
  }, METER_MS);
  tickT = window.setInterval(onTick, 1000);
  sendT = window.setInterval(() => flushTalk(), 10000);
}
function stopLoops() { clearInterval(meterT); clearInterval(tickT); clearInterval(sendT); meterT = tickT = sendT = 0; stopClips(); }

function flushTalk() {
  const s = useCall.getState(); const x = useXCall.getState();
  if (!x.serverCallId || (s.status !== 'live' && s.status !== 'joining')) return;
  sendFrame({ t: 'xstate', callId: x.serverCallId, event: 'talk', data: { talkMs: Math.min(Math.round(talkMs), 4 * 3600000), turns: Math.min(turns, 5000), hintsUsed: Math.min(x.hintsUsed, 500), wordsSaved: 0 } });
}

/** The part of the plan for `sec` seconds into the call. */
export function segmentAt(plan: Plan | null, sec: number): number {
  if (!plan?.segments.length) return 0;
  let at = 0;
  plan.segments.forEach((s: PlanSegment, i) => { if (sec >= s.startSec) at = i; });
  return at;
}
function onTick() {
  const s = useCall.getState(); const x = useXCall.getState();
  if (s.status !== 'live' || !x.plan || !x.serverCallId) return;
  const i = segmentAt(x.plan, s.seconds);
  if (i !== x.segIndex) {
    useXCall.setState({ segIndex: i, switchedAt: Date.now() });
    sendFrame({ t: 'xstate', callId: x.serverCallId, event: 'segment', data: { index: i } });
  }
}

// ---- caption clips: short pieces of the speaker's OWN voice, only while captions are active, only when something was said, only when not muted
let clipRun = 0; let clipSeq = 0; let rec: MediaRecorder | null = null;
const CLIP_MS = 6000;
function stopClips() { clipRun += 1; try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { /* stopped */ } rec = null; }
function startClips() {
  stopClips();
  const run = clipRun;
  void (async () => {
    if (typeof MediaRecorder === 'undefined') { useXCall.setState({ capWhy: 'stt_off' }); return; }
    while (run === clipRun) {
      const stream = micStream();
      const x = useXCall.getState();
      if (!stream || !x.serverCallId || !x.caps.active) { await new Promise((r) => setTimeout(r, 600)); continue; }
      if (useCall.getState().muted) { await new Promise((r) => setTimeout(r, 600)); continue; }
      heard = false;
      const blob = await recordOnce(stream, run);
      if (run !== clipRun || !blob) continue;
      if (!heard || blob.size < 1500) continue;                 // silence: nothing is sent
      const ok = await postClip(blob, x.serverCallId);
      if (ok === 'stop') break;
    }
  })();
}
function recordOnce(stream: MediaStream, run: number): Promise<Blob | null> {
  return new Promise((done) => {
    try {
      const tracks = stream.getAudioTracks();
      if (!tracks.length) return done(null);
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported?.(m));
      const r = new MediaRecorder(new MediaStream(tracks), mime ? { mimeType: mime } : undefined);
      rec = r;
      const parts: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
      r.onstop = () => done(run === clipRun ? new Blob(parts, { type: r.mimeType || 'audio/webm' }) : null);
      r.onerror = () => done(null);
      r.start();
      window.setTimeout(() => { try { if (r.state !== 'inactive') r.stop(); } catch { /* stopped */ } }, CLIP_MS);
    } catch { done(null); }
  });
}
async function postClip(blob: Blob, callId: string): Promise<'ok' | 'stop'> {
  const fd = new FormData();
  fd.append('audio', blob, 'clip.webm');
  fd.append('callId', callId); fd.append('seq', String(clipSeq++)); fd.append('ms', String(CLIP_MS));
  const ctl = new AbortController(); const t = window.setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${API_BASE}/api/calls/captions`, { method: 'POST', headers: { ...authHeaders() }, body: fd, signal: ctl.signal });
    if (r.ok) return 'ok';
    // the server tells the phones why through captions_state; here only stop asking when it said so
    if (r.status === 403 || r.status === 404 || r.status === 429 || r.status === 503 || r.status === 502) return r.status === 502 ? 'ok' : 'stop';
    return 'ok';
  } catch { return 'ok'; } finally { window.clearTimeout(t); }
}

// ---- the frames of the exchange
function onFrame(m: Record<string, unknown>) {
  const x = useXCall.getState();
  switch (m.t) {
    case 'xjoin_state': {
      const state = str(m.state);
      if (state === 'waiting') useXCall.setState({ join: 'waiting' });
      else if (state === 'both_joined') useXCall.setState({ join: 'both' });
      else if (state === 'expired' || state === 'not_ready') {
        useXCall.setState({ join: state });
        if (useCall.getState().status === 'connecting') useCall.getState().cancel();             // the join is over: free the microphone and the waiting
      }
      break;
    }
    case 'start': {
      const ex = m.exchange as { invitationId?: number; topicCode?: string | null; plan?: Plan } | undefined;
      if (!ex) break;                                                                           // an ordinary community call: not ours
      const feat = m.features as { captions?: boolean } | undefined;
      const callId = str(m.callId);
      useXCall.setState({ serverCallId: callId, plan: ex.plan ?? null, topicCode: ex.topicCode ?? null, captionsAvail: feat?.captions === true, segIndex: 0, switchedAt: 0, caps: EMPTY_CAPS, capWhy: '', lines: [], hints: [], hintsNote: '', hintsUsed: 0, incoming: [], sharedSent: 0, join: 'both', shareHints: x.wantShareHints });
      saveLastCall({ callId, uid: x.peerUid, name: x.peerName, invitationId: x.invitationId, topicCode: ex.topicCode ?? null });
      startLoops(); startClips();
      // the choices made in the waiting room are told to the server now (a "yes" counts only when the partner says yes as well)
      if (x.wantShareHints) sendFrame({ t: 'xstate', callId, event: 'consent_hints', data: { on: true } });
      if (x.wantCaptions && feat?.captions === true) sendFrame({ t: 'captions', on: true });
      break;
    }
    case 'captions_state': {
      const caps: CapState = { you: m.you === true, peer: m.peer === true, active: m.active === true, why: str(m.why) };
      useXCall.setState({ caps, capWhy: caps.active ? '' : caps.why });
      break;
    }
    case 'caption': {
      const from = m.from === 'you' ? 'you' : 'peer';
      const line: CapLine = { seq: num(m.seq), from, text: str(m.text).slice(0, 500), translated: str(m.translated).slice(0, 600) };
      if (line.text) useXCall.setState((s) => ({ lines: [...s.lines, line].slice(-40) }));
      break;
    }
    case 'hint': {
      const text = str(m.text).slice(0, 200);
      if (text) useXCall.setState((s) => ({ incoming: [...s.incoming, { text, at: Date.now() }].slice(-5) }));
      break;
    }
    case 'ended': stopLoops(); break;
    default: break;
  }
}
setFrameTap(onFrame);

// the call engine left the call (any way): the loops stop
useCall.subscribe((s, before) => {
  if (s.status === before.status) return;
  if (s.status !== 'live' && s.status !== 'joining') stopLoops();
});

export const useXCall = create<XCall>()((set, get) => ({
  invitationId: 0, role: 'invitee', peerUid: '', peerName: '', prefs: { hintsPref: 'private', level: '', nativeLang: '', targetLang: '', sessionMin: 25 },
  wantCaptions: false, wantShareHints: false,
  join: 'idle', plan: null, topicCode: null, captionsAvail: false, serverCallId: '',
  caps: EMPTY_CAPS, capWhy: '', lines: [], segIndex: 0, switchedAt: 0,
  hints: [], hintsBusy: false, hintsNote: '', shareHints: false, incoming: [], sharedSent: 0, hintsUsed: 0,

  prepare: (c) => set({ ...c, join: 'joining', plan: null, topicCode: null, serverCallId: '', caps: EMPTY_CAPS, capWhy: '', lines: [], segIndex: 0, switchedAt: 0, hints: [], hintsNote: '', shareHints: c.wantShareHints, incoming: [], sharedSent: 0, hintsUsed: 0 }),

  setCaptions: (on) => {
    const x = get();
    set({ wantCaptions: on });
    if (x.serverCallId && useCall.getState().status === 'live') sendFrame({ t: 'captions', on });
  },
  setShareHints: (on) => {
    const x = get();
    set({ shareHints: on, wantShareHints: on });
    if (x.serverCallId) sendFrame({ t: 'xstate', callId: x.serverCallId, event: 'consent_hints', data: { on } });
  },
  sendHint: (text) => {
    const x = get();
    if (!x.serverCallId || !x.shareHints) return;
    if (sendFrame({ t: 'sharehint', callId: x.serverCallId, hint: text })) set({ sharedSent: x.sharedSent + 1 });
  },
  askHints: async (ai = false) => {
    const x = get();
    if (!x.serverCallId || x.hintsBusy) return;
    if (x.prefs.hintsPref === 'off') { set({ hintsNote: 'off' }); return; }
    set({ hintsBusy: true, hintsNote: '' });
    try {
      const a = await exchangeApi.hints({ callId: x.serverCallId, level: x.prefs.level || undefined, topicCode: x.topicCode, lastSegment: x.plan?.segments[x.segIndex]?.key, ...(ai ? { ai: true } : {}) });
      if (a.deferred) set({ hintsBusy: false, hintsNote: 'end', hints: [] });
      else set((s) => ({ hintsBusy: false, hints: a.hints, hintsNote: a.hints.length ? '' : 'none', hintsUsed: s.hintsUsed + 1 }));
    } catch { set({ hintsBusy: false, hintsNote: 'fail' }); }
  },
  flushTalk,
  clear: () => { stopLoops(); set({ join: 'idle', plan: null, topicCode: null, serverCallId: '', caps: EMPTY_CAPS, capWhy: '', lines: [], hints: [], incoming: [] }); },
}));
