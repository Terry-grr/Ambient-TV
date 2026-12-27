# Changelog

All notable user-facing changes for **Ambient TV Launcher** are tracked under **Unreleased**.
When a Beta release tag is promoted to Stable via GitHub Actions (**Promote release**), the bullets under **Unreleased** are published to that GitHub Release and automatically moved into a dated version section below.

## Unreleased

<!-- Add concise user-facing bullets here as changes are made. Do not clear manually — the Promote release workflow moves these into the promoted tag section automatically. -->

- **Optional Arcade (Off by Default):** Added an always-visible Arcade On/Off toggle in **Launcher Settings → Apps**, preserving all saved scores, progress, and avatars when turned off.
- **3-Across Arcade Menu:** Replaced the high scores table with a clean 3-across game launch grid with 2D D-pad navigation, Back, and Edit Players.
- **Dots and Boxes (New Mini-Game):** Added a 2-player local pass-the-remote game (3×3 up to dynamic screen-fit 10×10 boxes) with saved Arcade player names, solid colour-filled claimed boxes, dashed guide lines, Pause/Exit parity, and leaderboard win tracking.
- **Treasure Hunt & Make 10 Updates:** Upgraded Treasure Hunt avatars to crisp vector art with separate bonus coin tracking; updated Make 10 to one equation per level with guaranteed two-number solutions under level 30.
- **Code-Split Arcade & Arcade-Only Gamepad Polling:** Lazy-loaded Arcade and all 9 mini-games (Snake One, Snake Two, Block Breaker, Soar, Emoji Match, Make 10, Memory Match, Treasure Hunt, Dots and Boxes) so game code and gamepad polling stay completely unloaded/idle unless the Arcade is open, while native Android TV cursor hiding remains active without polling.
- **Fast Wake Screen Cover Fix:** **Launcher Settings → Apps** now re-checks overlay permission on native app resume with short follow-up checks, plus an `AppOpsManager` fallback on Android TV builds where `Settings.canDrawOverlays` lags.
- **Docs:** Updated README and Functional Summary (including the **Background** settings tab label).
- **QR Manage by Phone — OpenStreetMap Location Picker:** Added a **Pick on Map** button in the Edit sheet using OpenStreetMap (no API key required) with place search and tap-to-pin auto-fill for both **Location note** and **GPS coordinates**.
- **QR Manage by Phone — Single-Item `Send to TV` & Persistent Background Session:** Added a per-photo **Send to TV** action to apply edits immediately while continuing to edit other photos, plus **Keep in Background** so the phone session stays connected until closed via **Finish Editing?** (**Apply & Finish** / **Discard & Finish**).
- **Location Metadata Fetch Throttling:** Queued and throttled reverse-geocoding lookups with visible progress (`locations found` / `lookup failed`) so location requests succeed reliably without falsely marking skipped photos as manually updated.
- **Idle Screensaver Diversion to Ambient TV Mode:** Added `AmbientDreamService` and diverted idle `ACTION_DREAMING_STARTED` screensavers into launcher Ambient Mode—with immediate two-step built-in screensaver dismissal (`BACK` then `HOME` + relaunch on Android 11) and Back-key suppression during exit, AccessibilityService context launching, a persisted pending Ambient handoff across background WebView eviction reloads, a visible dark-blue gradient clock/logo handoff screen with a 9-second failsafe, and forced backdrop visibility on `tv-enter-ambient`.
- **Ambient Mode QR / Reveal Slideshow Pause:** Paused the slideshow timer while the **QR & details** modal is open (pressing **OK**) or while Ambient controls are revealed (pressing **Up**, matching **Hide Ambient Mode UI After**), resuming on a fresh interval when closed, auto-hidden, or manually stepped with **Left** / **Right**.
- **Date-Time Diagnostic Logs (Keep Last 5):** Saved troubleshooting logs per session as `ambient-tv-events-YYYY-MM-DD_HH-mm-ss.log` in both private app storage and `Download/AmbientTV/`, automatically pruning to the 5 newest files while keeping **View Recent Events** populated across retained logs, plus sync-flushed `dream_*` lifecycle events and updated fallback path text in **Launcher Settings → GitHub**.
