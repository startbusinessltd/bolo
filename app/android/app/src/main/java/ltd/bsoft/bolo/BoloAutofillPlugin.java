package ltd.bsoft.bolo;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Handler;
import android.os.Looper;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.GetPhoneNumberHintIntentRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.phone.SmsRetriever;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Status;

/**
 * Zero-permission login helpers:
 *  - phoneHint(): Google's Phone Number Hint sheet (user taps one of their numbers).
 *  - startSmsConsent(): Google's SMS User Consent API (user taps "Allow" for ONE message).
 * No SMS permission is used or needed.
 */
@CapacitorPlugin(name = "BoloAutofill", requestCodes = { BoloAutofillPlugin.REQ_PHONE_HINT })
public class BoloAutofillPlugin extends Plugin {
    /** Request code for Google's phone-number sheet (it is started from an IntentSender, which Capacitor's own launcher cannot do). */
    public static final int REQ_PHONE_HINT = 9101;
    private static final long SMS_TIMEOUT_MS = 5 * 60 * 1000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private BroadcastReceiver smsReceiver;
    private PluginCall smsCall;
    private Runnable timeoutTask;

    // ---------------------------------------------------------------- phone hint

    @PluginMethod
    public void phoneHint(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity", "NO_ACTIVITY");
            return;
        }
        try {
            Identity.getSignInClient(activity)
                .getPhoneNumberHintIntent(GetPhoneNumberHintIntentRequest.builder().build())
                .addOnSuccessListener(pendingIntent -> {
                    try {
                        // Start Google's sheet directly from its IntentSender; the answer arrives in handleOnActivityResult.
                        saveCall(call);
                        activity.startIntentSenderForResult(pendingIntent.getIntentSender(), REQ_PHONE_HINT, null, 0, 0, 0);
                    } catch (Exception e) {
                        call.reject("Phone hint unavailable", "UNAVAILABLE");
                    }
                })
                .addOnFailureListener(e -> call.reject("Phone hint unavailable", "UNAVAILABLE"));
        } catch (Exception e) {
            call.reject("Phone hint unavailable", "UNAVAILABLE");
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        super.handleOnActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_PHONE_HINT) return;
        PluginCall call = getSavedCall();
        if (call == null) return;
        Activity activity = getActivity();
        try {
            if (resultCode != Activity.RESULT_OK || data == null || activity == null) {
                call.reject("Cancelled", "CANCELLED");
            } else {
                String phone = Identity.getSignInClient(activity).getPhoneNumberFromIntent(data);
                JSObject ret = new JSObject();
                ret.put("phone", phone);
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Cancelled", "CANCELLED");
        } finally {
            freeSavedCall();
        }
    }

    // ---------------------------------------------------------------- SMS user consent

    @PluginMethod
    public void startSmsConsent(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity", "NO_ACTIVITY");
            return;
        }
        stopSms(true); // cancel + replace any previous listener
        call.setKeepAlive(true);
        smsCall = call;
        try {
            smsReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null || !SmsRetriever.SMS_RETRIEVED_ACTION.equals(intent.getAction())) return;
                    if (intent.getExtras() == null) return;
                    Status status = (Status) intent.getExtras().get(SmsRetriever.EXTRA_STATUS);
                    if (status == null) return;
                    if (status.getStatusCode() == CommonStatusCodes.SUCCESS) {
                        PluginCall c = smsCall;
                        Intent consent = intent.getParcelableExtra(SmsRetriever.EXTRA_CONSENT_INTENT);
                        if (c == null || consent == null) return;
                        // Receiver has done its job; the consent dialog result comes through the callback.
                        unregisterReceiver();
                        try {
                            startActivityForResult(c, consent, "smsConsentResult");
                        } catch (Exception e) {
                            finishSms("UNAVAILABLE", "SMS consent unavailable");
                        }
                    } else if (status.getStatusCode() == CommonStatusCodes.TIMEOUT) {
                        finishSms("TIMEOUT", "Timed out");
                    }
                }
            };
            ContextCompat.registerReceiver(
                activity,
                smsReceiver,
                new IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION),
                SmsRetriever.SEND_PERMISSION,
                null,
                ContextCompat.RECEIVER_EXPORTED
            );
            SmsRetriever.getClient(activity)
                .startSmsUserConsent(null)
                .addOnFailureListener(e -> {
                    if (smsCall == call) finishSms("UNAVAILABLE", "SMS consent unavailable");
                });
            timeoutTask = () -> {
                if (smsCall == call) finishSms("TIMEOUT", "Timed out");
            };
            handler.postDelayed(timeoutTask, SMS_TIMEOUT_MS);
        } catch (Exception e) {
            finishSms("UNAVAILABLE", "SMS consent unavailable");
        }
    }

    @ActivityCallback
    private void smsConsentResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (smsCall != call) { // replaced or cancelled while the dialog was open
            return;
        }
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            String message = result.getData().getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE);
            if (message != null) {
                unregisterReceiver();
                smsCall = null;
                JSObject ret = new JSObject();
                ret.put("message", message);
                call.resolve(ret);
                call.release(getBridge());
                return;
            }
        }
        finishSms("CANCELLED", "Cancelled");
    }

    @PluginMethod
    public void cancelSmsConsent(PluginCall call) {
        stopSms(true);
        call.resolve();
    }

    // ---------------------------------------------------------------- helpers

    private void unregisterReceiver() {
        if (timeoutTask != null) {
            handler.removeCallbacks(timeoutTask);
            timeoutTask = null;
        }
        if (smsReceiver != null) {
            try {
                Activity a = getActivity();
                if (a != null) a.unregisterReceiver(smsReceiver);
            } catch (Exception ignored) {
                // already unregistered
            }
            smsReceiver = null;
        }
    }

    /** Stops listening. If rejectPending, the waiting JS call is rejected with CANCELLED. */
    private void stopSms(boolean rejectPending) {
        unregisterReceiver();
        PluginCall c = smsCall;
        smsCall = null;
        if (c != null && rejectPending) {
            c.reject("Cancelled", "CANCELLED");
            c.release(getBridge());
        }
    }

    private void finishSms(String code, String message) {
        unregisterReceiver();
        PluginCall c = smsCall;
        smsCall = null;
        if (c != null) {
            c.reject(message, code);
            c.release(getBridge());
        }
    }

    @Override
    protected void handleOnDestroy() {
        unregisterReceiver();
        smsCall = null;
        super.handleOnDestroy();
    }
}
