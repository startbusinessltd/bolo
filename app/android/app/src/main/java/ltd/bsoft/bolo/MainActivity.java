package ltd.bsoft.bolo;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BoloAutofillPlugin.class);
        registerPlugin(BoloThemePlugin.class);
        registerPlugin(BoloSharePlugin.class);   // Phase 4: share sheet for the certificate image and friend invites
        super.onCreate(savedInstanceState);

        // Default is the light Sky theme: light window, dark bar icons. The web app calls BoloTheme.setTheme
        // as soon as it knows the real theme (light or dark), so the window and icons always follow it.
        BoloThemePlugin.apply(this, false);

        // The tutor's voice (Web Audio / <audio>) must be able to start without a tap.
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);

        // Microphone: no code needed here. When the page calls getUserMedia({audio}), Capacitor's
        // BridgeWebChromeClient.onPermissionRequest asks for RECORD_AUDIO (+ MODIFY_AUDIO_SETTINGS) at
        // runtime and grants the WebView's AUDIO_CAPTURE request once the user allows it.
    }
}
