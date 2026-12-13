// /camera: Smart Vision. States: loading, off (switch off), age (not an adult account), pending (no provider: explanation only, nothing is
// uploaded, no capture button), consent (the yes is kept by the server), capture (camera or gallery), live camera, denied, working (resize + upload),
// result (objects returned by the server only), error. The camera permission is asked only when the learner taps "Open camera".
// A photo is kept in memory while it is on screen and is dropped when the screen is left or another photo is taken.
import { AlertTriangle, Camera as CameraIcon, CameraOff, Image as ImageIcon, Loader2, ScanSearch, ShieldAlert, ShieldCheck, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aurora, Button, Card, EmptyState, Screen, Skeleton } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useStore } from '@/lib/store';
import { stopListening } from '@/lib/voice';
import { getStatus, library, problemOf, saveCameraConsent, scanPhoto, useVisionFlag, type Pause, type Refusal, type ScanProblem, type VisionResult, type VisionStatus } from '@/lib/vision/api';
import { ImageProblem, prepareJpeg } from '@/lib/vision/image';
import { useVT } from '@/lib/vision/text';
import type { VisionKey } from '@/locales/vision';
import ObjectLibrary from './ObjectLibrary';
import ResultView from './ResultView';

type Phase = 'loading' | 'off' | 'age' | 'pending' | 'unreachable' | 'consent' | 'capture' | 'live' | 'denied' | 'working' | 'result' | 'blocked' | 'error' | 'library';
const ERR: Record<Exclude<ScanProblem, 'pending' | 'consent'>, VisionKey> = { limit: 'vision.err.limit', budget: 'vision.err.budget', bad: 'vision.err.bad', big: 'vision.err.big', fail: 'vision.err.fail', offline: 'vision.err.offline', other: 'vision.err.other' };

const BLOCKED: Record<Exclude<Refusal, 'paused'>, VisionKey> = { adult: 'vision.blocked.adult', child: 'vision.blocked.child', violence: 'vision.blocked.violence', person: 'vision.blocked.person', document: 'vision.blocked.document' };

