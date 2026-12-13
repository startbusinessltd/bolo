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
