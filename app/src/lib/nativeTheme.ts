import { Capacitor, registerPlugin } from '@capacitor/core';

/** Native Android helper: colours the window behind the system bars and picks dark/light bar icons. Absent on the web. */
interface BoloThemePlugin {
  setTheme(opts: { dark: boolean }): Promise<void>;
}

let plugin: BoloThemePlugin | null = null;
try { plugin = registerPlugin<BoloThemePlugin>('BoloTheme'); } catch { plugin = null; }

let last: boolean | null = null;

/** Tells the Android shell whether the app is showing a dark theme. Safe everywhere: does nothing on the web / iOS; never throws. */
export function applyNativeTheme(dark: boolean): void {
  try {
    if (!plugin || last === dark) return;
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    last = dark;
    void plugin.setTheme({ dark }).catch(() => { /* cosmetic only */ });
  } catch { /* ignore */ }
}
