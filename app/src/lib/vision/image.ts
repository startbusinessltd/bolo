// Gets a photo ready on the phone: turns it upright, shrinks it (longest side 1280 px) and saves it again as a JPEG (quality 0.8, lower if it is
// still over 1 MB). Drawing it again on a canvas drops the hidden data of the original, so the location (GPS) and the camera details never leave
// the phone. Nothing is written anywhere: the result is an in-memory Blob.
export const MAX_EDGE = 1280;
export const MAX_BYTES = 1024 * 1024;

type Source = Blob | HTMLVideoElement;
export class ImageProblem extends Error {
  kind: 'unreadable' | 'big';
  constructor(kind: 'unreadable' | 'big') { super(kind); this.kind = kind; }
}

async function toBitmap(src: Blob): Promise<{ draw: CanvasImageSource; w: number; h: number; done: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(src, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { draw: b, w: b.width, h: b.height, done: () => b.close() };
    } catch { /* fall back to an <img> below */ }
  }
  const url = URL.createObjectURL(src);
  try {
    const img = new Image();
    await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error('load')); img.src = url; });
    return { draw: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch { URL.revokeObjectURL(url); throw new ImageProblem('unreadable'); }
}

const encode = (c: HTMLCanvasElement, q: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q));

/** The size after scaling: the longest side at most `edge`, never bigger than the original. */
export const fit = (w: number, h: number, edge: number) => { const s = Math.min(1, edge / Math.max(w, h)); return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }; };

export async function prepareJpeg(src: Source, maxEdge = MAX_EDGE, maxBytes = MAX_BYTES): Promise<Blob> {
  let draw: CanvasImageSource; let w: number; let h: number; let done = () => {};
  if (src instanceof Blob) { const b = await toBitmap(src); draw = b.draw; w = b.w; h = b.h; done = b.done; }
  else { draw = src; w = src.videoWidth; h = src.videoHeight; }
  try {
    if (!w || !h) throw new ImageProblem('unreadable');
    let edge = maxEdge;
    for (let step = 0; step < 4; step++) {
      const d = fit(w, h, edge);
      const c = document.createElement('canvas'); c.width = d.w; c.height = d.h;
      const ctx = c.getContext('2d');
      if (!ctx) throw new ImageProblem('unreadable');
      ctx.drawImage(draw, 0, 0, d.w, d.h);
      for (const q of [0.8, 0.7, 0.6, 0.5]) {
        const blob = await encode(c, q);
        if (!blob) throw new ImageProblem('unreadable');
        if (blob.type === 'image/jpeg' && blob.size <= maxBytes) return blob;
      }
      edge = Math.round(edge * 0.75);                  // still too big: a smaller picture
    }
    throw new ImageProblem('big');
  } finally { done(); }
}
