// FEAT-030: the shareable level certificate (/certificate). Made on the server from the stored level check; the picture
// is drawn here (src/lib/growth/certImage.ts) and shared with the share sheet. Tap only, no typing.
import { motion } from 'framer-motion';
import { Award, ExternalLink, Linkedin, Mic, RotateCcw, Share2, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Aurora, Button, Screen, Skeleton, item, stagger } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useStore } from '@/lib/store';
import { growthApi, useGrowth, type Cert } from '@/lib/growth/api';
import { drawCertificate, linkedInUrl } from '@/lib/growth/certImage';
import { openExternal, shareImage } from '@/lib/growth/share';
import { useGT } from '@/lib/growth/text';

type Stage = 'loading' | 'ready' | 'none' | 'fail';

export default function Certificate() {
  const g = useGT();
  const navigate = useNavigate();
  const flags = useGrowth();
  const storeName = useStore((s) => s.name);
  const minor = useStore((s) => s.ageGate && s.ageBand === '13-17');   // LinkedIn is for 16+: no LinkedIn button for 13-17
  const [stage, setStage] = useState<Stage>('loading');
  const [cert, setCert] = useState<Cert | null>(null);
  const [canIssue, setCanIssue] = useState(false);
  const [name, setName] = useState('');
  const [img, setImg] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    setStage('loading'); setNote('');
    try {
      const r = await growthApi.cert();
      if (!alive.current) return;
      setName((r.name || storeName || '').trim()); setCanIssue(r.canIssue);
      if (r.cert) { setCert(r.cert); setStage('ready'); } else setStage(r.canIssue ? 'ready' : 'none');
    } catch { if (alive.current) setStage('fail'); }
  }, [storeName]);
  useEffect(() => { void flags.load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (flags.certs) void load(); }, [flags.certs, load]);
  useEffect(() => {
    if (!cert) { setImg(''); return; }
    let on = true;
    drawCertificate(cert, name).then((u) => { if (on) setImg(u); }, () => { if (on) setImg(''); });
    return () => { on = false; };
  }, [cert, name]);

  const issue = async () => {
    setBusy(true); setNote('');
    try { const r = await growthApi.issueCert(); if (alive.current) { setCert(r.cert); setCanIssue(false); setStage('ready'); } }
    catch (e) { if (alive.current) { if (e instanceof ApiError && e.code === 'NO_LEVEL') setStage('none'); else setNote(g('cert.fail')); } }
    finally { if (alive.current) setBusy(false); }
  };
  const share = async () => {
    if (!cert || !img) return;
    const r = await shareImage(img, `bolo-level-${cert.level}.png`, g('cert.shareText', { level: cert.level, levelName: cert.levelName, score: cert.score, url: cert.url }));
    setNote(r === 'downloaded' ? g('cert.saved') : r === 'failed' ? g('cert.shareFail') : '');
  };

  if (flags.known && !flags.certs) return <Navigate to="/home" replace />;

  return (
    <Screen back title={g('cert.title')}
      footer={stage === 'ready' && cert ? (
        <div className="flex flex-col gap-2.5">
          {canIssue && <Button variant="soft" icon={<RotateCcw size={18} />} onClick={() => void issue()} disabled={busy} data-act="reissue">{g('cert.make')}</Button>}
          <Button icon={<Share2 size={20} />} onClick={() => void share()} disabled={!img} data-act="share">{g('cert.share')}</Button>
        </div>
      ) : stage === 'ready' ? <Button icon={<Award size={20} />} onClick={() => void issue()} disabled={busy} data-act="issue">{g('cert.make')}</Button>
        : stage === 'none' ? <Button icon={<Mic size={20} />} onClick={() => navigate('/assessment')}>{g('cert.takeCheck')}</Button>
          : stage === 'fail' ? <Button icon={<RotateCcw size={18} />} onClick={() => void load()}>{g('cert.retry')}</Button> : undefined}>
      <Aurora />
      <motion.div variants={stagger} initial="hidden" animate="show" className="pb-6 flex flex-col gap-4">
        <motion.div variants={item} className="font-display text-[12px] font-extrabold tracking-[0.1em] text-amber">{g('cert.eyebrow')}</motion.div>
        {stage === 'loading' || (!flags.known) ? (
          <div role="status" aria-label={g('cert.loading')} className="flex flex-col gap-3"><Skeleton className="w-full aspect-[4/5]" /><Skeleton className="h-4 w-3/4" /></div>
        ) : stage === 'fail' ? (
          <p role="alert" className="text-[15px] text-ink">{g('cert.fail')}</p>
        ) : stage === 'none' ? (
          <motion.div variants={item} className="glass rounded-[24px] p-5 flex flex-col items-center text-center gap-3">
            <span className="w-14 h-14 rounded-full grid place-items-center bg-amber/15 text-amber"><Award size={26} /></span>
            <p className="text-[15px] text-ink" data-state="no-level">{g('cert.noLevel')}</p>
          </motion.div>
        ) : !cert ? (
          <motion.div variants={item} className="glass rounded-[24px] p-5 flex flex-col items-center text-center gap-3">
            <span className="w-14 h-14 rounded-full grid place-items-center bg-amber/15 text-amber"><Award size={26} /></span>
            <p className="font-display font-extrabold text-[18px] text-ink">{g('cert.make')}</p>
            <p className="text-[14px] text-muted">{g('cert.makeSub')}</p>
          </motion.div>
        ) : (
          <>
            {canIssue && <motion.p variants={item} className="text-[14px] text-cyan font-semibold">{g('cert.newLevel')}</motion.p>}
            <motion.div variants={item} className="rounded-[24px] overflow-hidden shadow-glow bg-surface2">
              {img ? <img src={img} alt={g('cert.alt', { level: cert.level, score: cert.score })} className="w-full h-auto block" data-cert={cert.id} />
                : <Skeleton className="w-full aspect-[4/5]" />}
            </motion.div>
            <motion.div variants={item} className="glass rounded-[20px] p-4 flex gap-3 items-start">
              <ShieldCheck size={20} className="text-mint shrink-0 mt-0.5" aria-hidden />
              <div className="flex flex-col gap-1">
                <p className="text-[14px] text-ink" data-honest>{g('cert.honest')}</p>
                <p className="text-[13px] text-muted">{g('cert.idLine', { id: `${cert.id.slice(0, 4)}-${cert.id.slice(4)}` })}</p>
              </div>
            </motion.div>
            <motion.div variants={item} className={`grid gap-2.5 ${minor ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {!minor && <button onClick={() => openExternal(linkedInUrl(cert))} data-act="linkedin" className="min-h-[52px] rounded-[18px] glass flex items-center justify-center gap-2 px-3 text-[14px] font-bold text-ink">
                <Linkedin size={18} className="text-cyan shrink-0" /><span>{g('cert.linkedin')}</span>
              </button>}
              <button onClick={() => openExternal(cert.url)} data-act="check" className="min-h-[52px] rounded-[18px] glass flex items-center justify-center gap-2 px-3 text-[14px] font-bold text-ink">
                <ExternalLink size={18} className="text-cyan shrink-0" /><span>{g('cert.check')}</span>
              </button>
            </motion.div>
          </>
        )}
        {note && <p role="status" className="text-[14px] text-amber font-semibold">{note}</p>}
      </motion.div>
    </Screen>
  );
}
