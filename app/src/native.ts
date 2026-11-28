// Android shell glue (Capacitor). Does nothing in a normal browser.
// Hardware back button: step back through the in-app history; leave the app on the root screens.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

/** Back on these screens leaves the app (there is nothing of this person behind them: `/login` after a sign-out only has screens that would bounce straight back to it). */
const ROOT_SCREENS = ['/', '/welcome', '/home', '/login'];

/** True inside the Android app, false in a browser. */
export const IS_APP = Capacitor.isNativePlatform();

if (IS_APP) {
  void App.addListener('backButton', ({ canGoBack }) => {
    const atRoot = ROOT_SCREENS.includes(window.location.pathname);
    if (atRoot || !canGoBack) void App.exitApp();
    else window.history.back();
  });
}

/** How to switch a blocked microphone back on: the app has no address bar, a browser has no app settings. */
export const MIC_BLOCKED_HELP = IS_APP
  ? 'Open your phone’s Settings, then Apps, Bolo, Permissions, and allow the Microphone. Then come back and try again.'
  : 'Tap the lock icon in your browser’s address bar, set Microphone to Allow, then try again.';
/** The same, in one short line. */
export const MIC_BLOCKED_SHORT = IS_APP ? 'Mic is off. Allow it in Settings, Apps, Bolo, Permissions.' : 'Mic is off. Allow it in your browser settings, then tap again.';
