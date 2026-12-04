// Phase 4: sharing without typing. Android app: the native BoloShare plugin (android/.../BoloSharePlugin.java) opens the
// system share sheet (WhatsApp, LinkedIn, ...). Web: the Web Share API when the browser has it, else a download (image)
// or the clipboard (text). Never throws; says what happened.
import { Capacitor, registerPlugin } from '@capacitor/core';

interface BoloSharePlugin {
  shareImage(o: { base64: string; fileName: string; text?: string }): Promise<{ shown: boolean }>;
  shareText(o: { text: string }): Promise<{ shown: boolean }>;
}
let plugin: BoloSharePlugin | null = null;
try { plugin = registerPlugin<BoloSharePlugin>('BoloShare'); } catch { plugin = null; }
const native = () => !!plugin && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export type ShareResult = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed';

/** Share a PNG (data URL) with a caption. */
export async function shareImage(dataUrl: string, fileName: string, text: string): Promise<ShareResult> {
  try {
    if (native()) { await plugin!.shareImage({ base64: dataUrl, fileName, text }); return 'shared'; }
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], fileName, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try { await nav.share({ files: [file], text }); return 'shared'; } catch (e) { if ((e as Error)?.name === 'AbortError') return 'cancelled'; }
    }
    const a = document.createElement('a');
    a.href = dataUrl; a.download = fileName; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    return 'downloaded';
  } catch { return 'failed'; }
}

/** Share a short text (an invite link). */
export async function shareText(text: string): Promise<ShareResult> {
  try {
    if (native()) { await plugin!.shareText({ text }); return 'shared'; }
    if (navigator.share) {
      try { await navigator.share({ text }); return 'shared'; } catch (e) { if ((e as Error)?.name === 'AbortError') return 'cancelled'; }
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch { return 'failed'; }
}

/** Open a web page outside the app (LinkedIn, the certificate check page). */
export function openExternal(url: string) {
  try { window.open(url, '_blank', 'noopener,noreferrer'); } catch { /* nothing to do */ }
}
