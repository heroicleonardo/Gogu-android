# Gogu v1.1 Release Notes (`versionCode 16`)

## Google Play Console — "What's new in this release" (466 / 500 chars)

```text
Gogu v1.1 — Waiting Rooms, Chat & 60 FPS Polish!
• New Solo & Multiplayer waiting rooms with open slots, bot fill, compact Theme & Rules dropdowns, and 10-song match playlists.
• 10-second theme-matched Match Rules intro before Turn 1.
• Private Lobby/Match Chat plus auto-scaling 30-player Global Chat channels.
• Cleaner play table with top Menu (Spectate & Leave Match), top music dock, unobstructed cards, round-end sweep alerts, and smoother 60 FPS animations.
```

---

## Full Release Notes (GitHub / Web / Patch Notes)

### New Features
- **Dedicated Solo & Multiplayer Waiting Rooms:**
  - Dedicated **Solo Setup** and **Multiplayer Waiting Room** views before every match.
  - Open player slots wait for human players to join, with per-slot **Replace with Bot** / **Re-open Slot** controls for room leaders.
  - Themes are now chosen before play via a compact **Theme dropdown** with live swatch preview (removing mid-match theme switching).
  - **Room Leader Match Rules Editor** with compact dropdown sections (**Rule Preset**, **Starting Cards**, **Starting Health**, **Round Damage**, and collapsible **House Rules**).
- **10-Second Pre-Match Rules Showcase:**
  - Before Turn 1 in both Solo and Multiplayer, a theme-matched 10-second banner displays the active match rules so all players know the ruleset upfront.
- **Shared Match Music Playlist Queue (Max 10 Songs):**
  - Queue up to **10 songs** (uploaded audio or Spotify links) in Solo and Multiplayer waiting rooms; add or remove songs before the match starts and listen together in order.
- **Private Lobby / Match Chat & Auto-Scaling Global Chat:**
  - Players inside a waiting room or active match only see messages from people in their game (**Lobby / Match Chat**).
  - Switch anytime to **Global Chat** to chat server-wide across auto-scaling **30-player channels** (`Global #1`, `Global #2`, … created automatically on demand).
- **In-Play Menu & Spectate Mode:**
  - Removed the top navigation banner during active gameplay for an unobstructed arena.
  - Added a top-right **Menu ▾** dropdown with **Spectate Match / Resume Playing** and **Leave Match & Return to Main Menu**.

### Performance, UI & Fixes
- **60 FPS Gameplay & Smoother Animations:**
  - Hardware-accelerated WebView compositing, reduced per-frame blur/shadow overhead, GPU-driven `requestAnimationFrame` turn timer, and slightly slower, smoother card/turn animations.
  - Added an across-screen **Round Complete** sweep notification matching the **Your Turn** sweep style.
- **Unobstructed Player Hand & Responsive Layout:**
  - Moved the music player and Spotify mini-dock to the top of the screen so cards are always large, clear, and never covered.
  - Tuned waiting rooms, dropdowns, and panels to fit cleanly across compact phones, Pixel portrait/landscape, tablets, and desktop screens.
- **Account & Auth Improvements:**
  - Official Google Sign-In startup flow, Android Credential Manager support, official Android badge notifications, and native Android Spotify PKCE callback fixes.
- **Bug Fixes:**
  - Fixed CSS stacking on the in-play `Menu ▾` dropdown so **Spectate** and **Leave Match** respond reliably on all screen sizes.
