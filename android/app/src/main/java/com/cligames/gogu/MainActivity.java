package com.cligames.gogu;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.crashlytics.FirebaseCrashlytics;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private volatile String pendingSpotifyCallback = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FirebaseCrashlytics crashlytics = FirebaseCrashlytics.getInstance();
        crashlytics.setCrashlyticsCollectionEnabled(true);
        FirebaseAnalytics.getInstance(this).setAnalyticsCollectionEnabled(true);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new CrashlyticsBridge(crashlytics), "GoguNativeCrashlytics");
            webView.addJavascriptInterface(new NativeAuthBridge(), "GoguNativeAuth");
        }

        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if ("com.cligames.gogu".equalsIgnoreCase(data.getScheme())
                && "spotify-callback".equalsIgnoreCase(data.getHost())) {
            String callbackUrl = data.toString();
            pendingSpotifyCallback = callbackUrl;
            dispatchCallbackToWebView(callbackUrl);
        }
    }

    private void dispatchCallbackToWebView(String callbackUrl) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String js = "if (window.GoguSpotify && window.GoguSpotify.handleNativeRedirectUrl) { "
                + "window.GoguSpotify.handleNativeRedirectUrl(" + JSONObject.quote(callbackUrl) + "); }";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private class NativeAuthBridge {
        @JavascriptInterface
        public void openExternalAuthUrl(String url) {
            if (url == null || !url.startsWith("https://")) return;
            runOnUiThread(() -> {
                try {
                    Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(browserIntent);
                } catch (Exception e) {
                    FirebaseCrashlytics.getInstance().recordException(e);
                }
            });
        }

        @JavascriptInterface
        public String consumePendingSpotifyCallback() {
            String val = pendingSpotifyCallback;
            pendingSpotifyCallback = null;
            return val != null ? val : "";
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
