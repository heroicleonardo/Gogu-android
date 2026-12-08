package com.cligames.gogu;

import android.Manifest;
import android.accounts.AccountManager;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabsIntent;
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
import com.google.android.gms.common.AccountPicker;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.crashlytics.FirebaseCrashlytics;

import org.json.JSONObject;

import java.util.Collections;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends BridgeActivity {
    private static final String CHANNEL_BADGES = "gogu_badges";
    private static final String CHANNEL_MATCH_ALERTS = "gogu_match_alerts";
    private static final String DEFAULT_WEB_CLIENT_ID =
            "906539560513-mp3okrmcnb4a7ril4fbuj8gn0dchc4dq.apps.googleusercontent.com";

    private volatile String pendingSpotifyCallback = null;
    private final AtomicInteger signInSeq = new AtomicInteger(0);
    private CredentialManager credentialManager;
    private ActivityResultLauncher<Intent> accountPickerLauncher;
    private ActivityResultLauncher<String> notificationPermissionLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Register ActivityResultLaunchers BEFORE super.onCreate()/load() so they are always ready
        accountPickerLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                        String accountName = result.getData().getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
                        if (accountName != null && !accountName.trim().isEmpty()) {
                            try {
                                JSONObject obj = new JSONObject();
                                obj.put("ok", true);
                                obj.put("provider", "google-android-account");
                                obj.put("email", accountName.trim());
                                String fallbackName = accountName.contains("@")
                                        ? accountName.substring(0, accountName.indexOf('@'))
                                        : accountName;
                                obj.put("name", fallbackName);
                                dispatchGoogleSignInResult(obj);
                                return;
                            } catch (Exception ignored) {
                            }
                        }
                    }
                    dispatchGoogleSignInCancelled();
                }
        );

        notificationPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(),
                granted -> dispatchNotificationPermissionResult(Boolean.TRUE.equals(granted))
        );

        super.onCreate(savedInstanceState);

        try {
            FirebaseCrashlytics.getInstance().setCrashlyticsCollectionEnabled(true);
            FirebaseAnalytics.getInstance(this).setAnalyticsCollectionEnabled(true);
        } catch (Exception ignored) {
        }

        credentialManager = CredentialManager.create(this);
        createNotificationChannels();
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void load() {
        super.load();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setMediaPlaybackRequiresUserGesture(false);

            FirebaseCrashlytics crashlytics = null;
            try {
                crashlytics = FirebaseCrashlytics.getInstance();
            } catch (Exception ignored) {
            }

            webView.addJavascriptInterface(new CrashlyticsBridge(crashlytics), "GoguNativeCrashlytics");
            webView.addJavascriptInterface(new NativeAuthBridge(), "GoguNativeAuth");
            webView.addJavascriptInterface(new NativeGoogleSignInBridge(), "GoguNativeGoogleSignIn");
            webView.addJavascriptInterface(new NativeNotificationsBridge(), "GoguNativeNotifications");
        }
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
        if (data != null && "com.cligames.gogu".equalsIgnoreCase(data.getScheme())
                && "spotify-callback".equalsIgnoreCase(data.getHost())) {
            String url = data.toString();
            pendingSpotifyCallback = url;
            dispatchCallbackToWebView(url);
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;

            NotificationChannel badgeChannel = new NotificationChannel(
                    CHANNEL_BADGES,
                    "Gogu Badges & Achievements",
                    NotificationManager.IMPORTANCE_HIGH
            );
            badgeChannel.setDescription("Notifications when you unlock Gogu badges and achievements.");
            badgeChannel.setShowBadge(true);
            manager.createNotificationChannel(badgeChannel);

            NotificationChannel matchChannel = new NotificationChannel(
                    CHANNEL_MATCH_ALERTS,
                    "Gogu Match Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            matchChannel.setDescription("Turn reminders and online match updates.");
            matchChannel.setShowBadge(true);
            manager.createNotificationChannel(matchChannel);
        }
    }

    private void dispatchCallbackToWebView(String callbackUrl) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        String js = "if (window.GoguSpotify && window.GoguSpotify.handleNativeRedirectUrl) { "
                + "window.GoguSpotify.handleNativeRedirectUrl(" + JSONObject.quote(callbackUrl) + "); }";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void dispatchGoogleSignInResult(JSONObject payload) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        String js = "if (window.GoguGoogleAccount && window.GoguGoogleAccount.handleNativeGoogleSignInResult) { "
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
        } catch (Exception ignored) {
        }
    }

    private void dispatchGoogleSignInError(String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", false);
            obj.put("cancelled", false);
            obj.put("error", message != null ? message : "Google Sign-In failed.");
            dispatchGoogleSignInResult(obj);
        } catch (Exception ignored) {
        }
    }

    private void dispatchNotificationPermissionResult(boolean granted) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        String js = "if (window.GoguNotifications && window.GoguNotifications.onPermissionResult) { "
                + "window.GoguNotifications.onPermissionResult(" + (granted ? "true" : "false") + "); }";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private String resolveWebClientId(String candidate) {
        if (candidate != null && candidate.trim().endsWith(".apps.googleusercontent.com")) {
            return candidate.trim();
        }
        return DEFAULT_WEB_CLIENT_ID;
    }

    private void launchAndroidAccountChooser() {
        runOnUiThread(() -> {
            // 1. Prefer Google Play Services AccountPicker with alwaysShowAccountPicker(true)
            //    so Android 11-16 (API 30-36) reliably displays the Google Account selector!
            try {
                AccountPicker.AccountChooserOptions options = new AccountPicker.AccountChooserOptions.Builder()
                        .setAllowableAccountsTypes(Collections.singletonList("com.google"))
                        .setAlwaysShowAccountPicker(true)
                        .build();
                Intent gmsIntent = AccountPicker.newChooseAccountIntent(options);
                accountPickerLauncher.launch(gmsIntent);
                return;
            } catch (Exception ignored) {
            }

            // 2. Fallback to Android system AccountManager chooser
            try {
                Intent intent = AccountManager.newChooseAccountIntent(
                        null, null, new String[]{"com.google"}, "Sign in to Gogu", null, null, null
                );
                accountPickerLauncher.launch(intent);
            } catch (Exception e) {
                dispatchGoogleSignInError("Unable to open Google account picker: " + e.getMessage());
            }
        });
    }

    private void launchCredentialManagerGoogleSignIn(String webClientId, boolean explicitButtonTap) {
        final int reqId = signInSeq.incrementAndGet();
        final long startedAtMs = SystemClock.elapsedRealtime();

        runOnUiThread(() -> {
            try {
                if (credentialManager == null) {
                    credentialManager = CredentialManager.create(this);
                }
                GetCredentialRequest.Builder reqBuilder = new GetCredentialRequest.Builder();
                if (explicitButtonTap) {
                    GetSignInWithGoogleOption signInOpt = new GetSignInWithGoogleOption.Builder(webClientId).build();
                    reqBuilder.addCredentialOption(signInOpt);
                } else {
                    GetGoogleIdOption googleIdOpt = new GetGoogleIdOption.Builder()
                            .setFilterByAuthorizedAccounts(false)
                            .setServerClientId(webClientId)
                            .setAutoSelectEnabled(false)
                            .build();
                    reqBuilder.addCredentialOption(googleIdOpt);
                }

                credentialManager.getCredentialAsync(
                        this,
                        reqBuilder.build(),
                        null,
                        ContextCompat.getMainExecutor(this),
                        new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                            @Override
                            public void onResult(GetCredentialResponse response) {
                                if (reqId != signInSeq.get()) return;
                                handleCredentialResponse(response);
                            }

                            @Override
                            public void onError(@NonNull GetCredentialException e) {
                                // Ignore stale auto-prompt callbacks superseded by an explicit button tap!
                                if (reqId != signInSeq.get()) return;
                                try {
                                    FirebaseCrashlytics.getInstance().log("CredentialManager fallback: " + e.getClass().getSimpleName() + ": " + e.getMessage());
                                } catch (Exception ignored) {
                                }
                                long elapsed = SystemClock.elapsedRealtime() - startedAtMs;
                                if (e instanceof GetCredentialCancellationException) {
                                    // If Credential Manager instantly dismissed itself (< 1.2s, common when Play App Signing
                                    // SHA-1 isn't registered yet), fall back to the Play Services Google Account Picker!
                                    if (explicitButtonTap && elapsed < 1200L) {
                                        launchAndroidAccountChooser();
                                    } else {
                                        dispatchGoogleSignInCancelled();
                                    }
                                } else if (explicitButtonTap) {
                                    launchAndroidAccountChooser();
                                } else {
                                    dispatchGoogleSignInError(e.getMessage());
                                }
                            }
                        }
                );
            } catch (Exception e) {
                if (reqId != signInSeq.get()) return;
                if (explicitButtonTap) {
                    launchAndroidAccountChooser();
                } else {
                    dispatchGoogleSignInError(e.getMessage());
                }
            }
        });
    }

    private void handleCredentialResponse(GetCredentialResponse response) {
        if (response == null) {
            dispatchGoogleSignInError("Empty credential response.");
            return;
        }
        Credential credential = response.getCredential();
        if (credential instanceof CustomCredential
                && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
            try {
                GoogleIdTokenCredential tokenCred = GoogleIdTokenCredential.createFrom(credential.getData());
                JSONObject obj = new JSONObject();
                obj.put("ok", true);
                obj.put("provider", "google-oauth");
                obj.put("idToken", tokenCred.getIdToken());
                obj.put("email", tokenCred.getId());
                if (tokenCred.getDisplayName() != null) obj.put("name", tokenCred.getDisplayName());
                if (tokenCred.getProfilePictureUri() != null) {
                    obj.put("picture", tokenCred.getProfilePictureUri().toString());
                }
                dispatchGoogleSignInResult(obj);
                return;
            } catch (Exception e) {
                dispatchGoogleSignInError("Failed to parse Google ID token: " + e.getMessage());
                return;
            }
        }
        dispatchGoogleSignInError("Unsupported Google credential returned.");
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return NotificationManagerCompat.from(this).areNotificationsEnabled();
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void postSystemNotification(String channelId, String title, String body, int badgeCount, String tag) {
        if (!hasNotificationPermission()) return;
        runOnUiThread(() -> {
            try {
                Intent launchIntent = new Intent(this, MainActivity.class);
                launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                        | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(this, 0, launchIntent, flags);

                NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
                        .setSmallIcon(R.mipmap.ic_launcher)
                        .setContentTitle(title != null ? title : "Gogu")
                        .setContentText(body != null ? body : "")
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                        .setPriority(CHANNEL_BADGES.equals(channelId)
                                ? NotificationCompat.PRIORITY_HIGH
                                : NotificationCompat.PRIORITY_DEFAULT)
                        .setAutoCancel(true)
                        .setNumber(Math.max(1, badgeCount))
                        .setContentIntent(pi);

                int notifId = (tag != null ? tag.hashCode() : (int) (System.currentTimeMillis() & 0x7fffffff));
                NotificationManagerCompat.from(this).notify(notifId, builder.build());
            } catch (SecurityException ignored) {
            } catch (Exception ignored) {
            }
        });
    }

    public static class CrashlyticsBridge {
        private final FirebaseCrashlytics crashlytics;

        public CrashlyticsBridge(FirebaseCrashlytics crashlytics) {
            this.crashlytics = crashlytics;
        }

        @JavascriptInterface
        public void log(String message) {
            if (crashlytics != null && message != null) {
                try {
                    crashlytics.log(message);
                } catch (Exception ignored) {
                }
            }
        }

        @JavascriptInterface
        public void recordError(String message, String stack) {
            if (crashlytics != null) {
                try {
                    if (stack != null && !stack.isEmpty()) {
                        crashlytics.log(stack);
                    }
                    crashlytics.recordException(new RuntimeException(message != null ? message : "WebView error"));
                } catch (Exception ignored) {
                }
            }
        }
    }

    public class NativeAuthBridge {
        @JavascriptInterface
        public void openExternalAuthUrl(String url) {
            if (url == null || url.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    CustomTabsIntent tabsIntent = new CustomTabsIntent.Builder().build();
                    tabsIntent.launchUrl(MainActivity.this, Uri.parse(url));
                } catch (Exception e) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (Exception ignored) {
                    }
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

    public class NativeGoogleSignInBridge {
        @JavascriptInterface
        public boolean hasWebClientId(String candidate) {
            String id = resolveWebClientId(candidate);
            return id != null && !id.isEmpty();
        }

        @JavascriptInterface
        public void signIn(String webClientId, boolean explicitButtonTap) {
            String resolved = resolveWebClientId(webClientId);
            launchCredentialManagerGoogleSignIn(resolved, explicitButtonTap);
        }

        @JavascriptInterface
        public void signOut() {
            if (credentialManager == null) return;
            try {
                credentialManager.clearCredentialStateAsync(
                        new ClearCredentialStateRequest(),
                        null,
                        ContextCompat.getMainExecutor(MainActivity.this),
                        new CredentialManagerCallback<Void, ClearCredentialException>() {
                            @Override
                            public void onResult(Void result) {
                            }

                            @Override
                            public void onError(@NonNull ClearCredentialException e) {
                            }
                        }
                );
            } catch (Exception ignored) {
            }
        }
    }

    public class NativeNotificationsBridge {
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
                        dispatchNotificationPermissionResult(false);
                    }
                });
            } else {
                dispatchNotificationPermissionResult(hasNotificationPermission());
            }
        }

        @JavascriptInterface
        public void notifyBadgeUnlocked(String title, String description, int count) {
            postSystemNotification(CHANNEL_BADGES, "Badge Unlocked: " + title, description, count, "badge-" + title);
        }

        @JavascriptInterface
        public void notifyMatchAlert(String title, String body, int count) {
            postSystemNotification(CHANNEL_MATCH_ALERTS, title, body, count, "match-" + System.currentTimeMillis());
        }

        @JavascriptInterface
        public void clearBadges() {
            runOnUiThread(() -> {
                try {
                    NotificationManagerCompat.from(MainActivity.this).cancelAll();
                } catch (Exception ignored) {
                }
            });
        }
    }
}
