// Community calls: signaling socket + WebRTC audio between two registered Bolo users.
// One call engine for the whole app (the lobby and the call screen are different routes), exposed as the `useCall` store.
// Protocol: CONTRACT-V4.md section 3. Only uid / username / avatar / lang / level of the other person ever arrive here.
//
// How a call can stop, and where each way lands (every one goes through `finishCall`; nothing else leaves a call):
//   server `ended` (you / peer / drop / timeout) · audio path failed or lost (`failCall`) · audio never connected in 20 s ·
//   signaling socket lost · End / Next with no answer from the server in 4 s · an `error` frame during a call ·
//   the app was closed or reloaded during the call (restored on the next start, see the bottom of this file).
// A call whose audio really connected always ends on the summary (`status: 'ended'`) and is claimed from the server by
// its callId (lib/owed.ts keeps the claim until the server answers). A call whose audio never connected is not a call:
// it ends on an error screen that says so, and nothing is claimed.
// `idle`, `ended` and `error` never hold the microphone or a peer connection (enforced in one place, below the store).
import { uiLangOf } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { motionValue } from 'framer-motion';
import { create } from 'zustand';
import { api, cappedBy, whyFailed, type Capped } from './api';
import { API_BASE, authHeaders, serverIsOld } from './config';
import { flushOwed, onOwedSettled, owe, settle } from './owed';
import { audioCtx } from './voice';

export interface Peer { uid: string; username: string; avatar: string; lang: string; level: string; }
export type MatchPref = 'any' | 'opposite' | 'same';
/** `level`: a CEFR level, or '' when it was never measured (the server then matches with any level and shows none). */
export interface FindOptions { lang: string; level: string; pref: MatchPref; mode: 'talk' | 'challenge'; }
export type CallStatus = 'idle' | 'connecting' | 'queued' | 'matched' | 'joining' | 'live' | 'ended' | 'error';
/**
 * Why a call or search stopped. Server codes (CONTRACT-V4) plus local ones: MIC (permission refused), NO_MIC (no
 * microphone on the device), MIC_BUSY (it cannot be opened right now), CONNECT_FAILED (the audio path could not be
 * made), NO_START (the partner left before the audio was connected), and three honest reasons for "no call service":
 * OFFLINE (this phone has no connection), UNREACHABLE (no answer from Bolo: the phone's internet or the server, we
 * cannot tell), UNAVAILABLE (the server answers, so the internet is fine, but it has no call service right now).
 */
export type CallError = '' | 'AUTH' | 'PROFILE_INCOMPLETE' | 'SUSPENDED' | 'BANNED' | 'RATE_LIMIT' | 'BUSY' | 'PREF_NEEDS_GENDER' | 'CALLS_OFF' | 'BAD_STATE' | 'MIC' | 'NO_MIC' | 'MIC_BUSY' | 'OFFLINE' | 'UNREACHABLE' | 'UNAVAILABLE' | 'CONNECT_FAILED' | 'NO_START';
/** `failed`: the connection was lost on this side. `closed`: the app was closed or reloaded during the call. */
export interface EndedCall { callId: string; peer: Peer; seconds: number; reason: 'you' | 'peer' | 'drop' | 'timeout' | 'failed' | 'closed'; }
/**
 * What the server said about the finished call. `saving`: asked, no answer yet. `saved`: counted (`gained` XP, may be 0).
 * `later`: the server could not be reached; the claim is kept on this phone and sent again. `none`: the server has no such call.
 */
export interface CallCredit {
  callId: string; state: 'saving' | 'saved' | 'later' | 'none'; gained: number;
  /** the answer came from a repeated request: 0 may only mean "already counted" */
  again: boolean;
  /** XP earned today, after this call (for the daily-limit note) */
  todayXp: number;
  /** the daily limits the server named for this call ('calls', 'xp'); absent when it named none */
  capped?: Capped[];
}

/** 0..1 loudness of the other person / of your own microphone, for waveforms. */
export const remoteLevel = motionValue(0);
export const localLevel = motionValue(0);

