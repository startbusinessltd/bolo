package ltd.bsoft.bolo;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;

/**
 * Phase 4 growth (FEAT-030, FEAT-032): opens the Android share sheet (WhatsApp, LinkedIn, ...).
 *   shareImage({ base64, fileName, text }) : writes the PNG to the app cache (cache/shared/) and shares it through the
 *                                            existing FileProvider, with an optional caption.
 *   shareText({ text })                    : shares plain text (an invite link).
 * Resolves { shown: true } once the chooser is open; rejects with a short reason otherwise.
 */
@CapacitorPlugin(name = "BoloShare")
public class BoloSharePlugin extends Plugin {

    @PluginMethod
    public void shareImage(PluginCall call) {
        String data = call.getString("base64", "");
        String name = call.getString("fileName", "bolo.png");
        String text = call.getString("text", "");
        if (data == null || data.isEmpty()) { call.reject("NO_IMAGE"); return; }
        if (name == null || !name.matches("[A-Za-z0-9_-]{1,40}\\.png")) name = "bolo.png";
        try {
            int comma = data.indexOf(',');
            byte[] bytes = Base64.decode(comma >= 0 ? data.substring(comma + 1) : data, Base64.DEFAULT);
            File dir = new File(getContext().getCacheDir(), "shared");
            if (!dir.exists() && !dir.mkdirs()) { call.reject("NO_CACHE"); return; }
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(bytes); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("image/png");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.setClipData(ClipData.newRawUri("", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            open(call, send);
        } catch (Throwable e) {
            call.reject("SHARE_FAILED");
        }
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.isEmpty()) { call.reject("NO_TEXT"); return; }
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            open(call, send);
        } catch (Throwable e) {
            call.reject("SHARE_FAILED");
        }
    }

    private void open(PluginCall call, Intent send) {
        Intent chooser = Intent.createChooser(send, null);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(chooser);
                JSObject ret = new JSObject();
                ret.put("shown", true);
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject("SHARE_FAILED");
            }
        });
    }
}
