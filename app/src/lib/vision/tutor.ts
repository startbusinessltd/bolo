// "Practise with Tutor": what the voice call is told about the scanned object. Words only, passed as navigation state (never in the address,
// never the photo). The call screen reads it with cameraTalk().
export interface CameraTalk { word: string; parts: string[]; asked: string }

const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f{}`"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');

export function cameraTalk(state: unknown): { word: string; note: string } | null {
  const c = (state as { camera?: Partial<CameraTalk> } | null)?.camera;
  const word = clean(c?.word, 60);
  if (!word) return null;
  const parts = (Array.isArray(c?.parts) ? c.parts : []).map((p) => clean(p, 40)).filter(Boolean).slice(0, 8);
  const asked = clean(c?.asked, 150);
  const note = `The learner just scanned an object with the camera: "${word}"${parts.length ? ` (visible parts: ${parts.join(', ')})` : ''}.`
    + `${asked ? ` They asked about it: "${asked}".` : ''} You cannot see the photo and must not say that you can. Start by asking them to describe it, then talk about it.`;
  return { word, note };
}