export default function Camera() {
  const navigate = useNavigate();
  const v = useVT();
  const learn = useStore((s) => s.learnLang);
  const explain = useStore((s) => s.explainLang);
  const [phase, setPhase] = useState<Phase>('loading');
  const [status, setStatus] = useState<VisionStatus | null>(null);
  const [step, setStep] = useState<'prepare' | 'upload'>('prepare');
  const [errKey, setErrKey] = useState<VisionKey>('vision.err.other');
  const [noCamera, setNoCamera] = useState(false);
  const [result, setResult] = useState<VisionResult | null>(null);
  const [block, setBlock] = useState<{ why: Refusal; paused?: Pause }>({ why: 'paused' });
  const [photo, setPhoto] = useState('');
  const [jpegBlob, setJpegBlob] = useState<Blob | null>(null);      // the scanned picture, for questions; dropped with the photo
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const busy = useRef(false);

  const stopCamera = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; }, []);
  const dropPhoto = useCallback(() => { setJpegBlob(null); setPhoto((u) => { if (u) URL.revokeObjectURL(u); return ''; }); }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopCamera(); stopListening(false); }; }, [stopCamera]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const load = useCallback(async () => {
    setPhase('loading');
    try {
      const s = await getStatus();
      if (!alive.current) return;
      setStatus(s);
      void useVisionFlag.getState().load(true);
      if (s.state === 'READY' && s.paused) { setBlock({ why: 'paused', paused: s.paused }); setPhase('blocked'); return; }
      setPhase(s.state === 'READY' ? (s.consented ? 'capture' : 'consent') : 'pending');
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiError && e.status === 404) setPhase('off');
      else if (e instanceof ApiError && e.status === 403) setPhase('age');
      else setPhase('unreachable');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openCamera = async () => {
    setNoCamera(false);
    if (!navigator.mediaDevices?.getUserMedia) { setNoCamera(true); setPhase('denied'); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s; setPhase('live');
    } catch (e) {
      if (!alive.current) return;
      setNoCamera((e as DOMException)?.name === 'NotFoundError' || (e as DOMException)?.name === 'OverconstrainedError');
      setPhase('denied');
    }
  };
  useEffect(() => {
    if (phase !== 'live' || !video.current || !stream.current) return;
    const el = video.current; el.srcObject = stream.current; void el.play().catch(() => { /* the user can tap Take photo anyway */ });
  }, [phase]);

  const submit = async (src: Blob | HTMLVideoElement) => {
    if (busy.current || !status || status.state !== 'READY') return;       // PENDING: nothing is ever uploaded
    busy.current = true; setStep('prepare'); setPhase('working');
    try {
      const jpeg = await prepareJpeg(src, status.limits.maxEdge, status.limits.maxBytes);
      stopCamera();
      if (!alive.current) return;
      setStep('upload');
      const res = await scanPhoto(jpeg, learn, explain);
      if (!alive.current) return;
      if (res.refused) { dropPhoto(); setResult(null); setBlock({ why: res.refused, paused: res.paused }); setPhase('blocked'); return; }   // the photo is not kept or shown
      library.add(res.objects.map((o) => ({ name: o.name, meaning: o.meanings[explain] || '', lang: learn })));
      setJpegBlob(jpeg);
      setPhoto((u) => { if (u) URL.revokeObjectURL(u); return URL.createObjectURL(jpeg); });
      setResult(res); setPhase('result');
    } catch (e) {
      stopCamera();
      if (!alive.current) return;
      if (e instanceof ImageProblem) { setErrKey(e.kind === 'big' ? 'vision.err.big' : 'vision.err.unreadable'); setPhase('error'); return; }
      const p = problemOf(e);
      if (p === 'pending') { setPhase('pending'); return; }
      if (p === 'consent') { setPhase('consent'); return; }
      setErrKey(ERR[p]); setPhase('error');
    } finally { busy.current = false; }
  };

  const [saving, setSaving] = useState(false);
  const [notSaved, setNotSaved] = useState(false);
  const answer = async (granted: boolean) => {
    if (saving) return;
    setSaving(true); setNotSaved(false);
    try {
      await saveCameraConsent(granted);
      if (alive.current) setPhase(granted ? 'capture' : 'consent');
    } catch { if (alive.current) setNotSaved(true); }
    finally { if (alive.current) setSaving(false); }
  };

  const again = () => {
    dropPhoto(); setResult(null); setPhase('capture');
    void getStatus().then((s) => { if (alive.current) setStatus(s); }).catch(() => { /* the numbers stay as they were */ });
  };
  const refused = (why: Refusal, paused?: Pause) => { dropPhoto(); setResult(null); setBlock({ why, paused }); setPhase('blocked'); };
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void submit(f); };
  const fileInput = <input ref={file} type="file" accept="image/*" className="hidden" onChange={onFile} data-vision="file" />;

  let body;
  if (phase === 'loading') body = <div className="space-y-3 pt-4" aria-busy="true" aria-label={v('vision.loading')}><Skeleton className="h-24" /><Skeleton className="h-40" /><p className="text-muted text-[14px] text-center">{v('vision.loading')}</p></div>;
  else if (phase === 'off') body = <EmptyState icon={<CameraOff size={26} />} title={`${v('vision.off.title')}. ${v('vision.off.body')}`} />;
  else if (phase === 'age') body = <EmptyState icon={<ShieldCheck size={26} />} title={`${v('vision.age.title')}. ${v('vision.age.body')}`} />;
  else if (phase === 'unreachable') body = <EmptyState icon={<WifiOff size={26} />} title={v('vision.unreachable')} action={v('vision.retry')} onAction={() => void load()} />;
  else if (phase === 'pending') body = (
    <Card className="mt-4 space-y-3" data-vision="pending">
      <div className="w-12 h-12 rounded-2xl grid place-items-center bg-amber/15 text-amber"><ScanSearch size={24} /></div>
      <h2 className="font-display font-extrabold text-[20px]">{v('vision.pending.title')}</h2>
      <p className="text-[15px] text-ink/90 leading-relaxed">{v('vision.pending.body')}</p>
      <p className="text-[13px] text-muted">{v('vision.pending.note')}</p>
    </Card>
  );
  else if (phase === 'consent') body = (
    <Card className="mt-4 space-y-3" data-vision="consent">
      <div className="w-12 h-12 rounded-2xl grid place-items-center bg-cyan/10 text-cyan"><ShieldCheck size={24} /></div>
      <h2 className="font-display font-extrabold text-[20px]">{v('vision.consent.title')}</h2>
      <p className="text-[15px] leading-relaxed">{v('vision.consent.body')}</p>
      <p className="text-[14px] text-amber">{v('vision.consent.rules')}</p>
      <p className="text-[14px] text-amber">{v('vision.consent.banned')}</p>
      <p className="text-[13px] text-muted">{v('vision.consent.keep')}</p>
      <button type="button" className="min-h-[44px] text-[14px] font-bold text-cyan underline" onClick={() => navigate('/privacy-notice')}>{v('vision.consent.notice')}</button>
      {notSaved && <p role="alert" className="text-[14px] text-rose">{v('vision.consent.failed')}</p>}
      <Button disabled={saving} onClick={() => void answer(true)} data-vision="agree">{v('vision.consent.agree')}</Button>
      <Button variant="ghost" onClick={() => history.back()}>{v('vision.consent.no')}</Button>
    </Card>
  );
  else if (phase === 'capture') body = (
    <div className="space-y-4 pt-4" data-vision="capture">
      <div><h2 className="font-display font-extrabold text-[22px] leading-tight">{v('vision.capture.title')}</h2><p className="mt-1 text-[14px] text-muted">{v('vision.capture.sub')}</p></div>
      <Button icon={<CameraIcon size={20} />} onClick={() => void openCamera()} data-vision="open-camera">{v('vision.capture.open')}</Button>
      <Button variant="soft" icon={<ImageIcon size={20} />} onClick={() => file.current?.click()} data-vision="choose">{v('vision.capture.choose')}</Button>
      {status?.left && <p className="text-[13px] text-center" data-vision="scans-left">{v('vision.capture.left', { n: status.left.scan })}</p>}
      <p className="text-[12.5px] text-muted text-center">{v('vision.capture.permNote')}</p>
      <ObjectLibrary mode="summary" onOpen={() => setPhase('library')} learn={learn} />
      <button type="button" disabled={saving} className="w-full min-h-[44px] text-[13px] text-muted underline" onClick={() => void answer(false)} data-vision="withdraw">{v('vision.consent.withdraw')}</button>
      {notSaved && <p role="alert" className="text-[14px] text-rose text-center">{v('vision.consent.failed')}</p>}
    </div>
  );
  else if (phase === 'live') body = (
    <div className="pt-3 space-y-3" data-vision="live">
      <div className="relative rounded-[24px] overflow-hidden bg-black aspect-[3/4]">
        <video ref={video} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-cover" />
      </div>
      <Button icon={<CameraIcon size={20} />} onClick={() => video.current && void submit(video.current)}>{v('vision.capture.take')}</Button>
      <Button variant="ghost" onClick={() => { stopCamera(); setPhase('capture'); }}>{v('vision.capture.close')}</Button>
    </div>
  );
  else if (phase === 'denied') body = (
    <Card className="mt-4 space-y-3" data-vision="denied">
      <div className="w-12 h-12 rounded-2xl grid place-items-center bg-rose/15 text-rose"><CameraOff size={24} /></div>
      <h2 className="font-display font-extrabold text-[20px]">{noCamera ? v('vision.nocamera') : v('vision.denied.title')}</h2>
      {!noCamera && <p className="text-[15px] leading-relaxed">{v('vision.denied.body')}</p>}
      <Button variant="soft" icon={<ImageIcon size={20} />} onClick={() => file.current?.click()}>{v('vision.capture.choose')}</Button>
      {!noCamera && <Button variant="ghost" onClick={() => void openCamera()}>{v('vision.denied.again')}</Button>}
      <Button variant="ghost" onClick={() => setPhase('capture')}>{v('vision.back')}</Button>
    </Card>
  );
  else if (phase === 'working') body = (
    <div className="flex flex-col items-center text-center gap-3 py-20" role="status" aria-live="polite" data-vision="working">
      <Loader2 size={34} className="text-cyan animate-spin" />
      <p className="font-display font-bold text-[18px]">{step === 'prepare' ? v('vision.work.prepare') : v('vision.work.upload')}</p>
      <p className="text-[13px] text-muted">{v('vision.work.privacy')}</p>
    </div>
  );
  else if (phase === 'blocked') body = (
    <Card className="mt-4 space-y-3" data-vision="blocked" data-why={block.why}>
      <div className="w-12 h-12 rounded-2xl grid place-items-center bg-rose/15 text-rose"><ShieldAlert size={24} /></div>
      <h2 className="font-display font-extrabold text-[20px]">{block.why === 'paused' ? v('vision.blocked.pausedTitle') : v('vision.blocked.title')}</h2>
      {block.why !== 'paused' && <p className="text-[15px] leading-relaxed">{v(BLOCKED[block.why])}</p>}
      {block.paused
        ? <p className="text-[15px] leading-relaxed text-amber" data-vision="paused">{block.paused.until ? v('vision.blocked.until', { time: new Date(block.paused.until).toLocaleString(explain === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }) : v('vision.blocked.review')}</p>
        : (block.why === 'adult' || block.why === 'violence') && <p className="text-[13px] text-muted">{v('vision.blocked.warn')}</p>}
      {!block.paused && <Button onClick={() => setPhase('capture')}>{v('vision.result.again')}</Button>}
      <Button variant={block.paused ? 'soft' : 'ghost'} onClick={() => navigate('/grievance')} data-vision="blocked-contact">{v('vision.blocked.contact')}</Button>
      <Button variant="ghost" onClick={() => setPhase('library')}>{v('vision.blocked.words')}</Button>
    </Card>
  );
  else if (phase === 'error') body = (
    <Card className="mt-4 space-y-3" data-vision="error">
      <div className="w-12 h-12 rounded-2xl grid place-items-center bg-rose/15 text-rose"><AlertTriangle size={24} /></div>
      <h2 className="font-display font-extrabold text-[20px]">{v('vision.err.title')}</h2>
      <p className="text-[15px] leading-relaxed">{v(errKey)}</p>
      <Button onClick={() => setPhase('capture')}>{v('vision.retry')}</Button>
    </Card>
  );
  else if (phase === 'library') body = <ObjectLibrary mode="full" onClose={() => setPhase(block.why === 'paused' || block.paused ? 'blocked' : 'capture')} learn={learn} />;
  else body = result ? <ResultView result={result} photo={photo} jpeg={jpegBlob} askLeft={status?.left?.ask ?? null} learn={learn} explain={explain} onAgain={again} onBlocked={refused} /> : null;

  return (
    <Screen back title={v('vision.title')}>
      <Aurora />
      {fileInput}
      <div className="pb-10">{body}</div>
    </Screen>
  );
}
