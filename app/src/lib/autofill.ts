import { Capacitor, registerPlugin } from '@capacitor/core';

/** Native Android helpers (phone-number picker and SMS code reader). Absent on the web: every call then reports "unavailable". */
interface BoloAutofillPlugin {
  phoneHint(): Promise<{ phone: string }>;
  startSmsConsent(): Promise<{ message: string }>;
  cancelSmsConsent(): Promise<void>;
}

let plugin: BoloAutofillPlugin | null = null;
try { plugin = registerPlugin<BoloAutofillPlugin>('BoloAutofill'); } catch { plugin = null; }

export function autofillAvailable(): boolean {
  try { return !!plugin && Capacitor.isNativePlatform(); } catch { return false; }
}

/** Why the last `pickPhoneNumber()` returned nothing: the user closed the sheet, Android could not show it, or the number was not an Indian mobile. */
export type PhoneIssue = 'cancelled' | 'unavailable' | 'invalid' | null;
let lastIssue: PhoneIssue = null;
export const lastPhoneIssue = (): PhoneIssue => lastIssue;

/** Asks Android for the phone's own number. Returns a plain 10-digit Indian mobile number, or null (see `lastPhoneIssue`). Never throws. */
export async function pickPhoneNumber(): Promise<string | null> {
  lastIssue = null;
  if (!plugin || !autofillAvailable()) { lastIssue = 'unavailable'; return null; }
  try {
    const r = await plugin.phoneHint();
    const last10 = String(r?.phone ?? '').replace(/\D/g, '').slice(-10);
    if (/^[6-9]\d{9}$/.test(last10)) return last10;
    lastIssue = 'invalid';
    return null;
  } catch (e) {
    lastIssue = (e as { code?: string } | null)?.code === 'CANCELLED' ? 'cancelled' : 'unavailable';
    return null;
  }
}

/** Waits for one incoming SMS (the phone asks the user to allow it) and returns its 6-digit code, or null. Never throws. */
export async function waitForSmsCode(): Promise<string | null> {
  if (!plugin || !autofillAvailable()) return null;
  try {
    const r = await plugin.startSmsConsent();
    const m = String(r?.message ?? '').match(/(?<!\d)\d{6}(?!\d)/);
    return m ? m[0] : null;
  } catch { return null; }
}

/** Stops listening for the SMS. Safe to call at any time. */
export function stopSmsWatch(): void {
  if (!plugin || !autofillAvailable()) return;
  try { void plugin.cancelSmsConsent().catch(() => { /* nothing to cancel */ }); } catch { /* ignore */ }
}
