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
import android.util.Base64;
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
import com.google.firebase.auth.AdditionalUserInfo;
import com.google.firebase.auth.AuthCredential;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;
import com.google.firebase.auth.OAuthProvider;
import com.google.firebase.auth.UserInfo;
import com.google.firebase.crashlytics.FirebaseCrashlytics;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
                            final String cleanEmail = email.trim();
                            final String displayName = cleanEmail.contains("@")
                                    ? cleanEmail.substring(0, cleanEmail.indexOf('@'))
                                    : cleanEmail;
                            credExecutor.execute(() -> {
                                try {
                                    String resolvedName = displayName;
                                    String photoUrl = null;
                                    try {
                                        FirebaseUser fbUser = FirebaseAuth.getInstance().getCurrentUser();
                                        if (fbUser != null && fbUser.getEmail() != null
                                                && fbUser.getEmail().equalsIgnoreCase(cleanEmail)) {
                                            if (fbUser.getDisplayName() != null && !fbUser.getDisplayName().trim().isEmpty()) {
                                                resolvedName = fbUser.getDisplayName().trim();
                                            }
                                            if (fbUser.getPhotoUrl() != null) {
                                                photoUrl = fbUser.getPhotoUrl().toString();
                                            }
                                        }
                                    } catch (Exception ignored) {}

                                    if (photoUrl == null || photoUrl.trim().isEmpty()) {
                                        photoUrl = getFirebaseUserPhotoUrl(cleanEmail);
                                    }
                                    String upgradedPhotoUrl = upgradeGooglePhotoUrl(photoUrl);
                                    String photoDataUrl = downloadBestGooglePhotoDataUrl(photoUrl);

                                    JSONObject payload = new JSONObject();
                                    payload.put("ok", true);
                                    payload.put("provider", "google-android-account");
                                    payload.put("email", cleanEmail);
                                    payload.put("name", resolvedName);
                                    payload.put("googleId", "android-" + Integer.toHexString(cleanEmail.toLowerCase().hashCode()));
                                    if (photoDataUrl != null) {
                                        payload.put("picture", photoDataUrl);
                                    } else if (upgradedPhotoUrl != null) {
                                        payload.put("picture", upgradedPhotoUrl);
                                    } else if (photoUrl != null) {
                                        payload.put("picture", photoUrl);
                                    }
                                    if (upgradedPhotoUrl != null || photoUrl != null) {
                                        payload.put("pictureUrl", upgradedPhotoUrl != null ? upgradedPhotoUrl : photoUrl);
                                    }
                                    dispatchGoogleSignInResult(payload);
                                } catch (Exception e) {
                                    dispatchGoogleSignInError("Account selection error: " + e.getMessage());
                                }
                            });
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

    private void dispatchGooglePhotoResult(JSONObject payload) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String js = "if (window.GoguGoogleAccount && window.GoguGoogleAccount.handleNativeGooglePhotoResult) { "
                + "window.GoguGoogleAccount.handleNativeGooglePhotoResult(" + payload.toString() + "); }";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private String extractJwtField(String jwt, String fieldName) {
        if (jwt == null || jwt.isEmpty() || fieldName == null) return null;
        try {
            String[] parts = jwt.split("\\.");
            if (parts.length < 2) return null;
            byte[] decoded = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            JSONObject obj = new JSONObject(new String(decoded, StandardCharsets.UTF_8));
            String val = obj.optString(fieldName, "");
            return val != null && !val.trim().isEmpty() ? val.trim() : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String getFirebaseUserPhotoUrl(String matchEmail) {
        try {
            FirebaseUser fbUser = FirebaseAuth.getInstance().getCurrentUser();
            if (fbUser == null) return null;
            if (matchEmail != null && !matchEmail.isEmpty() && fbUser.getEmail() != null
                    && !fbUser.getEmail().equalsIgnoreCase(matchEmail)) {
                return null;
            }
            if (fbUser.getPhotoUrl() != null) {
                String u = fbUser.getPhotoUrl().toString();
                if (u != null && !u.trim().isEmpty()) return u.trim();
            }
            if (fbUser.getProviderData() != null) {
                for (UserInfo info : fbUser.getProviderData()) {
                    if (info != null && info.getPhotoUrl() != null) {
                        String u = info.getPhotoUrl().toString();
                        if (u != null && !u.trim().isEmpty()) return u.trim();
                    }
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private String upgradeGooglePhotoUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return null;
        String clean = rawUrl.trim();
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) return null;
        if (clean.startsWith("http://")) {
            clean = "https://" + clean.substring(7);
        }
        // Upgrade default low-res Google avatar thumbnails (e.g. =s96-c) to crisp 256px
        if (clean.contains("googleusercontent.com")) {
            clean = clean.replaceAll("=s\\d+(-c)?$", "=s256-c");
            if (!clean.contains("=s")) {
                clean = clean + "=s256-c";
            }
        }
        return clean;
    }

    private String downloadBestGooglePhotoDataUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return null;
        String upgraded = upgradeGooglePhotoUrl(rawUrl);
        if (upgraded != null) {
            String dataUrl = downloadPhotoAsDataUrl(upgraded);
            if (dataUrl != null) return dataUrl;
        }
        String exact = rawUrl.trim();
        if (exact.startsWith("http://")) exact = "https://" + exact.substring(7);
        if (!exact.equals(upgraded)) {
            return downloadPhotoAsDataUrl(exact);
        }
        return null;
    }

    private String downloadPhotoAsDataUrl(String photoUrl) {
        if (photoUrl == null || !photoUrl.startsWith("https://")) return null;
        HttpURLConnection conn = null;
        InputStream in = null;
        try {
            String currentUrl = photoUrl;
            for (int hop = 0; hop < 4; hop++) {
                URL url = new URL(currentUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36");
                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null || loc.trim().isEmpty()) return null;
                    currentUrl = loc.trim();
                    if (currentUrl.startsWith("http://")) currentUrl = "https://" + currentUrl.substring(7);
                    continue;
                }
                if (code < 200 || code >= 300) return null;
                in = conn.getInputStream();
                Bitmap raw = BitmapFactory.decodeStream(in);
                if (raw == null) return null;

                int w = raw.getWidth();
                int h = raw.getHeight();
                int side = Math.min(w, h);
                int x = Math.max(0, (w - side) / 2);
                int y = Math.max(0, (h - side) / 2);
                Bitmap square = Bitmap.createBitmap(raw, x, y, side, side);
                Bitmap scaled = (side != 192) ? Bitmap.createScaledBitmap(square, 192, 192, true) : square;

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                scaled.compress(Bitmap.CompressFormat.JPEG, 88, baos);
                byte[] bytes = baos.toByteArray();

                if (scaled != square) scaled.recycle();
                if (square != raw) square.recycle();
                raw.recycle();

                if (bytes.length == 0) return null;
                return "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
            }
            return null;
        } catch (Exception e) {
            FirebaseCrashlytics.getInstance().log("Google photo download failed: " + e.getMessage());
            return null;
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) {}
            if (conn != null) conn.disconnect();
        }
    }

    private void launchFirebaseGoogleOAuthSignIn(boolean fallbackToAccountPickerOnFail) {
        runOnUiThread(() -> {
            try {
                OAuthProvider.Builder providerBuilder = OAuthProvider.newBuilder("google.com");
                providerBuilder.setScopes(Arrays.asList("email", "profile"));
                providerBuilder.addCustomParameter("prompt", "select_account");
                FirebaseAuth.getInstance()
                        .startActivityForSignInWithProvider(MainActivity.this, providerBuilder.build())
                        .addOnSuccessListener(credExecutor, (AuthResult authResult) -> {
                            try {
                                FirebaseUser fbUser = authResult != null ? authResult.getUser() : FirebaseAuth.getInstance().getCurrentUser();
                                AdditionalUserInfo extra = authResult != null ? authResult.getAdditionalUserInfo() : null;
                                String email = fbUser != null && fbUser.getEmail() != null ? fbUser.getEmail() : "";
                                String displayName = fbUser != null && fbUser.getDisplayName() != null ? fbUser.getDisplayName() : "";
                                String rawPhotoUrl = getFirebaseUserPhotoUrl(null);
                                if (extra != null && extra.getProfile() != null) {
                                    Map<String, Object> prof = extra.getProfile();
                                    Object picObj = prof.get("picture");
                                    if ((rawPhotoUrl == null || rawPhotoUrl.isEmpty()) && picObj instanceof String && !((String) picObj).trim().isEmpty()) {
                                        rawPhotoUrl = ((String) picObj).trim();
                                    }
                                    Object nameObj = prof.get("name");
                                    if (displayName.isEmpty() && nameObj instanceof String) {
                                        displayName = ((String) nameObj).trim();
                                    }
                                    Object emailObj = prof.get("email");
                                    if (email.isEmpty() && emailObj instanceof String) {
                                        email = ((String) emailObj).trim();
                                    }
                                }
                                String upgradedPhotoUrl = upgradeGooglePhotoUrl(rawPhotoUrl);
                                String photoDataUrl = downloadBestGooglePhotoDataUrl(rawPhotoUrl);

                                JSONObject payload = new JSONObject();
                                payload.put("ok", true);
                                payload.put("provider", "google-oauth");
                                payload.put("email", email);
                                payload.put("name", !displayName.isEmpty() ? displayName : (!email.isEmpty() ? email.split("@")[0] : "Google Player"));
                                if (fbUser != null && fbUser.getUid() != null) {
                                    payload.put("googleId", fbUser.getUid());
                                }
                                if (photoDataUrl != null) {
                                    payload.put("picture", photoDataUrl);
                                } else if (upgradedPhotoUrl != null) {
                                    payload.put("picture", upgradedPhotoUrl);
                                } else if (rawPhotoUrl != null) {
                                    payload.put("picture", rawPhotoUrl);
                                } else {
                                    payload.put("picture", JSONObject.NULL);
                                }
                                if (upgradedPhotoUrl != null || rawPhotoUrl != null) {
                                    payload.put("pictureUrl", upgradedPhotoUrl != null ? upgradedPhotoUrl : rawPhotoUrl);
                                }
                                dispatchGoogleSignInResult(payload);
                            } catch (Exception e) {
                                FirebaseCrashlytics.getInstance().recordException(e);
                                dispatchGoogleSignInError("Could not read Firebase Google profile: " + e.getMessage());
                            }
                        })
                        .addOnFailureListener(e -> {
                            String msg = e != null && e.getMessage() != null ? e.getMessage() : "";
                            if (msg.toLowerCase().contains("cancel") || msg.toLowerCase().contains("closed")) {
                                dispatchGoogleSignInCancelled();
                                return;
                            }
                            FirebaseCrashlytics.getInstance().log("Firebase Google OAuth fallback error: " + msg);
                            if (fallbackToAccountPickerOnFail) {
                                launchAndroidAccountChooser();
                            } else {
                                dispatchGoogleSignInError(msg);
                            }
                        });
            } catch (Exception e) {
                FirebaseCrashlytics.getInstance().recordException(e);
                if (fallbackToAccountPickerOnFail) {
                    launchAndroidAccountChooser();
                } else {
                    dispatchGoogleSignInError(e.getMessage());
                }
            }
        });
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
        launchCredentialManagerGoogleSignIn(webClientId, explicitButtonTap, false);
    }

    private void launchCredentialManagerGoogleSignIn(String webClientId, boolean explicitButtonTap, boolean useGoogleIdOptionFallback) {
        runOnUiThread(() -> {
            try {
                GetCredentialRequest.Builder reqBuilder = new GetCredentialRequest.Builder();
                if (explicitButtonTap && !useGoogleIdOptionFallback) {
                    GetSignInWithGoogleOption signInOption = new GetSignInWithGoogleOption.Builder(webClientId)
                            .build();
                    reqBuilder.addCredentialOption(signInOption);
                } else {
                    GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                            .setFilterByAuthorizedAccounts(false)
                            .setServerClientId(webClientId)
                            .setAutoSelectEnabled(!explicitButtonTap)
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
                                if (explicitButtonTap && !useGoogleIdOptionFallback) {
                                    // Retry once with GetGoogleIdOption before trying Firebase Google OAuth Custom Tab
                                    launchCredentialManagerGoogleSignIn(webClientId, true, true);
                                } else if (explicitButtonTap) {
                                    // Firebase Google OAuth Custom Tab guarantees full Google profile + photo
                                    launchFirebaseGoogleOAuthSignIn(true);
                                } else {
                                    dispatchGoogleSignInError(e.getMessage());
                                }
                            }
                        }
                );
            } catch (Exception e) {
                FirebaseCrashlytics.getInstance().recordException(e);
                if (explicitButtonTap && !useGoogleIdOptionFallback) {
                    launchCredentialManagerGoogleSignIn(webClientId, true, true);
                } else if (explicitButtonTap) {
                    launchFirebaseGoogleOAuthSignIn(true);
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

                String rawPhotoUrl = (picUri != null) ? picUri.toString() : null;
                if (rawPhotoUrl == null || rawPhotoUrl.trim().isEmpty()) {
                    rawPhotoUrl = extractJwtField(idToken, "picture");
                }
                if (displayName == null || displayName.trim().isEmpty()) {
                    displayName = extractJwtField(idToken, "name");
                }

                try {
                    AuthCredential firebaseCred = GoogleAuthProvider.getCredential(idToken, null);
                    Tasks.await(FirebaseAuth.getInstance().signInWithCredential(firebaseCred), 4, TimeUnit.SECONDS);
                } catch (Exception ignored) {
                    // Firebase Auth provider may not be toggled yet; still deliver verified Google ID credential
                }

                try {
                    FirebaseUser fbUser = FirebaseAuth.getInstance().getCurrentUser();
                    if (fbUser != null) {
                        if (rawPhotoUrl == null || rawPhotoUrl.trim().isEmpty()) {
                            rawPhotoUrl = getFirebaseUserPhotoUrl(null);
                        }
                        if ((displayName == null || displayName.trim().isEmpty()) && fbUser.getDisplayName() != null) {
                            displayName = fbUser.getDisplayName();
                        }
                    }
                } catch (Exception ignored) {}

                String upgradedPhotoUrl = upgradeGooglePhotoUrl(rawPhotoUrl);
                String photoDataUrl = downloadBestGooglePhotoDataUrl(rawPhotoUrl);

                JSONObject payload = new JSONObject();
                payload.put("ok", true);
                payload.put("provider", "google-oauth");
                payload.put("email", email != null ? email : "");
                payload.put("name", displayName != null ? displayName : (email != null ? email.split("@")[0] : "Google Player"));
                if (photoDataUrl != null) {
                    payload.put("picture", photoDataUrl);
                } else if (upgradedPhotoUrl != null) {
                    payload.put("picture", upgradedPhotoUrl);
                } else if (rawPhotoUrl != null) {
                    payload.put("picture", rawPhotoUrl);
                } else {
                    payload.put("picture", JSONObject.NULL);
                }
                if (upgradedPhotoUrl != null || rawPhotoUrl != null) {
                    payload.put("pictureUrl", upgradedPhotoUrl != null ? upgradedPhotoUrl : rawPhotoUrl);
                }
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

    private void syncGooglePhotoAsync(String webClientId, String existingPhotoUrl) {
        credExecutor.execute(() -> {
            try {
                String rawCandidate = (existingPhotoUrl != null && !existingPhotoUrl.trim().isEmpty())
                        ? existingPhotoUrl.trim()
                        : getFirebaseUserPhotoUrl(null);
                String candidateUrl = upgradeGooglePhotoUrl(rawCandidate);

                if (rawCandidate != null && (candidateUrl != null || rawCandidate.startsWith("https://"))) {
                    String dataUrl = downloadBestGooglePhotoDataUrl(rawCandidate);
                    JSONObject payload = new JSONObject();
                    payload.put("ok", dataUrl != null || candidateUrl != null);
                    if (dataUrl != null) payload.put("picture", dataUrl);
                    else if (candidateUrl != null) payload.put("picture", candidateUrl);
                    else payload.put("picture", rawCandidate);
                    payload.put("pictureUrl", candidateUrl != null ? candidateUrl : rawCandidate);
                    dispatchGooglePhotoResult(payload);
                    return;
                }

                // If signed in earlier via email-only fallback, silently try authorized Google credential for photo
                if (webClientId != null && !webClientId.isEmpty()) {
                    runOnUiThread(() -> {
                        try {
                            GetGoogleIdOption opt = new GetGoogleIdOption.Builder()
                                    .setFilterByAuthorizedAccounts(true)
                                    .setServerClientId(webClientId)
                                    .setAutoSelectEnabled(true)
                                    .build();
                            GetCredentialRequest req = new GetCredentialRequest.Builder()
                                    .addCredentialOption(opt)
                                    .build();
                            credentialManager.getCredentialAsync(
                                    MainActivity.this,
                                    req,
                                    new CancellationSignal(),
                                    credExecutor,
                                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                                        @Override
                                        public void onResult(GetCredentialResponse res) {
                                            try {
                                                Credential c = res.getCredential();
                                                if (c instanceof CustomCredential
                                                        && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                                                    GoogleIdTokenCredential gc = GoogleIdTokenCredential.createFrom(c.getData());
                                                    Uri pUri = gc.getProfilePictureUri();
                                                    String raw = pUri != null ? pUri.toString() : extractJwtField(gc.getIdToken(), "picture");
                                                    String upgraded = upgradeGooglePhotoUrl(raw);
                                                    String dataUrl = downloadBestGooglePhotoDataUrl(raw);
                                                    JSONObject out = new JSONObject();
                                                    out.put("ok", dataUrl != null || upgraded != null || raw != null);
                                                    if (dataUrl != null) out.put("picture", dataUrl);
                                                    else if (upgraded != null) out.put("picture", upgraded);
                                                    else if (raw != null) out.put("picture", raw);
                                                    if (upgraded != null || raw != null) out.put("pictureUrl", upgraded != null ? upgraded : raw);
                                                    if (gc.getDisplayName() != null) out.put("name", gc.getDisplayName());
                                                    dispatchGooglePhotoResult(out);
                                                    return;
                                                }
                                            } catch (Exception ignored) {}
                                            try {
                                                JSONObject out = new JSONObject();
                                                out.put("ok", false);
                                                dispatchGooglePhotoResult(out);
                                            } catch (Exception ignored) {}
                                        }

                                        @Override
                                        public void onError(@NonNull GetCredentialException e) {
                                            try {
                                                JSONObject out = new JSONObject();
                                                out.put("ok", false);
                                                out.put("error", e.getMessage());
                                                dispatchGooglePhotoResult(out);
                                            } catch (Exception ignored) {}
                                        }
                                    }
                            );
                        } catch (Exception e) {
                            try {
                                JSONObject out = new JSONObject();
                                out.put("ok", false);
                                dispatchGooglePhotoResult(out);
                            } catch (Exception ignored) {}
                        }
                    });
                } else {
                    JSONObject out = new JSONObject();
                    out.put("ok", false);
                    dispatchGooglePhotoResult(out);
                }
            } catch (Exception e) {
                try {
                    JSONObject out = new JSONObject();
                    out.put("ok", false);
                    out.put("error", e.getMessage());
                    dispatchGooglePhotoResult(out);
                } catch (Exception ignored) {}
            }
        });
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
                launchFirebaseGoogleOAuthSignIn(true);
            } else {
                // On startup auto-prompt without a Web Client ID yet, let the official startup modal present the button
                dispatchGoogleSignInError("NEEDS_USER_TAP");
            }
        }

        @JavascriptInterface
        public void syncGooglePhoto(String jsClientId, String existingPhotoUrl) {
            String webClientId = resolveWebClientId(jsClientId);
            syncGooglePhotoAsync(webClientId, existingPhotoUrl);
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
