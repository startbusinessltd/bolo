// Community calls: signaling socket + WebRTC audio between two registered Bolo users.
// One call engine for the whole app (the lobby and the call screen are different routes), exposed as the `useCall` store.
// Protocol: CONTRACT-V4.md section 3. Only uid / username / avatar / lang / level of the other person ever arrive here.
import { motionValue } from 'framer-motion';
import { create } from 'zustand';
import { api } from './api';
import { API_BASE, authHeaders } from './config';
import { audioCtx } from './voice';

export interface Peer { uid: string; username: string; avatar: string; lang: string; level: string; }
export type MatchPref = 'any' | 'opposite' | 'same';
export interface FindOptions { lang: string; level: string; pref: MatchPref; mode: 'talk' | 'challenge'; }
export type CallStatus = 'idle' | 'connecting' | 'queued' | 'matched' | 'joining' | 'live' | 'ended' | 'error';
/** Why a call or search stopped. Server codes (CONTRACT-V4) plus local ones: MIC, OFFLINE, CONNECT_FAILED. */
export type CallError = '' | 'AUTH' | 'PROFILE_INCOMPLETE' | 'SUSPENDED' | 'RATE_LIMIT' | 'BUSY' | 'PREF_NEEDS_GENDER' | 'CALLS_OFF' | 'BAD_STATE' | 'MIC' | 'OFFLINE' | 'CONNECT_FAILED';
export interface EndedCall { callId: string; peer: Peer; seconds: number; reason: 'you' | 'peer' | 'drop' | 'timeout' | 'failed'; }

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
  /** Start looking for a partner. Call from a tap (asks for the microphone). */
  find: (o: FindOptions) => Promise<void>;
  cancel: () => void;
  accept: () => void;
  reject: () => void;
  /** Hang up. */
  end: () => void;
  /** Hang up and look for someone new with the same options. */
  next: () => void;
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
let timer = 0; let pinger = 0; let meter = 0; let dropTimer = 0; let expireTimer = 0;
let wantNext = false;
let closing = false;

