# Gogu v1.1.1 Release Notes (`versionCode 17`)

## Google Play Console — "What's new in this release"

```text
Gogu v1.1.1 — Play Store Compliance & Stability Update
• Explicitly declares com.google.android.gms.permission.AD_ID in AndroidManifest.xml to match Google Play's Advertising ID declaration across all tracks.
• Enables automatic full native debug symbol packaging (ndk.debugSymbolLevel = 'FULL') and clean R8 ProGuard mapping symbols for crash & ANR diagnostics.
• Includes all v1.1 Waiting Rooms, 10-song playlists, Private/Global Chat, Spotify PKCE auth, and 60 FPS gameplay polish.
```

## Important Play Console Note to Clear the "Active Artifact" AD_ID Banner
Google Play checks **every active artifact across all tracks** (Internal testing, Closed testing, Open testing, Production).
To clear the Advertising ID banner completely:
1. Upload **`Gogu-v1.1.1-release.aab`** (`versionCode 17`) to your main track.
2. Open **Play Console → App bundle explorer → Filter: Active** to see if any older version (`versionCode 1–15`) is still active on another testing track.
3. On any track still serving an older bundle, click **Create new release → Add from library → select versionCode 17 (`1.1.1`)** and roll it out so all active tracks use a manifest with `com.google.android.gms.permission.AD_ID`.
4. Re-open **App content → Advertising ID** and save your declaration to turn release-blocking checks cleanly back on.