interface CallState {
  status: CallStatus; error: CallError;
  /** people waiting in the same queue (from the server) */
  waiting: number;
  peer: Peer | null; callId: string;
  /** seconds left to accept a proposed match */
  expires: number;
  /** shared speaking prompt in challenge mode */
  topic: string;
  seconds: number; muted: boolean; speaker: boolean;
  /** true once you tapped accept and are waiting for the other side */
  accepted: boolean;
  /** the last proposed match ended because you did not answer in time (shown by the lobby; cleared by the next search) */
  missed: boolean;
  ended: EndedCall | null;
  /** the server's answer for the call in `ended` (null while there is no finished call) */
  credit: CallCredit | null;
  /** Start looking for a partner. Call from a tap (asks for the microphone). */
  find: (o: FindOptions) => Promise<void>;
  cancel: () => void;
  accept: () => void;
  reject: () => void;
  /** Hang up. */
  end: () => void;
  /** Hang up and look for someone new with the same options. */
  next: () => void;
  /** Language exchange (M10): join an invitation both people accepted. Asks for the microphone just now, then sends `xjoin`. Call from a tap. */
  xjoin: (invitationId: number, peer: Peer) => Promise<void>;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  /** Leave calls completely: closes the socket and frees the microphone. */
  reset: () => void;
}

let ws: WebSocket | null = null;
let ready: Promise<boolean> | null = null;
let pc: RTCPeerConnection | null = null;
let mic: MediaStream | null = null;
let audioEl: HTMLAudioElement | null = null;
let pendingIce: RTCIceCandidateInit[] = [];
type SignalData = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
let earlySignals: SignalData[] = [];      // signals that arrive while the connection is still being set up
let lastFind: FindOptions | null = null;
let timer = 0; let pinger = 0; let meter = 0; let dropTimer = 0; let expireTimer = 0; let ackTimer = 0;
let wantNext = false;
let endAsked = false;                     // End was tapped on this side (so "you ended it" stays true when both tap at once)
let everLive = false;                     // the audio of the current call really connected
let liveAt = 0; let joinAt = 0;
let findSeq = 0;

const ACK_MS = 4000;                      // End / Next are confirmed by the server; without an answer the call is closed here
const JOIN_MS = 20000;                    // no audio path in this time (usually a strict NAT with no TURN server): give up
const BLIP_MS = 8000;                     // a short network blip is forgiven
const inCall = (st: CallStatus) => st === 'joining' || st === 'live';
const isSearching = (st: CallStatus) => st === 'connecting' || st === 'queued' || st === 'matched';

