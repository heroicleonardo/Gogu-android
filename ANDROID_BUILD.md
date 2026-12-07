# Gogu — Android Version (by CLI games)

This is the standalone **Android** edition of **Gogu** (`com.cligames.gogu`). All desktop/Steam dependencies have been removed and replaced with **Google Account Sign-In**, Google Account Badges, IndexedDB device storage, native Android Share invites, and mobile touch controls.

## 1. Test Immediately on Your Android Phone (No Android Studio Needed!)
```powershell
cd "C:\Users\walke\AppData\Local\agy\bin\android version"
npm run preview:mobile
```
Open the printed LAN URL (e.g. `http://192.168.1.x:4785`) in Chrome on your Android phone — you can also tap **⋮ → Add to Home screen** to install it like an app!

## 2. Build an Installable `.apk` or Google Play `.aab` (Android Studio)
1. Install **Android Studio** (includes JDK 21 + Android SDK).
2. Sync any web edits into the native Android project:
   ```powershell
   npx cap sync android
   ```
3. Open the native project in Android Studio:
   ```powershell
   npx cap open android
   ```
4. In Android Studio:
   - **Test APK:** *Build → Build Bundle(s) / APK(s) → Build APK(s)* → outputs `android/app/build/outputs/apk/debug/app-debug.apk`.
   - **Google Play Store:** *Build → Generate Signed App Bundle / APK → Android App Bundle (`.aab`)*.

Or push this folder to GitHub — `.github/workflows/build-android-apk.yml` builds `app-debug.apk` automatically in the cloud!

## 3. Configure Live Google Account Sign-In (OAuth 2.0)
1. Go to **Google Cloud Console → APIs & Services → Credentials** and create an **OAuth 2.0 Client ID**.
2. Paste your Client ID into `www/js/googleConfig.js` (`clientId: "..."`) OR enter it inside the app under the **Google** tab → **Google Cloud OAuth Client ID**.
3. Even without a Client ID configured, players can immediately link their Google email & profile photo locally on device and export/restore Google Account backups.
