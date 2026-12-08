package com.cligames.gogu;

import android.Manifest;
import android.accounts.AccountManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.getcapacitor.BridgeActivity;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.auth.AuthCredential;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.GoogleAuthProvider;
import com.google.firebase.crashlytics.FirebaseCrashlytics;

import org.json.JSONObject;

import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends BridgeActivity {
    private static final String CHANNEL_BADGES = "gogu_badges";
    private static final String CHANNEL_MATCH = "gogu_match_alerts";
    private static final int SUMMARY_NOTIFICATION_ID = 7000;

    private volatile String pendingSpotifyCallback = null;
    private CredentialManager credentialManager;
    private final Executor credExecutor = Executors.newSingleThreadExecutor();
    private final AtomicInteger notificationIdSeq = new AtomicInteger(7100);
    private final AtomicInteger unreadBadgeCount = new AtomicInteger(0);

    private ActivityResultLauncher<Intent> accountPickerLauncher;
    private ActivityResultLauncher<String> notificationPermissionLauncher;

    @Override
    protected void load() {
        // Attach all JS bridges BEFORE super.load() calls webView.loadUrl(...),
        // because Android WebView only exposes interfaces added before page load begins.
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        if (webView != null) {
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            FirebaseCrashlytics crashlytics = FirebaseCrashlytics.getInstance();
            webView.addJavascriptInterface(new CrashlyticsBridge(crashlytics), "GoguNativeCrashlytics");
            webView.addJavascriptInterface(new NativeAuthBridge(), "GoguNativeAuth");
            webView.addJavascriptInterface(new NativeGoogleSignInBridge(), "GoguNativeGoogleSignIn");
            webView.addJavascriptInterface(new NativeNotificationsBridge(), "GoguNativeNotifications");
        }
        super.load();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FirebaseCrashlytics crashlytics = FirebaseCrashlytics.getInstance();
        crashlytics.setCrashlyticsCollectionEnabled(true);
        FirebaseAnalytics.getInstance(this).setAnalyticsCollectionEnabled(true);

        credentialManager = CredentialManager.create(this);
        createNotificationChannels();

        accountPickerLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                        String email = result.getData().getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
                        if (email != null && !email.trim().isEmpty()) {
                            String cleanEmail = email.trim();
                            String displayName = cleanEmail.contains("@")
                                    ? cleanEmail.substring(0, cleanEmail.indexOf('@'))
                                    : cleanEmail;
                            try {
                                JSONObject payload = new JSONObject();
                                payload.put("ok", true);
                                payload.put("provider", "google-android-account");
                                payload.put("email", cleanEmail);
                                payload.put("name", displayName);
                                payload.put("googleId", "android-" + Integer.toHexString(cleanEmail.toLowerCase().hashCode()));
                                dispatchGoogleSignInResult(payload);
                            } catch (Exception e) {
                                dispatchGoogleSignInError("Account selection error: " + e.getMessage());
                            }
                            return;
                        }
                    }
                    dispatchGoogleSignInCancelled();
                }
        );

        notificationPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(),
                granted -> dispatchNotificationPermissionResult(Boolean.TRUE.equals(granted))
        );

        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm == null) return;

            NotificationChannel badgeChannel = new NotificationChannel(
                    CHANNEL_BADGES,
                    "Gogu Badges & Achievements",
                    NotificationManager.IMPORTANCE_HIGH
            );
            badgeChannel.setDescription("Official notifications and app icon badges when you unlock Gogu badges & card effects.");
            badgeChannel.setShowBadge(true);
            badgeChannel.enableLights(true);
            badgeChannel.setLightColor(Color.parseColor("#2B7FFF"));
            badgeChannel.enableVibration(true);
            nm.createNotificationChannel(badgeChannel);

            NotificationChannel matchChannel = new NotificationChannel(
                    CHANNEL_MATCH,
                    "Gogu Match & Turn Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            matchChannel.setDescription("Notifications and badge dots for Gogu multiplayer turns and invites.");
            matchChannel.setShowBadge(true);
            nm.createNotificationChannel(matchChannel);
        }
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

    private void dispatchGoogleSignInResult(JSONObject payload) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String js = "if (window.GoguGoogleAccount && window.GoguGoogleAccount.handleNativeGoogleSignInResult) { "
                + "window.GoguGoogleAccount.handleNativeGoogleSignInResult(" + payload.toString() + "); }";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void dispatchGoogleSignInCancelled() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", false);
            obj.put("cancelled", true);
            obj.put("error", "Google Sign-In was cancelled.");
            dispatchGoogleSignInResult(obj);
        } catch (Exception ignored) {}
    }

    private void dispatchGoogleSignInError(String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", false);
            obj.put("error", message != null ? message : "Google Sign-In failed.");
            dispatchGoogleSignInResult(obj);
        } catch (Exception ignored) {}
    }

    private void dispatchNotificationPermissionResult(boolean granted) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String js = "if (window.GoguNotifications && window.GoguNotifications.onPermissionResult) { "
                + "window.GoguNotifications.onPermissionResult(" + (granted ? "true" : "false") + "); }";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private String resolveWebClientId(String jsClientId) {
        if (jsClientId != null && !jsClientId.trim().isEmpty()) {
            return jsClientId.trim();
        }
        int resId = getResources().getIdentifier("default_web_client_id", "string", getPackageName());
        if (resId != 0) {
            String fromRes = getString(resId);
            if (fromRes != null && !fromRes.trim().isEmpty()) {
                return fromRes.trim();
            }
        }
        return "";
    }

    private void launchAndroidAccountChooser() {
        runOnUiThread(() -> {
            try {
                Intent picker = AccountManager.newChooseAccountIntent(
                        null,
                        null,
                        new String[]{"com.google"},
                        null,
                        null,
                        null,
                        null
                );
                accountPickerLauncher.launch(picker);
            } catch (Exception e) {
                FirebaseCrashlytics.getInstance().recordException(e);
                dispatchGoogleSignInError("Could not open Android Google Account chooser: " + e.getMessage());
            }
        });
    }

    private void launchCredentialManagerGoogleSignIn(String webClientId, boolean explicitButtonTap) {
        runOnUiThread(() -> {
            try {
                GetCredentialRequest.Builder reqBuilder = new GetCredentialRequest.Builder();
                if (explicitButtonTap) {
                    GetSignInWithGoogleOption signInOption = new GetSignInWithGoogleOption.Builder(webClientId)
                            .build();
                    reqBuilder.addCredentialOption(signInOption);
                } else {
                    GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                            .setFilterByAuthorizedAccounts(false)
                            .setServerClientId(webClientId)
                            .setAutoSelectEnabled(true)
                            .build();
                    reqBuilder.addCredentialOption(googleIdOption);
                }

                GetCredentialRequest request = reqBuilder.build();
                credentialManager.getCredentialAsync(
                        MainActivity.this,
                        request,
                        new CancellationSignal(),
                        credExecutor,
                        new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                            @Override
                            public void onResult(GetCredentialResponse result) {
                                handleCredentialResponse(result);
                            }

                            @Override
                            public void onError(@NonNull GetCredentialException e) {
                                if (e instanceof GetCredentialCancellationException) {
                                    dispatchGoogleSignInCancelled();
                                    return;
                                }
                                FirebaseCrashlytics.getInstance().log("CredentialManager fallback: " + e.getMessage());
                                if (explicitButtonTap) {
                                    // Fallback to Android OS Google account picker if Play Services Credential Manager isn't ready
                                    launchAndroidAccountChooser();
                                } else {
                                    dispatchGoogleSignInError(e.getMessage());
                                }
                            }
                        }
                );
            } catch (Exception e) {
                FirebaseCrashlytics.getInstance().recordException(e);
                if (explicitButtonTap) {
                    launchAndroidAccountChooser();
                } else {
                    dispatchGoogleSignInError(e.getMessage());
                }
            }
        });
    }

    private void handleCredentialResponse(GetCredentialResponse result) {
        try {
            Credential credential = result.getCredential();
            if (credential instanceof CustomCredential
                    && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                GoogleIdTokenCredential googleCred = GoogleIdTokenCredential.createFrom(credential.getData());
                String idToken = googleCred.getIdToken();
                String email = googleCred.getId();
                String displayName = googleCred.getDisplayName();
                Uri picUri = googleCred.getProfilePictureUri();

                try {
                    AuthCredential firebaseCred = GoogleAuthProvider.getCredential(idToken, null);
                    FirebaseAuth.getInstance().signInWithCredential(firebaseCred);
                } catch (Exception ignored) {
                    // Firebase Auth provider may not be toggled yet; still deliver verified Google ID credential
                }

                JSONObject payload = new JSONObject();
                payload.put("ok", true);
                payload.put("provider", "google-oauth");
                payload.put("email", email != null ? email : "");
                payload.put("name", displayName != null ? displayName : (email != null ? email.split("@")[0] : "Google Player"));
                payload.put("picture", picUri != null ? picUri.toString() : JSONObject.NULL);
                payload.put("idToken", idToken != null ? idToken : "");
                dispatchGoogleSignInResult(payload);
            } else {
                dispatchGoogleSignInError("Unsupported credential type returned by Google.");
            }
        } catch (Exception e) {
            FirebaseCrashlytics.getInstance().recordException(e);
            dispatchGoogleSignInError("Could not read Google credential: " + e.getMessage());
        }
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void postSystemNotification(String channelId, String title, String body, int badgeNumber, String openView) {
        if (!hasNotificationPermission()) return;
        runOnUiThread(() -> {
            try {
                Intent tapIntent = new Intent(MainActivity.this, MainActivity.class);
                tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                if (openView != null && !openView.isEmpty()) {
                    tapIntent.putExtra("open_view", openView);
                }
                int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent contentIntent = PendingIntent.getActivity(
                        MainActivity.this,
                        notificationIdSeq.get() + 1,
                        tapIntent,
                        pendingFlags
                );

                Bitmap largeIcon = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
                int count = Math.max(1, badgeNumber);

                NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, channelId)
                        .setSmallIcon(R.drawable.ic_stat_gogu)
                        .setLargeIcon(largeIcon)
                        .setColor(Color.parseColor("#2B7FFF"))
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                        .setPriority(CHANNEL_BADGES.equals(channelId)
                                ? NotificationCompat.PRIORITY_HIGH
                                : NotificationCompat.PRIORITY_DEFAULT)
                        .setCategory(NotificationCompat.CATEGORY_STATUS)
                        .setDefaults(NotificationCompat.DEFAULT_ALL)
                        .setNumber(count)
                        .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
                        .setAutoCancel(true)
                        .setContentIntent(contentIntent);

                NotificationManagerCompat.from(MainActivity.this)
                        .notify(notificationIdSeq.incrementAndGet(), builder.build());
            } catch (SecurityException ignored) {
                // Permission revoked between check and notify
            } catch (Exception e) {
                FirebaseCrashlytics.getInstance().recordException(e);
            }
        });
    }

    private class NativeGoogleSignInBridge {
        @JavascriptInterface
        public boolean hasWebClientId(String jsClientId) {
            return !resolveWebClientId(jsClientId).isEmpty();
        }

        @JavascriptInterface
        public void signIn(String jsClientId, boolean explicitButtonTap) {
            String webClientId = resolveWebClientId(jsClientId);
            if (!webClientId.isEmpty()) {
                launchCredentialManagerGoogleSignIn(webClientId, explicitButtonTap);
            } else if (explicitButtonTap) {
                launchAndroidAccountChooser();
            } else {
                // On startup auto-prompt without a Web Client ID yet, let the official startup modal present the button
                dispatchGoogleSignInError("NEEDS_USER_TAP");
            }
        }

        @JavascriptInterface
        public void signOut() {
            try {
                FirebaseAuth.getInstance().signOut();
            } catch (Exception ignored) {}
            try {
                credentialManager.clearCredentialStateAsync(
                        new ClearCredentialStateRequest(),
                        new CancellationSignal(),
                        credExecutor,
                        new CredentialManagerCallback<Void, ClearCredentialException>() {
                            @Override
                            public void onResult(Void result) {}

                            @Override
                            public void onError(@NonNull ClearCredentialException e) {}
                        }
                );
            } catch (Exception ignored) {}
        }
    }

    private class NativeNotificationsBridge {
        @JavascriptInterface
        public boolean isPermissionGranted() {
            return hasNotificationPermission();
        }

        @JavascriptInterface
        public void requestPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasNotificationPermission()) {
                runOnUiThread(() -> {
                    try {
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
                    } catch (Exception e) {
                        FirebaseCrashlytics.getInstance().recordException(e);
                    }
                });
            } else {
                dispatchNotificationPermissionResult(true);
            }
        }

        @JavascriptInterface
        public void notifyBadgeUnlocked(String badgeTitle, String badgeDescription, int badgeNumber) {
            int nextCount = badgeNumber > 0 ? badgeNumber : unreadBadgeCount.incrementAndGet();
            unreadBadgeCount.set(nextCount);
            String title = (badgeTitle != null && !badgeTitle.isEmpty())
                    ? "Badge Unlocked: " + badgeTitle
                    : "Gogu Badge Unlocked!";
            String body = (badgeDescription != null && !badgeDescription.isEmpty())
                    ? badgeDescription
                    : "You earned a new Gogu Google Account badge!";
            postSystemNotification(CHANNEL_BADGES, title, body, nextCount, "google");
        }

        @JavascriptInterface
        public void notifyMatchAlert(String title, String body, int badgeNumber) {
            int nextCount = badgeNumber > 0 ? badgeNumber : unreadBadgeCount.incrementAndGet();
            unreadBadgeCount.set(nextCount);
            postSystemNotification(
                    CHANNEL_MATCH,
                    title != null && !title.isEmpty() ? title : "Gogu Match Update",
                    body != null && !body.isEmpty() ? body : "It's your turn in Gogu!",
                    nextCount,
                    "table"
            );
        }

        @JavascriptInterface
        public void clearBadges() {
            unreadBadgeCount.set(0);
            runOnUiThread(() -> {
                try {
                    NotificationManagerCompat.from(MainActivity.this).cancelAll();
                } catch (Exception ignored) {}
            });
        }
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
