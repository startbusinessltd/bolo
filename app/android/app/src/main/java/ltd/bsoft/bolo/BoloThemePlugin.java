package ltd.bsoft.bolo;

import android.app.Activity;
import android.graphics.Color;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Keeps the native window and the system-bar icons in step with the app theme.
 * setTheme({ dark }) : light = #ECF3FF window + dark icons; dark = #091024 window + white icons.
 * Never throws; if anything is missing it simply does nothing.
 */
@CapacitorPlugin(name = "BoloTheme")
public class BoloThemePlugin extends Plugin {
    static final String LIGHT_BG = "#ECF3FF";
    static final String DARK_BG = "#091024";

    /** Used by MainActivity for the first frame and by the JS call. Must run on the UI thread. */
    static void apply(Activity activity, boolean dark) {
        try {
            if (activity == null) return;
            Window window = activity.getWindow();
            if (window == null) return;
            int bg = Color.parseColor(dark ? DARK_BG : LIGHT_BG);
            window.getDecorView().setBackgroundColor(bg);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            if (bars != null) {
                bars.setAppearanceLightStatusBars(!dark);
                bars.setAppearanceLightNavigationBars(!dark);
            }
        } catch (Throwable ignored) {
            // cosmetic only
        }
    }

    @PluginMethod
    public void setTheme(final PluginCall call) {
        try {
            final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
            final Activity activity = getActivity();
            if (activity != null) activity.runOnUiThread(() -> apply(activity, dark));
        } catch (Throwable ignored) {
            // never fail the page
        }
        call.resolve();
    }
}
