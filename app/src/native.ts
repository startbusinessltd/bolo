// Android shell glue (Capacitor). Does nothing in a normal browser.
// Hardware back button: step back through the in-app history; leave the app on the root screens.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

const ROOT_SCREENS = ['/', '/welcome', '/home'];

if (Capacitor.isNativePlatform()) {
  void App.addListener('backButton', ({ canGoBack }) => {
    const atRoot = ROOT_SCREENS.includes(window.location.pathname);
    if (atRoot || !canGoBack) void App.exitApp();
    else window.history.back();
  });
}

export {};
