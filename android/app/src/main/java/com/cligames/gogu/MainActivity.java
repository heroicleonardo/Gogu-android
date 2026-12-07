package com.cligames.gogu;

import android.os.Bundle;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.crashlytics.FirebaseCrashlytics;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FirebaseCrashlytics crashlytics = FirebaseCrashlytics.getInstance();
        crashlytics.setCrashlyticsCollectionEnabled(true);
        FirebaseAnalytics.getInstance(this).setAnalyticsCollectionEnabled(true);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new CrashlyticsBridge(crashlytics), "GoguNativeCrashlytics");
        }
    }

    private static class CrashlyticsBridge {
        private final FirebaseCrashlytics crashlytics;

        CrashlyticsBridge(FirebaseCrashlytics crashlytics) {
            this.crashlytics = crashlytics;
        }

        @JavascriptInterface
        public void recordError(String message, String stack) {
            String msg = message != null ? message : "Unknown JS error";
            if (stack != null && !stack.isEmpty()) {
                crashlytics.log("JS stack: " + stack.substring(0, Math.min(stack.length(), 1000)));
            }
            crashlytics.recordException(new RuntimeException("JS: " + msg));
        }

        @JavascriptInterface
        public void log(String message) {
            if (message != null && !message.isEmpty()) {
                crashlytics.log(message);
            }
        }
    }
}
