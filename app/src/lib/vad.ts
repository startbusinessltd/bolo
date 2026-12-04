// FEAT-022 Part 3: voice activity detection on the phone, so the learner can talk over Kai.
// Silero VAD v5 (ONNX, MIT) run by onnxruntime-web (WASM, one thread, no network). The runtime and the model are files
// of the app itself (/vad/, see vite.config.ts and public/vad/README.md) and are only fetched when a call starts.
// Anything wrong (old phone, no WebAssembly, the files do not load, too slow) = no voice detection: tap to interrupt as before.
import type * as Ort from 'onnxruntime-web';

/** Where the runtime and model are served from (inside the APK: the app's own origin). */
const BASE = `${import.meta.env.BASE_URL || '/'}vad/`;
export const VAD_FILES = { runtime: 'ort.wasm.bundle.min.mjs', wasm: 'ort-wasm-simd-threaded.wasm', model: 'silero_vad.onnx' };

export const RATE = 16000;
export const FRAME = 512;           // samples per frame at 16 kHz = 32 ms
export const CONTEXT = 64;          // Silero v5 reads the last 64 samples of the previous frame in front of each frame
const FRAME_MS = (FRAME / RATE) * 1000;
/** Average inference time (ms per frame) above which this phone is too slow: stop and fall back to tap. */
export const MAX_FRAME_MS = 20;
const SPEED_FRAMES = 30;            // frames measured (after a short warm-up) before deciding
const WARMUP_FRAMES = 3;

let broken: string | null = null;   // why the detector was switched off for the rest of this app run
/** Why voice detection is off on this phone ('' = it is not). */
export function vadOffReason(): string {
  if (broken) return broken;
  const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
  if (env.VITE_BARGE_IN === '0') return 'build';
  try { if (localStorage.getItem('bolo-barge-in') === 'off') return 'switch'; } catch { /* no storage */ }
  if (typeof WebAssembly !== 'object' || typeof WebAssembly.instantiate !== 'function') return 'wasm';
  const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { deviceMemory?: number } : null;
  if (nav?.deviceMemory !== undefined && nav.deviceMemory < 3) return 'memory';
  if (nav?.hardwareConcurrency !== undefined && nav.hardwareConcurrency < 4) return 'cores';
  if (typeof AudioContext === 'undefined' && !(window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext) return 'audio';
  return '';
}
/** May this phone try voice detection? False = tap to interrupt only. */
export const vadSupported = () => !vadOffReason();

// ---------------------------------------------------------------- pure frame logic (unit-tested in qa/v8-bargein.mjs)
/** Turns microphone audio at any rate into 16 kHz (box average over each output step; plenty for speech detection). */
export function makeResampler(inRate: number) {
  const step = inRate / RATE; let pos = 0; let acc = 0; let n = 0;
  return (input: Float32Array): Float32Array => {
    if (step === 1) return input.slice();
    const out: number[] = [];
    for (let i = 0; i < input.length; i++) {
      acc += input[i]; n++; pos += 1;
      if (pos >= step) { out.push(acc / n); acc = 0; n = 0; pos -= step; }
    }
    return Float32Array.from(out);
  };
}
/** Cuts 16 kHz audio into 512-sample frames, each with the 64 samples before it in front (576 values), in order. */
export function makeFramer(onFrame: (withContext: Float32Array, frame: Float32Array) => void) {
  let buf = new Float32Array(0); const ctx = new Float32Array(CONTEXT);
  return (input: Float32Array) => {
    const all = new Float32Array(buf.length + input.length); all.set(buf); all.set(input, buf.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) {
      const frame = all.subarray(at, at + FRAME);
      const x = new Float32Array(CONTEXT + FRAME); x.set(ctx); x.set(frame, CONTEXT);
      ctx.set(frame.subarray(FRAME - CONTEXT));
      onFrame(x, frame.slice());
    }
    buf = all.slice(at);
  };
}
export const frameRms = (f: Float32Array) => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i]; return Math.sqrt(s / (f.length || 1)); };
/** Too slow? `times` = ms per frame, in order. Undecided (null) until enough frames were measured. */
export function tooSlow(times: number[], maxMs = MAX_FRAME_MS): boolean | null {
  const t = times.slice(WARMUP_FRAMES, WARMUP_FRAMES + SPEED_FRAMES);
  if (t.length < SPEED_FRAMES) return null;
  return t.reduce((a, b) => a + b, 0) / t.length > maxMs;
}

export interface BargeFrame { prob: number; rms: number; out: number; }
/**
 * Decides "the learner is talking over Kai" from frames heard while Kai speaks. A frame counts when the speech probability is
 * high (higher while Kai's own voice is loud) AND the microphone is clearly louder than Kai's echo would make it. The echo is
 * learned on the fly while no one is talking over him: how loud the mic gets per unit of Kai's output level (all frames of his
 * first ~200 ms, then only frames that do not count as the learner). ~250 ms of counting frames (dips of up to 2 frames allowed) = barge-in.
 */