const wsUrl = () => (API_BASE ? API_BASE.replace(/^http/, 'ws') : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`) + '/api/ws';
const send = (m: Record<string, unknown>) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
// ---- hooks for the language exchange (src/lib/exchange/call.ts). The call engine itself knows nothing about exchanges: it only passes every
// server frame to the tap, lets the exchange send its own frames, and lets it read the microphone level / stream.
let frameTap: ((m: Record<string, unknown>) => void) | null = null;
/** Every frame from the server goes to `fn` first (null removes it). */
export const setFrameTap = (fn: ((m: Record<string, unknown>) => void) | null) => { frameTap = fn; };
/** Send one frame on the call socket (false when there is none). */
export const sendFrame = (m: Record<string, unknown>): boolean => { if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(m)); return true; } return false; };
/** The live microphone stream (null when there is none): read-only use, for example short caption clips. */
export const micStream = (): MediaStream | null => mic;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
/** The other person exactly as the contract promises (five strings), or null when the frame holds no usable person. */
function peerOf(v: unknown): Peer | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  return str(p.uid) && str(p.username) ? { uid: str(p.uid), username: str(p.username), avatar: str(p.avatar), lang: str(p.lang), level: str(p.level) } : null;
}
/** The connection to the call service was lost: this phone is offline, or Bolo stopped answering (we cannot tell which side). */
const lostCode = (): CallError => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'OFFLINE' : 'UNREACHABLE');
/**
 * The signaling socket could not be opened. Which of the three is it: this phone is offline, no answer from Bolo, or
 * the server answers but has no call service (an older server, or the service is down)? Decided within 4 s.
 */
async function whyNoSocket(): Promise<CallError> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'OFFLINE';
  if (serverIsOld()) return 'UNAVAILABLE';
  const asked = api.me().then((): CallError => 'UNAVAILABLE', (e): CallError => { const k = whyFailed(e); return k === 'offline' ? 'OFFLINE' : k === 'unreachable' ? 'UNREACHABLE' : 'UNAVAILABLE'; });
  return Promise.race([asked, new Promise<CallError>((done) => { window.setTimeout(() => done('UNREACHABLE'), 4000); })]);
}

// ---- the call that is live right now, on disk: if the app is closed or reloaded mid-call, the next start still knows it
const LIVE_KEY = 'bolo-call-live';        // a `bolo-*` key: cleared with the account on sign-out
interface LiveNote { callId: string; peer: Peer; liveAt: number; seen: number; }
const noteLive = (n: LiveNote | null) => { try { if (n) localStorage.setItem(LIVE_KEY, JSON.stringify(n)); else localStorage.removeItem(LIVE_KEY); } catch { /* storage unavailable */ } };
const touchLive = () => { const s = useCall.getState(); if (s.status === 'live' && s.peer && s.callId) noteLive({ callId: s.callId, peer: s.peer, liveAt, seen: Date.now() }); };
function readLive(): LiveNote | null {
  try {
    const n = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null') as LiveNote | null;
    return n && typeof n.callId === 'string' && n.callId && n.peer && typeof n.peer.username === 'string' && typeof n.liveAt === 'number' && typeof n.seen === 'number' ? n : null;
  } catch { return null; }
}

function level(an: AnalyserNode, buf: Uint8Array<ArrayBuffer>) {
  an.getByteTimeDomainData(buf);
  let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
  return Math.min(1, Math.sqrt(s / buf.length) * 5);
}

function startMeters(remote: MediaStream) {
  stopMeters();
  try {
    const ac = audioCtx();
    const ra = ac.createAnalyser(); ra.fftSize = 512; ac.createMediaStreamSource(remote).connect(ra);
    const la = mic ? ac.createAnalyser() : null; if (la && mic) { la.fftSize = 512; ac.createMediaStreamSource(mic).connect(la); }
    const rb = new Uint8Array(ra.fftSize); const lb = new Uint8Array(512);
    const tick = () => { remoteLevel.set(level(ra, rb)); if (la) localLevel.set(useCall.getState().muted ? 0 : level(la, lb)); meter = requestAnimationFrame(tick); };
    tick();
  } catch { /* meters are decoration only */ }
}
function stopMeters() { cancelAnimationFrame(meter); meter = 0; remoteLevel.set(0); localLevel.set(0); }

function closePeer() {
  clearInterval(timer); timer = 0; clearTimeout(dropTimer); dropTimer = 0; clearTimeout(ackTimer); ackTimer = 0; stopMeters();
  if (pc) { pc.onicecandidate = null; pc.ontrack = null; pc.onconnectionstatechange = null; try { pc.close(); } catch { /* closed */ } pc = null; }
  if (audioEl) { audioEl.srcObject = null; }
  pendingIce = []; earlySignals = [];
}
function freeMic() { mic?.getTracks().forEach((t) => t.stop()); mic = null; }
/** A new call or a new search always starts with the microphone on: mute never carries over to the next person. */
function unmute() { mic?.getAudioTracks().forEach((t) => { t.enabled = true; }); }

/** Ask the server to count a finished call. The request is kept on this phone until the server has answered it. */
function claimCall(callId: string, delay: number) {
  const id = `c-${callId}`;
  owe({ id, kind: 'call', callId, skill: 'conversation' });
  // the claim only counts once the call has ended on the server too; if it has not yet, it is asked again shortly
  window.setTimeout(() => void settle(id).then((s) => { if (s.state === 'later') window.setTimeout(() => void flushOwed(), 2500); }), delay);
}
onOwedSettled((id, s) => {
  const c = useCall.getState().credit;
  if (!c || id !== `c-${c.callId}`) return;
  useCall.setState({ credit: s.state === 'done' ? { ...c, state: 'saved', gained: count(s.res.gained), again: s.again, todayXp: s.res.progress?.todayXp ?? 0, capped: cappedBy(s.res) ?? undefined } : { ...c, state: s.state === 'later' ? 'later' : 'none' } });
});

/**
 * The one way out of a call (`joining` / `live`). A call whose audio connected ends on the summary and is claimed;
 * one that never connected ends on `never` (an error code, or 'idle' when the person hung up while it was connecting).
 */
function finishCall(reason: EndedCall['reason'], opts: { seconds?: number; never?: CallError | 'idle' } = {}) {
  const s = useCall.getState();
  if (!inCall(s.status)) return;
  const lived = everLive && !!s.peer && !!s.callId;
  const mine = endAsked;
  closePeer(); freeMic(); clearInterval(expireTimer); noteLive(null);
  wantNext = false; endAsked = false; everLive = false;
  if (lived && s.peer) {
    const seconds = Math.max(s.seconds, opts.seconds || 0);
    useCall.setState({
      status: 'ended', error: '', accepted: false, muted: false,
      ended: { callId: s.callId, peer: s.peer, seconds, reason: mine && (reason === 'peer' || reason === 'drop') ? 'you' : reason },
      credit: { callId: s.callId, state: 'saving', gained: 0, again: false, todayXp: 0 },
    });
    claimCall(s.callId, opts.seconds === undefined ? 900 : 0);
    return;
  }
  const never = opts.never ?? 'CONNECT_FAILED';
  if (never === 'idle') useCall.setState({ status: 'idle', error: '', peer: null, callId: '', accepted: false, muted: false, topic: '', ended: null, credit: null });
  else useCall.setState({ status: 'error', error: never, peer: null, callId: '', accepted: false, muted: false, topic: '', ended: null, credit: null });
}

/** The audio path failed, was lost for too long, or could not be set up. The server is told, then the call is closed here. */
function failCall() {
  if (!inCall(useCall.getState().status)) return;
  send({ t: 'end' });
  finishCall('failed');
}

function goLive() {
  const s = useCall.getState();
  if (s.status !== 'joining') return;
  everLive = true; liveAt = Date.now();
  useCall.setState({ status: 'live', seconds: 0 });
  if (s.peer && s.callId) noteLive({ callId: s.callId, peer: s.peer, liveAt, seen: liveAt });
  clearInterval(timer);
  // the length is read from the clock, so a throttled background tab cannot make the timer run slow
  timer = window.setInterval(() => { const sec = Math.floor((Date.now() - liveAt) / 1000); useCall.setState({ seconds: sec }); if (sec % 5 === 0) touchLive(); }, 1000);
}

async function startPeer(initiator: boolean) {
  closePeer();
  const callId = useCall.getState().callId;
  const { iceServers } = await api.rtcConfig();
  const now = useCall.getState();
  if (now.callId !== callId || now.status !== 'joining') return;          // the call ended while the settings loaded
  const conn = new RTCPeerConnection({ iceServers });
  pc = conn;
  mic?.getAudioTracks().forEach((t) => { t.enabled = !useCall.getState().muted; conn.addTrack(t, mic as MediaStream); });
  conn.onicecandidate = (e) => { if (e.candidate) send({ t: 'signal', data: { candidate: e.candidate.toJSON() } }); };
  conn.ontrack = (e) => {
    const stream = e.streams[0] || new MediaStream([e.track]);
    if (!audioEl) { audioEl = new Audio(); audioEl.autoplay = true; }
    audioEl.srcObject = stream; audioEl.volume = useCall.getState().speaker ? 1 : 0.25;
    void audioEl.play().catch(() => { /* started from a tap, so this normally cannot fail */ });
    startMeters(stream);
  };
  conn.onconnectionstatechange = () => {
    if (conn !== pc) return;
    const st = conn.connectionState;
    if (st === 'connected') { clearTimeout(dropTimer); dropTimer = 0; if (!everLive) goLive(); }
    else if (st === 'failed' || st === 'closed') failCall();
    else if (st === 'disconnected' && everLive) { clearTimeout(dropTimer); dropTimer = window.setTimeout(failCall, BLIP_MS); }
  };
  dropTimer = window.setTimeout(() => { if (conn === pc && conn.connectionState !== 'connected') failCall(); }, Math.max(1000, JOIN_MS - (Date.now() - joinAt)));
  if (initiator) {
    const offer = await conn.createOffer({ offerToReceiveAudio: true });
    await conn.setLocalDescription(offer);
    send({ t: 'signal', data: { sdp: conn.localDescription } });
  }
  for (const d of earlySignals.splice(0)) await onSignal(d);
}

async function onSignal(data: SignalData) {
  const conn = pc;
  if (!conn) { if (useCall.getState().status === 'joining' && earlySignals.length < 60) earlySignals.push(data); return; }
  try {
    if (data.sdp) {
      await conn.setRemoteDescription(data.sdp);
      for (const c of pendingIce.splice(0)) await conn.addIceCandidate(c).catch(() => {});
      if (data.sdp.type === 'offer') {
        const answer = await conn.createAnswer(); await conn.setLocalDescription(answer);
        send({ t: 'signal', data: { sdp: conn.localDescription } });
      }
    } else if (data.candidate) {
      if (conn.remoteDescription) await conn.addIceCandidate(data.candidate).catch(() => {}); else pendingIce.push(data.candidate);
    }
  } catch { if (conn === pc) failCall(); }
}

type ServerMsg =
  | { t: 'ready'; uid: string; username: string } | { t: 'error'; code: CallError } | { t: 'queued'; waiting: number }
  | { t: 'matched'; callId: string; peer: Peer; expires: number } | { t: 'start'; callId: string; initiator: boolean; topic?: string }
  | { t: 'declined' } | { t: 'signal'; data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }
  | { t: 'ended'; callId: string; reason: 'you' | 'peer' | 'drop' | 'timeout'; seconds: number } | { t: 'pong' };

function onMessage(m: ServerMsg) {
  const s = useCall.getState();
  const searching = isSearching(s.status);
  // a frame that was already on its way when the search was cancelled must not restart it
  if ((m.t === 'queued' || m.t === 'matched' || m.t === 'declined') && !searching) { if (m.t === 'matched') send({ t: 'cancel' }); return; }
  if (m.t === 'start' && !searching) { send({ t: 'end' }); return; }
  switch (m.t) {
    case 'queued': clearInterval(expireTimer); useCall.setState({ status: 'queued', waiting: count(m.waiting), peer: null, callId: '', accepted: false, topic: '' }); break;
    case 'matched': {
      const peer = peerOf(m.peer);
      // a match without a usable person or call id cannot be shown or accepted: pass, the search goes on
      if (!peer || !str(m.callId)) { send({ t: 'reject' }); break; }
      useCall.setState({ status: 'matched', peer, callId: m.callId, expires: count(m.expires) || 15, accepted: false });
      clearInterval(expireTimer); expireTimer = window.setInterval(() => useCall.setState((x) => ({ expires: Math.max(0, x.expires - 1) })), 1000);
      break;
    }
    case 'declined': clearInterval(expireTimer); useCall.setState({ status: 'queued', peer: null, callId: '', accepted: false }); break;
    case 'start':
      clearInterval(expireTimer);
      wantNext = false; endAsked = false; everLive = false; joinAt = Date.now(); unmute();
      useCall.setState({ status: 'joining', callId: str(m.callId) || s.callId, topic: str(m.topic), seconds: 0, muted: false, ended: null, credit: null });
      void startPeer(m.initiator).catch(failCall);
      break;
    case 'signal': void onSignal(m.data); break;
    case 'ended': {
      // The server's word that a match or call is over. One that is already over here (this side noticed first, or both
      // ended at once) changes nothing on screen; it only means the claim for that call can be answered now.
      if (m.callId && s.callId && m.callId !== s.callId) { void flushOwed(); break; }
      if (s.status === 'matched') {
        // `timeout` with no call running = the 15 s to accept ran out. The side that never tapped Accept is told so.
        clearInterval(expireTimer); freeMic();
        useCall.setState({ status: 'idle', peer: null, callId: '', accepted: false, missed: m.reason === 'timeout' && !s.accepted });
      } else if (inCall(s.status)) {
        if (wantNext) {
          // Next person: the server has put this side back in the queue. The call that just ended is still claimed.
          const lived = everLive && !!s.callId;
          wantNext = false; endAsked = false; everLive = false;
          closePeer(); noteLive(null); unmute();
          if (lived) claimCall(s.callId, 0);
          useCall.setState({ status: 'queued', peer: null, callId: '', accepted: false, topic: '', seconds: 0, muted: false });
        } else {
          const st = pc?.connectionState;
          const lost = s.status === 'live' && (st === 'disconnected' || st === 'failed' || st === 'closed');      // our own audio path was already gone
          const slow = Date.now() - joinAt > JOIN_MS * 0.6;                                                       // never connected, and not for want of time
          finishCall(lost && m.reason !== 'timeout' ? 'failed' : m.reason, { seconds: count(m.seconds), never: m.reason === 'you' ? 'idle' : slow || m.reason === 'timeout' ? 'CONNECT_FAILED' : 'NO_START' });
        }
      } else void flushOwed();
      break;
    }
    case 'error': {
      const code = m.code || 'BAD_STATE';
      // BAD_STATE answers a step the server no longer expected. Outside a search that is a late frame about something
      // already over (both people ended at the same moment), never a reason to replace the screen.
      if (code === 'BAD_STATE' && !searching) break;
      if (inCall(s.status)) finishCall('failed', { never: code });
      else if (searching) { clearInterval(expireTimer); closePeer(); freeMic(); useCall.setState({ status: 'error', error: code, peer: null, callId: '', accepted: false }); }
      else break;
      // also pushed unasked while searching / matched (calls switched off, profile no longer complete, suspended)
      if (code === 'CALLS_OFF' || code === 'PROFILE_INCOMPLETE' || code === 'SUSPENDED' || code === 'BANNED') void api.me().catch(() => null);   // the profile changed on the server: refresh the local copy
      break;
    }
    default: break;
  }
}

/** Open and authenticate the signaling socket (shared by every call). Resolves false if it cannot be reached. */
function connect(): Promise<boolean> {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) && ready) return ready;
  const token = (authHeaders().Authorization || '').replace(/^Bearer /, '');
  ready = new Promise<boolean>((resolve) => {
    let settled = false; const done = (ok: boolean) => { if (!settled) { settled = true; resolve(ok); } };
    let sock: WebSocket;
    try { sock = new WebSocket(wsUrl()); } catch { return done(false); }
    ws = sock;
    const giveUp = window.setTimeout(() => { done(false); try { sock.close(); } catch { /* closed */ } }, 8000);
    sock.onopen = () => sock.send(JSON.stringify({ t: 'auth', token }));
    sock.onmessage = (e) => {
      if (ws !== sock) return;                                            // a socket that was already let go of
      let m: ServerMsg; try { m = JSON.parse(String(e.data)) as ServerMsg; } catch { return; }
      if (!m || typeof m !== 'object') return;                            // not a frame
      if (m.t === 'ready') { clearTimeout(giveUp); clearInterval(pinger); pinger = window.setInterval(() => send({ t: 'ping' }), 20000); void flushOwed(); return done(true); }
      if (m.t === 'error' && !settled) { clearTimeout(giveUp); if (useCall.getState().status === 'connecting') useCall.setState({ status: 'error', error: m.code || 'AUTH' }); return done(false); }
      try { frameTap?.(m as unknown as Record<string, unknown>); } catch { /* an exchange problem never breaks the call */ }
      onMessage(m);
    };
    sock.onclose = (e) => {
      clearTimeout(giveUp); done(false);
      // Only the socket in use speaks for the search or call on screen. One that `reset` already let go of (it closes a
      // moment later) must not be read as "the network was lost" by a search that started in the meantime.
      if (ws !== sock) return;
      clearInterval(pinger); ws = null; ready = null;
      const s = useCall.getState();
      // 4001 = signed out, 4002 = replaced by a newer socket of this account: a clean stop, not a network error
      const clean = e.code === 4001 || e.code === 4002;
      if (inCall(s.status) && e.code !== 4001 && (!clean || everLive)) finishCall('failed', { never: lostCode() });
      else if (clean) {
        clearInterval(expireTimer); closePeer(); freeMic(); noteLive(null); everLive = false;
        if (s.status !== 'ended') useCall.setState({ status: 'idle', error: '', peer: null, callId: '', ended: null, credit: null, accepted: false, missed: false, topic: '' });
      } else if (isSearching(s.status)) { clearInterval(expireTimer); closePeer(); freeMic(); useCall.setState({ status: 'error', error: lostCode(), peer: null, callId: '', accepted: false }); }
    };
    sock.onerror = () => { /* onclose follows */ };
  });
  return ready;
}

/** Which microphone problem this is: refused, not there, or not usable right now. */
function micError(e: unknown): CallError {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'NO_MIC';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'MIC_BUSY';
  return 'MIC';
}

export const useCall = create<CallState>()((set, get) => ({
  status: 'idle', error: '', waiting: 0, peer: null, callId: '', expires: 0, topic: '', seconds: 0, muted: false, speaker: true, accepted: false, missed: false, ended: null, credit: null,

  find: async (o) => {
    const st = get().status;
    if (isSearching(st) || inCall(st)) return;
    const my = ++findSeq;
    lastFind = o; wantNext = false; endAsked = false;
    set({ status: 'connecting', error: '', ended: null, credit: null, peer: null, callId: '', muted: false, accepted: false, missed: false, topic: '' });
    audioCtx();                                                           // unlock audio inside the tap
    if (!audioEl) { audioEl = new Audio(); audioEl.autoplay = true; }
    const current = () => my === findSeq && get().status === 'connecting';
    if (!navigator.mediaDevices?.getUserMedia) { if (current()) set({ status: 'error', error: 'NO_MIC' }); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { if (current()) set({ status: 'error', error: micError(e) }); return; }
    // cancelled (or replaced by a newer search) while the microphone prompt was open: this stream is nobody's, so close it
    if (!current()) { stream.getTracks().forEach((t) => t.stop()); return; }
    freeMic(); mic = stream;
    if (!(await connect())) {
      if (!current()) return;                                             // cancelled, or the server already said why (an `error` frame)
      freeMic();                                                          // nothing to record for while the reason is worked out
      const why = await whyNoSocket();
      if (current()) set({ status: 'error', error: why });
      return;
    }
    if (!current()) return;                                               // cancelled while connecting
    send({ t: 'find', ...o, uiLang: uiLangOf(useStore.getState()) });
  },
  xjoin: async (invitationId, peer) => {
    const st = get().status;
    if (isSearching(st) || inCall(st)) return;
    const my = ++findSeq;
    wantNext = false; endAsked = false;
    set({ status: 'connecting', error: '', ended: null, credit: null, peer, callId: '', muted: false, accepted: false, missed: false, topic: '' });
    audioCtx();                                                           // unlock audio inside the tap
    if (!audioEl) { audioEl = new Audio(); audioEl.autoplay = true; }
    const current = () => my === findSeq && get().status === 'connecting';
    if (!navigator.mediaDevices?.getUserMedia) { if (current()) set({ status: 'error', error: 'NO_MIC' }); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { if (current()) set({ status: 'error', error: micError(e) }); return; }
    if (!current()) { stream.getTracks().forEach((t) => t.stop()); return; }
    freeMic(); mic = stream;
    if (!(await connect())) {
      if (!current()) return;
      freeMic();
      const why = await whyNoSocket();
      if (current()) set({ status: 'error', error: why });
      return;
    }
    if (!current()) return;
    send({ t: 'xjoin', invitationId });
  },
  cancel: () => { if (!isSearching(get().status)) return; findSeq++; send({ t: 'cancel' }); clearInterval(expireTimer); closePeer(); freeMic(); set({ status: 'idle', peer: null, callId: '', accepted: false }); },
  accept: () => { if (get().status === 'matched' && !get().accepted) { send({ t: 'accept' }); set({ accepted: true }); } },
  reject: () => { if (get().status === 'matched') { send({ t: 'reject' }); clearInterval(expireTimer); set({ status: 'queued', peer: null, callId: '', accepted: false }); } },
  end: () => {
    if (!inCall(get().status)) return;
    wantNext = false; endAsked = true; send({ t: 'end' });
    // the server confirms with `ended`; if it never answers, the person still gets the summary (never stuck, never dropped silently)
    clearTimeout(ackTimer); ackTimer = window.setTimeout(() => finishCall('you', { never: 'idle' }), ACK_MS);
  },
  next: () => {
    const s = get();
    if (inCall(s.status)) {
      wantNext = true; send({ t: 'next' });
      clearTimeout(ackTimer); ackTimer = window.setTimeout(() => finishCall('failed', { never: lostCode() }), ACK_MS);
    } else if (lastFind) { set({ status: 'idle', ended: null, credit: null }); void get().find(lastFind); }
  },
  toggleMute: () => { const muted = !get().muted; mic?.getAudioTracks().forEach((t) => { t.enabled = !muted; }); set({ muted }); },
  toggleSpeaker: () => { const speaker = !get().speaker; if (audioEl) audioEl.volume = speaker ? 1 : 0.25; set({ speaker }); },
  reset: () => {
    findSeq++; clearInterval(expireTimer);
    const s = get();
    if (inCall(s.status)) { send({ t: 'end' }); if (everLive && s.callId) claimCall(s.callId, 900); }       // leaving the screen still counts the call
    else if (s.status === 'queued' || s.status === 'matched') send({ t: 'cancel' });
    wantNext = false; endAsked = false; everLive = false;
    closePeer(); freeMic(); noteLive(null); clearInterval(pinger);
    // the socket is let go of first (so nothing it says later is taken for the next search), then closed once the last frame is out
    const sock = ws; ws = null; ready = null; window.setTimeout(() => { try { sock?.close(); } catch { /* closed */ } }, 150);
    set({ status: 'idle', error: '', peer: null, callId: '', ended: null, credit: null, seconds: 0, muted: false, accepted: false, missed: false, topic: '' });
  },
}));

// One rule for every terminal state, however it was reached: no microphone, no peer connection, no countdown.
useCall.subscribe((s, before) => {
  if (s.status === before.status) return;
  if (s.status === 'idle' || s.status === 'ended' || s.status === 'error') { clearInterval(expireTimer); closePeer(); freeMic(); }
});

if (typeof window !== 'undefined') {
  // The phone went offline in the middle of a search: nobody can be found without a connection, so the search stops
  // (microphone freed) and says why, instead of sitting there until the socket times out. A short blip is forgiven.
  window.addEventListener('offline', () => {
    window.setTimeout(() => {
      if (navigator.onLine !== false || !isSearching(useCall.getState().status)) return;
      findSeq++; clearInterval(expireTimer); clearInterval(pinger);
      const sock = ws; ws = null; ready = null;                           // let go of it first: its close is not news any more
      try { sock?.close(); } catch { /* closed */ }
      closePeer(); freeMic();
      useCall.setState({ status: 'error', error: 'OFFLINE', peer: null, callId: '', accepted: false });
    }, 4000);
  });
  // the page is going away mid-call: write down how long the call has been
  window.addEventListener('pagehide', touchLive);
  // The app was closed or reloaded during a live call. The call is over (the server ended it when the socket went):
  // claim it, and when it was only moments ago show its summary instead of a silent lobby.
  const note = readLive();
  if (note) {
    noteLive(null);
    claimCall(note.callId, 1500);
    if (Date.now() - note.seen < 30 * 60000) {
      useCall.setState({ status: 'ended', ended: { callId: note.callId, peer: note.peer, seconds: Math.max(0, Math.round((note.seen - note.liveAt) / 1000)), reason: 'closed' }, credit: { callId: note.callId, state: 'saving', gained: 0, again: false, todayXp: 0 } });
    }
  }
}

/** The options of the last search (to prefill the lobby). */
export const lastFindOptions = () => lastFind;
