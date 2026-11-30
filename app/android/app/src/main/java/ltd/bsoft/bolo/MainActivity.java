package ltd.bsoft.bolo;

import android.graphics.Color;
import android.os.Bundle;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BoloAutofillPlugin.class);
        super.onCreate(savedInstanceState);

        // Dark app: dark window behind the system bars, light (white) bar icons.
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0B0B10"));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);

        // The tutor's voice (Web Audio / <audio>) must be able to start without a tap.
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);

        // Microphone: no code needed here. When the page calls getUserMedia({audio}), Capacitor's
        // BridgeWebChromeClient.onPermissionRequest asks for RECORD_AUDIO (+ MODIFY_AUDIO_SETTINGS) at
        // runtime and grants the WebView's AUDIO_CAPTURE request once the user allows it.
    }
}