export function bargeDetector(o: { on?: number; onLoud?: number; loudOut?: number; needMs?: number; echoMargin?: number; minRms?: number } = {}) {
  const on = o.on ?? 0.6, onLoud = o.onLoud ?? 0.8, loudOut = o.loudOut ?? 0.3, need = Math.ceil((o.needMs ?? 250) / FRAME_MS);
  const margin = o.echoMargin ?? 3, minRms = o.minRms ?? 0.004;
  let run = 0, dip = 0, echo = 0, learned = 0;
  return {
    feed(f: BargeFrame): boolean {
      const settled = f.out <= 0.05 || learned >= 6;            // Kai just started: learn the echo for ~200 ms first
      const yes = settled && f.prob > (f.out > loudOut ? onLoud : on) && f.rms > Math.max(minRms, echo * f.out * margin);
      // learn the echo from Kai's sound alone (never from a stretch that may be the learner talking)
      if (f.out > 0.05 && !yes && !run) { learned++; const r = Math.min(1, f.rms / f.out); echo += (r - echo) * Math.max(0.03, 1 / learned); }
      if (yes) { run++; dip = 0; } else if (run && dip < 2) dip++; else { run = 0; dip = 0; }
      return run >= need;
    },
    /** A new stretch of Kai's speech: forget the half-counted run (the echo level is kept). */
    reset() { run = 0; dip = 0; },
    get echo() { return echo; },
  };
}