const wsUrl = () => (API_BASE ? API_BASE.replace(/^http/, 'ws') : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`) + '/api/ws';
const send = (m: Record<string, unknown>) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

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
  clearInterval(timer); timer = 0; clearTimeout(dropTimer); dropTimer = 0; stopMeters();
  if (pc) { pc.onicecandidate = null; pc.ontrack = null; pc.onconnectionstatechange = null; try { pc.close(); } catch { /* closed */ } pc = null; }
  if (audioEl) { audioEl.srcObject = null; }
  pendingIce = []; earlySignals = [];
}
function freeMic() { mic?.getTracks().forEach((t) => t.stop()); mic = null; }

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
    if (st === 'connected') {
      clearTimeout(dropTimer); dropTimer = 0;
      if (useCall.getState().status !== 'live') {
        useCall.setState({ status: 'live', seconds: 0 });
        clearInterval(timer); timer = window.setInterval(() => useCall.setState((s) => ({ seconds: s.seconds + 1 })), 1000);
      }
    } else if (st === 'failed') {
      failCall();
    } else if (st === 'disconnected') {
      clearTimeout(dropTimer); dropTimer = window.setTimeout(failCall, 8000);     // a short network blip is forgiven
    }
  };
  // no audio path within 20 s (usually a strict NAT with no TURN server): give up instead of hanging
  dropTimer = window.setTimeout(() => { if (conn === pc && conn.connectionState !== 'connected') failCall(); }, 20000);
  if (initiator) {
    const offer = await conn.createOffer({ offerToReceiveAudio: true });
    await conn.setLocalDescription(offer);
    send({ t: 'signal', data: { sdp: conn.localDescription } });
  }
  for (const d of earlySignals.splice(0)) await onSignal(d);
}

function failCall() {
  const s = useCall.getState();
  if (s.status !== 'joining' && s.status !== 'live') return;
  const wasLive = s.status === 'live';
  send({ t: 'end' });
  closePeer(); freeMic();
  if (wasLive && s.peer) useCall.setState({ status: 'ended', ended: { callId: s.callId, peer: s.peer, seconds: s.seconds, reason: 'failed' } });
  else useCall.setState({ status: 'error', error: 'CONNECT_FAILED', peer: null });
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
  } catch { failCall(); }
}

type ServerMsg =
  | { t: 'ready'; uid: string; username: string } | { t: 'error'; code: CallError } | { t: 'queued'; waiting: number }
  | { t: 'matched'; callId: string; peer: Peer; expires: number } | { t: 'start'; callId: string; initiator: boolean; topic?: string }
  | { t: 'declined' } | { t: 'signal'; data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }
  | { t: 'ended'; callId: string; reason: 'you' | 'peer' | 'drop' | 'timeout'; seconds: number } | { t: 'pong' };

function onMessage(m: ServerMsg) {
  const s = useCall.getState();
  const searching = s.status === 'connecting' || s.status === 'queued' || s.status === 'matched';
  // a frame that was already on its way when the search was cancelled must not restart it
  if ((m.t === 'queued' || m.t === 'matched' || m.t === 'declined') && !searching) { if (m.t === 'matched') send({ t: 'cancel' }); return; }
  if (m.t === 'start' && !searching) { send({ t: 'end' }); return; }
  switch (m.t) {
    case 'queued': clearInterval(expireTimer); useCall.setState({ status: 'queued', waiting: m.waiting || 0, peer: null, callId: '', accepted: false, topic: '' }); break;
    case 'matched':
      useCall.setState({ status: 'matched', peer: m.peer, callId: m.callId, expires: m.expires || 15, accepted: false });
      clearInterval(expireTimer); expireTimer = window.setInterval(() => useCall.setState((x) => ({ expires: Math.max(0, x.expires - 1) })), 1000);
      break;
    case 'declined': clearInterval(expireTimer); useCall.setState({ status: 'queued', peer: null, callId: '', accepted: false }); break;
    case 'start':
      clearInterval(expireTimer);
      useCall.setState({ status: 'joining', callId: m.callId, topic: m.topic || '', seconds: 0, ended: null });
      void startPeer(m.initiator).catch(failCall);
      break;
    case 'signal': void onSignal(m.data); break;
    case 'ended': {
      const peer = s.peer; const seconds = s.status === 'live' ? Math.max(s.seconds, m.seconds || 0) : (m.seconds || 0);
      closePeer();
      // the server credits the call from its own call log (length included); only a call that really started is reported
      if (peer && m.callId && (s.status === 'live' || s.status === 'joining')) void api.track({ id: `c-${m.callId}`, kind: 'call', callId: m.callId, skill: 'conversation' });
      if (wantNext) { wantNext = false; useCall.setState({ status: 'queued', peer: null, callId: '', accepted: false, topic: '' }); }
      else if (peer && (s.status === 'live' || s.status === 'joining')) { freeMic(); useCall.setState({ status: 'ended', ended: { callId: m.callId, peer, seconds, reason: m.reason } }); }
      // `timeout` with no call running = the 15 s to accept ran out. The side that never tapped Accept is told so.
      else { freeMic(); useCall.setState({ status: 'idle', peer: null, callId: '', accepted: false, missed: s.status === 'matched' && m.reason === 'timeout' && !s.accepted }); }
      break;
    }
    case 'error':
      // also pushed unasked while searching / matched (calls switched off, profile no longer complete, suspended)
      clearInterval(expireTimer); closePeer(); freeMic();
      useCall.setState({ status: 'error', error: m.code || 'BAD_STATE', peer: null, callId: '', accepted: false });
      if (m.code === 'CALLS_OFF' || m.code === 'PROFILE_INCOMPLETE' || m.code === 'SUSPENDED') void api.me().catch(() => null);   // the profile changed on the server: refresh the local copy
      break;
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
    ws = sock; closing = false;
    const giveUp = window.setTimeout(() => { done(false); try { sock.close(); } catch { /* closed */ } }, 8000);
    sock.onopen = () => sock.send(JSON.stringify({ t: 'auth', token }));
    sock.onmessage = (e) => {
      let m: ServerMsg; try { m = JSON.parse(String(e.data)) as ServerMsg; } catch { return; }
      if (m.t === 'ready') { clearTimeout(giveUp); clearInterval(pinger); pinger = window.setInterval(() => send({ t: 'ping' }), 20000); return done(true); }
      if (m.t === 'error' && !settled) { clearTimeout(giveUp); useCall.setState({ status: 'error', error: m.code || 'AUTH' }); return done(false); }
      onMessage(m);
    };
    sock.onclose = (e) => {
      clearTimeout(giveUp); clearInterval(pinger); done(false);
      const current = ws === sock;
      if (current) { ws = null; ready = null; }
      if (closing) return;
      // 4001 = signed out, 4002 = replaced by a newer socket of this account: a clean stop, not a network error
      if (e.code === 4001 || e.code === 4002) {
        if (current) { clearInterval(expireTimer); closePeer(); freeMic(); useCall.setState({ status: 'idle', error: '', peer: null, callId: '', ended: null, accepted: false, missed: false, topic: '' }); }
        return;
      }
      const s = useCall.getState();
      if (s.status === 'live' && s.peer) { closePeer(); useCall.setState({ status: 'ended', ended: { callId: s.callId, peer: s.peer, seconds: s.seconds, reason: 'failed' } }); }
      else if (s.status !== 'idle' && s.status !== 'ended' && s.status !== 'error') { closePeer(); useCall.setState({ status: 'error', error: 'OFFLINE', peer: null }); }
    };
    sock.onerror = () => { /* onclose follows */ };
  });
  return ready;
}

export const useCall = create<CallState>()((set, get) => ({
  status: 'idle', error: '', waiting: 0, peer: null, callId: '', expires: 0, topic: '', seconds: 0, muted: false, speaker: true, accepted: false, missed: false, ended: null,

  find: async (o) => {
    const st = get().status;
    if (st === 'connecting' || st === 'queued' || st === 'matched' || st === 'joining' || st === 'live') return;
    lastFind = o; wantNext = false;
    set({ status: 'connecting', error: '', ended: null, peer: null, callId: '', muted: false, accepted: false, missed: false, topic: '' });
    audioCtx();                                                           // unlock audio inside the tap
    if (!audioEl) { audioEl = new Audio(); audioEl.autoplay = true; }
    try {
      if (!mic || !mic.active) mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch { if (get().status === 'connecting') set({ status: 'error', error: 'MIC' }); return; }
    if (get().status !== 'connecting') { freeMic(); return; }               // cancelled while the microphone prompt was open
    if (!(await connect())) { if (get().status === 'connecting') { freeMic(); set({ status: 'error', error: 'OFFLINE' }); } return; }
    if (get().status !== 'connecting') { freeMic(); return; }                            // cancelled while connecting
    send({ t: 'find', ...o });
  },
  cancel: () => { send({ t: 'cancel' }); clearInterval(expireTimer); closePeer(); freeMic(); set({ status: 'idle', peer: null, callId: '', accepted: false }); },
  accept: () => { if (get().status === 'matched' && !get().accepted) { send({ t: 'accept' }); set({ accepted: true }); } },
  reject: () => { if (get().status === 'matched') { send({ t: 'reject' }); clearInterval(expireTimer); set({ status: 'queued', peer: null, callId: '', accepted: false }); } },
  end: () => { const s = get(); if (s.status === 'live' || s.status === 'joining') { wantNext = false; send({ t: 'end' }); } },
  next: () => {
    const s = get();
    if (s.status === 'live' || s.status === 'joining') { wantNext = true; send({ t: 'next' }); }
    else if (lastFind) { set({ status: 'idle', ended: null }); void get().find(lastFind); }
  },
  toggleMute: () => { const muted = !get().muted; mic?.getAudioTracks().forEach((t) => { t.enabled = !muted; }); set({ muted }); },
  toggleSpeaker: () => { const speaker = !get().speaker; if (audioEl) audioEl.volume = speaker ? 1 : 0.25; set({ speaker }); },
  reset: () => {
    closing = true; wantNext = false; clearInterval(expireTimer);
    const s = get(); if (s.status === 'live' || s.status === 'joining') send({ t: 'end' }); else if (s.status === 'queued' || s.status === 'matched') send({ t: 'cancel' });
    closePeer(); freeMic();
    const sock = ws; ws = null; ready = null; window.setTimeout(() => { try { sock?.close(); } catch { /* closed */ } }, 150);
    set({ status: 'idle', error: '', peer: null, callId: '', ended: null, seconds: 0, accepted: false, missed: false, topic: '' });
  },
}));

/** The options of the last search (to prefill the lobby). */
export const lastFindOptions = () => lastFind;
