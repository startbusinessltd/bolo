// FEAT-030: the certificate picture, drawn on the phone with a <canvas> (no image service). Portrait 1080 x 1350, the
// size WhatsApp status, Instagram and LinkedIn posts show without cropping. The honest note and the check link are part
// of the picture, so a shared copy always carries them. English text on the picture (it is shown to employers too).
import type { Cert } from './api';
import { langByCode } from '@/lib/data';

const W = 1080, H = 1350;
const FONT = "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Noto Sans Devanagari', system-ui, sans-serif";
const SKILLS: [keyof Cert['skills'], string][] = [['speaking', 'Speaking'], ['listening', 'Listening'], ['grammar', 'Grammar'], ['vocabulary', 'Vocabulary'], ['pronunciation', 'Pronunciation']];
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const niceDate = (d: string) => { const t = new Date(`${d}T00:00:00Z`); return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const prettyId = (id: string) => `${id.slice(0, 4)}-${id.slice(4)}`;

function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, weight = 800) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (ctx.measureText(text).width > max && s > 20);
}
function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  let line = '';
  for (const w of text.split(' ')) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
  return y + lh;
}
function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** The certificate as a PNG data URL. `name` may be '' (then no name line). */
export async function drawCertificate(cert: Cert, name: string): Promise<string> {
  try { await Promise.race([document.fonts?.load(`800 40px ${FONT}`), new Promise((r) => setTimeout(r, 1500))]); } catch { /* fallback fonts */ }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  // background
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#4B3BFF'); bg.addColorStop(0.55, '#7E66FF'); bg.addColorStop(1, '#0B1430');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.12; ctx.fillStyle = '#FFFFFF';
  ctx.beginPath(); ctx.arc(W - 90, 120, 260, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(80, H - 160, 200, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  // inner card border
  rounded(ctx, 48, 48, W - 96, H - 96, 48); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.stroke();

  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFD166'; ctx.font = `800 34px ${FONT}`;
  ctx.fillText('BOLO  ·  SPEAKING LEVEL', W / 2, 160);
  ctx.fillStyle = '#FFFFFF';
  let y = 250;
  if (name) { fit(ctx, name, W - 220, 64); ctx.fillText(name, W / 2, y); y += 40; }
  ctx.font = `600 30px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(`${langByCode(cert.lang).name} · ${niceDate(cert.date)}`, W / 2, y + 20);

  // level badge
  const by = y + 70;
  rounded(ctx, W / 2 - 220, by, 440, 300, 64);
  const badge = ctx.createLinearGradient(0, by, 0, by + 300); badge.addColorStop(0, '#FFD166'); badge.addColorStop(1, '#FFAE42');
  ctx.fillStyle = badge; ctx.fill();
  ctx.fillStyle = '#1B1440'; ctx.font = `900 170px ${FONT}`; ctx.fillText(cert.level, W / 2, by + 200);
  ctx.font = `800 28px ${FONT}`; ctx.fillText('CEFR LEVEL (ESTIMATE)', W / 2, by + 258);
  y = by + 370;
  ctx.fillStyle = '#FFFFFF'; ctx.font = `800 48px ${FONT}`; ctx.fillText(cert.levelName, W / 2, y);
  ctx.font = `700 36px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillText(`Bolo score ${cert.score} / 160`, W / 2, y + 60);

  // scale A1..C2
  const sx = 170, sw = W - 340, sy = y + 110;
  rounded(ctx, sx, sy, sw, 16, 8); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
  const pos = Math.max(0, Math.min(1, (cert.score - 10) / 150));
  rounded(ctx, sx, sy, Math.max(16, sw * pos), 16, 8); ctx.fillStyle = '#FFD166'; ctx.fill();
  ctx.font = `800 24px ${FONT}`;
  CEFR.forEach((lv, i) => { ctx.fillStyle = lv === cert.level ? '#FFD166' : 'rgba(255,255,255,0.6)'; ctx.fillText(lv, sx + (sw * i) / 5, sy + 52); });

  // skills
  let ky = sy + 100;
  ctx.textAlign = 'left';
  for (const [k, label] of SKILLS) {
    const v = Math.max(0, Math.min(100, Math.round(cert.skills[k] ?? 0)));
    ctx.fillStyle = '#FFFFFF'; ctx.font = `700 28px ${FONT}`; ctx.fillText(label, 170, ky);
    rounded(ctx, 450, ky - 20, 380, 14, 7); ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fill();
    rounded(ctx, 450, ky - 20, Math.max(14, 380 * (v / 100)), 14, 7); ctx.fillStyle = '#7CF2C9'; ctx.fill();
    ctx.textAlign = 'right'; ctx.fillStyle = '#FFFFFF'; ctx.fillText(String(v), W - 170, ky); ctx.textAlign = 'left';
    ky += 46;
  }

  // footer: ID, link, honest note
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF'; ctx.font = `700 28px ${FONT}`;
  ctx.fillText(`ID ${prettyId(cert.id)}  ·  ${cert.url.replace(/^https?:\/\//, '')}`, W / 2, ky + 30);
  ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = `500 24px ${FONT}`;
  wrap(ctx, 'Bolo practice level from a short AI speaking check. Not an official exam result or CEFR certificate.', W / 2, ky + 72, W - 240, 32);
  return c.toDataURL('image/png');
}

/** LinkedIn's own "add licence or certification" form, filled in (the learner only taps Save there). */
export function linkedInUrl(cert: Cert): string {
  const d = new Date(`${cert.date}T00:00:00Z`);
  const q = new URLSearchParams({
    startTask: 'CERTIFICATION_NAME', name: `Bolo speaking level ${cert.level} (practice, score ${cert.score}/160)`, organizationName: 'Bolo',   // i18n-ok: the certificate is English on purpose (shown to employers)
    issueYear: String(d.getUTCFullYear()), issueMonth: String(d.getUTCMonth() + 1), certUrl: cert.url, certId: prettyId(cert.id),
  });
  return `https://www.linkedin.com/profile/add?${q.toString()}`;
}