// ---------------------------------------------------------------- model
type OrtModule = typeof Ort;
let sessionP: Promise<{ ort: OrtModule; session: Ort.InferenceSession }> | null = null;
function loadModel() {
  if (!sessionP) {
    sessionP = (async () => {
      const ort = await import(/* @vite-ignore */ `${BASE}${VAD_FILES.runtime}`) as OrtModule;
      ort.env.wasm.numThreads = 1;             // the WebView has no cross-origin isolation: no threads
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = { wasm: `${BASE}${VAD_FILES.wasm}` };
      ort.env.logLevel = 'error';
      const session = await ort.InferenceSession.create(`${BASE}${VAD_FILES.model}`, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return { ort, session };
    })();
    sessionP.catch(() => { broken = 'load'; });
  }
  return sessionP;
}

// ---------------------------------------------------------------- live detector
export interface VadHandle {
  /** true once the model runs on this microphone; false when it could not (then nothing more happens: tap only) */
  ready: Promise<boolean>;
  stop(): void;
  /** The last ~`ms` of microphone audio at the context's own rate (kept so the learner's first words are not lost on a barge-in). */
  preroll(ms?: number): { samples: Float32Array; rate: number } | null;
}
export interface VadOptions {
  ctx: AudioContext;
  /** speech probability (0..1) and loudness (RMS) of every 32 ms frame */
  onFrame?: (prob: number, rms: number) => void;
  /** probability over 0.6 for ~250 ms (no echo logic: that is the caller's job) */
  onSpeechStart?: () => void;
  /**
   * Run the model only while this says true (the caller: while Kai speaks). Otherwise only the short pre-roll buffer is
   * kept, so a call costs no inference while the learner talks or Kai thinks. Each new active stretch starts fresh.
   * Without it the model runs on every frame.
   */
  active?: () => boolean;
  /** the detector stopped by itself: 'load' (files), 'slow' (phone too slow), 'audio' */
  onFail?: (why: string) => void;
}

const WORKLET = `class BoloVadTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) { this.buf.set(ch, this.n); this.n += ch.length; if (this.n >= 1024) { this.port.postMessage(this.buf.slice(0, this.n)); this.n = 0; } }
    return true;
  }
}
registerProcessor('bolo-vad-tap', BoloVadTap);`;
const workletReady = new WeakMap<AudioContext, Promise<boolean>>();
function addWorklet(ctx: AudioContext): Promise<boolean> {
  let p = workletReady.get(ctx);
  if (!p) {
    p = (async () => {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      try { await ctx.audioWorklet.addModule(url); return true; } catch { return false; } finally { URL.revokeObjectURL(url); }
    })();
    workletReady.set(ctx, p);
  }
  return p;
}

/** Start detecting speech on `stream`. Load failures, a slow phone or a stop() end it quietly (ready = false / onFail). */
export function startVad(stream: MediaStream, opts: VadOptions): VadHandle {
  const { ctx } = opts;
  let stopped = false; let failed = false;
  const nodes: AudioNode[] = [];
  const pre: Float32Array[] = []; let preLen = 0; const preMax = Math.ceil(ctx.sampleRate * 1.2);
  const queue: Float32Array[] = []; let busy = false;
  const times: number[] = []; let speechRun = 0; let quietRun = 0; let inSpeech = false;
  let state: Ort.Tensor | null = null; let sr: Ort.Tensor | null = null;
  let model: { ort: OrtModule; session: Ort.InferenceSession } | null = null;

  const stop = () => { if (stopped) return; stopped = true; queue.length = 0; for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } } };
  const fail = (why: string) => { if (failed || stopped) return; failed = true; if (why === 'slow' || why === 'load') broken = why; stop(); opts.onFail?.(why); };

  const step = async (x: Float32Array, frame: Float32Array) => {
    if (!model || !state || !sr) return;
    const t = performance.now();
    const r = await model.session.run({ input: new model.ort.Tensor('float32', x, [1, x.length]), state, sr });
    times.push(performance.now() - t);
    if (stopped) return;
    state = r.stateN as Ort.Tensor;                 // the model's memory carries on to the next frame
    const prob = (r.output.data as Float32Array)[0] ?? 0;
    const slow = tooSlow(times); if (slow) return fail('slow');
    opts.onFrame?.(prob, frameRms(frame));
    if (prob > 0.6) { speechRun++; quietRun = 0; if (!inSpeech && speechRun * FRAME_MS >= 250) { inSpeech = true; opts.onSpeechStart?.(); } }
    else if (prob < 0.35) { quietRun++; speechRun = 0; if (inSpeech && quietRun * FRAME_MS >= 300) inSpeech = false; }
  };
  const pump = async () => {
    if (busy) return; busy = true;
    try {
      while (queue.length && !stopped) {
        if (queue.length > 16) queue.splice(0, queue.length - 4);   // fell behind (phone busy): skip old frames, keep the latest
        const x = queue.shift() as Float32Array; const f = queue.shift() as Float32Array;
        await step(x, f);
      }
    } catch { fail('load'); }
    busy = false;
  };
  let resample = makeResampler(ctx.sampleRate);
  let framer = makeFramer((x, f) => { queue.push(x, f); });
  let wasActive = false;
  const onAudio = (chunk: Float32Array) => {
    if (stopped) return;
    pre.push(chunk); preLen += chunk.length; while (preLen - pre[0].length > preMax) preLen -= (pre.shift() as Float32Array).length;
    if (!model) return;
    const on = opts.active ? opts.active() : true;
    if (!on) { if (wasActive) { wasActive = false; queue.length = 0; } return; }   // nothing to detect now: buffer only
    if (!wasActive) {
      // a new stretch: forget the model's memory and any half frame from the last one
      wasActive = true;
      state = new model.ort.Tensor('float32', new Float32Array(2 * 1 * 128), [2, 1, 128]);
      speechRun = 0; quietRun = 0; inSpeech = false;
      resample = makeResampler(ctx.sampleRate); framer = makeFramer((x, f) => { queue.push(x, f); });
    }
    framer(resample(chunk)); void pump();
  };

  const ready = (async (): Promise<boolean> => {
    try {
      // the microphone tap first (it also fills the pre-roll while the model loads)
      const src = ctx.createMediaStreamSource(stream); nodes.push(src);
      if (await addWorklet(ctx)) {
        if (stopped) return false;
        const node = new AudioWorkletNode(ctx, 'bolo-vad-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
        node.port.onmessage = (e: MessageEvent<Float32Array>) => onAudio(e.data);
        const mute = ctx.createGain(); mute.gain.value = 0;        // keep the node pulled by the graph, silently
        src.connect(node); node.connect(mute); mute.connect(ctx.destination); nodes.push(node, mute);
      } else {
        const sp = ctx.createScriptProcessor(2048, 1, 1);
        sp.onaudioprocess = (e) => onAudio(e.inputBuffer.getChannelData(0).slice());
        const mute = ctx.createGain(); mute.gain.value = 0;
        src.connect(sp); sp.connect(mute); mute.connect(ctx.destination); nodes.push(sp, mute);
      }
    } catch { fail('audio'); return false; }
    try {
      const m = await loadModel();
      if (stopped) return false;
      model = m;
      state = new m.ort.Tensor('float32', new Float32Array(2 * 1 * 128), [2, 1, 128]);
      sr = new m.ort.Tensor('int64', BigInt64Array.from([BigInt(RATE)]), []);
      // one silent frame proves the model really runs here
      await m.session.run({ input: new m.ort.Tensor('float32', new Float32Array(CONTEXT + FRAME), [1, CONTEXT + FRAME]), state, sr: sr });
      return !stopped;
    } catch { fail('load'); return false; }
  })();

  return {
    ready, stop,
    preroll(ms = 600) {
      if (!preLen) return null;
      const want = Math.min(preLen, Math.round((ctx.sampleRate * ms) / 1000));
      const out = new Float32Array(want); let at = want;
      for (let i = pre.length - 1; i >= 0 && at > 0; i--) { const c = pre[i]; const take = Math.min(at, c.length); out.set(c.subarray(c.length - take), at - take); at -= take; }
      return { samples: out, rate: ctx.sampleRate };
    },
  };
}
