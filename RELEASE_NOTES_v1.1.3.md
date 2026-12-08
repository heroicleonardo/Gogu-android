# Gogu v1.1.3 Release Notes (`versionCode 19`)

## Google Play Console — "What's new in this release" (469 / 500 chars)

```text
Gogu v1.1.3 — Google Sign-In Fix & Android 16 (API 36) Ready!
• Fixed Google Sign-In on Android so tapping Sign in with Google reliably opens Google Credential Manager or the Google Account Picker instead of stalling on the startup screen.
• Fixed a startup sign-in race condition and added clear button & status feedback.
• Upgraded to Android 16 (API level 36) with explicit AD_ID manifest permission and full crash symbol mapping for improved security and stability.
```

---

## Full Release Notes (GitHub / Web / Patch Notes)

### Bug Fixes
- **Google Sign-In Reliability (Android & Web):**
  - Fixed an Android startup race condition where background auto-prompt callbacks could cancel an explicit tap on **Sign in with Google**.
  - Updated `MainActivity` to register `ActivityResultLauncher` hooks before `super.onCreate()`, run Credential Manager callbacks on the main executor, guard against stale callbacks (`signInSeq`), and fall back cleanly to Google Play Services **`AccountPicker`** (`alwaysShowAccountPicker = true`) if Credential Manager fails or auto-dismisses.
  - Updated Web (`playgogu.web.app`) Google Sign-In to try Firebase Auth Google popup first with clean error/timeout handling so the sign-in button never hangs silently.
  - Added clear loading feedback (`"Opening Google Sign-In..."`) and helpful status toasts on the startup modal and Google Account tab.

### Platform, Compliance & Stability
- **Android 16 (API Level 36) Support:** Upgraded `compileSdkVersion` and `targetSdkVersion` to **36** to meet Google Play's latest API, security, and performance requirements.
- **Google Play Advertising ID Compliance:** Explicitly declared `com.google.android.gms.permission.AD_ID` in `AndroidManifest.xml` to match Google Play's Advertising ID declaration across tracks.
- **Crash & ANR Diagnostics:** Enabled `ndk.debugSymbolLevel = 'FULL'`, excluded unnecessary debug probe binaries, and bundled R8 ProGuard mapping files with Firebase Crashlytics upload.

### Included from v1.1
- Dedicated Solo & Multiplayer Waiting Rooms, 10-second pre-match rules showcase, 10-song shared music playlists, Private Lobby/Match Chat + auto-scaling 30-player Global Chat, In-Play Menu (`Spectate` & `Leave Match`), and 60 FPS gameplay polish.
