# Ambient TV Launcher

Minimalist Android TV / Google TV home launcher built with React, TypeScript, Vite, Tailwind CSS, and Capacitor. Designed for calm, remote-first living-room navigation with translucent liquid-glass styling, animated ferrofluid selection borders, live weather synchronization, and uninterrupted ambient artwork.

> [!IMPORTANT]
> **Beta Software · Hobby Project**: Ambient TV Launcher is an independent personal hobby project currently in **beta**. Features, layouts, hardware integrations, and D-pad behaviors across Android TV / Google TV devices are actively evolving, and some OEM-specific features (such as TV input switching, Bluetooth status, or launcher overrides) may behave differently depending on the device. Always keep ADB enabled and your stock launcher intact for recovery when testing.

---

## Project Overview & Features

- **Ferrofluid Liquid-Glass UI**: Centered 5-slot `16:9` radiused app dock with border-only ferrofluid selection aura animations (`subtle`, `balanced`, `vivid`), translucent backdrop scrim controls, optional 12h/24h clock display, and a 4-hour weather summary with severe-weather alerts.
- **Ambient Mode & Screen Saver Behaviour (`D-pad Up`)**: Full-bleed wallpaper slideshow with smooth overlapping cross-dissolves, artwork title/creator attribution with scannable QR source links, 10-second auto-hide controls, and a **Prevent Stock Google Ambient Mode** keep-awake toggle with a built-in explanation note in Display settings.
- **Weather Sync & Severe Alerts (`D-pad Right`)**: Live Celsius weather card with 4-hour alert banners, 24-hour hourly forecast, 7-day outlook, and national CAP severe-weather warnings (MetService NZ, NOAA/NWS US, BoM Australia, Alert Ready Canada, MeteoAlarm Europe, plus custom HTTPS CAP feeds).
- **Custom Background Albums & Browser-Free HD Search**: 250+ curated widescreen wallpapers across 11 categories (Nature, Landscape, Seascapes, Animals, Space, Satellite, Classical Paintings, Abstract & Modern, Ink & Minimalist, Architecture, Geometric), multi-tag weather-synced backdrop filtering, on-device IndexedDB local photo/folder uploads (keeping originals plus fast `360×202` grid thumbnails, including QR phone transfer & **Phone QR Manage Library**), custom `https://` image URL albums, and an in-app **Search Images** browser inside **Sources → Add Custom Image URL** filtered to landscape HD (`1280×720+` at `16:9`) permissive open-license artwork across Wikimedia Commons, Openverse, Poly Haven (`CC0` skies & backplates), NASA Images, Cleveland Museum of Art, and Art Institute of Chicago—with **Phone QR Search** for typing queries or batch-picking images from a phone without a TV browser.
- **All Apps Drawer & Long-Press Management (`D-pad Down`)**: Full grid of installed Android TV packages and launcher apps, with long-press menu, D-pad app reordering, System App Info, cache clearing, restore defaults, and uninstall controls.
- **No-ADB Home Button Override (`Main Settings → Apps`)**: Optional privacy-minimal Android Accessibility Service (`Ambient TV Home Button`) that intercepts the remote's **Home** button, stock-launcher returns, and TV boot/standby wakeups with multi-stage wake verification so Ambient TV opens automatically without ADB—with an instant **Home Override: On / Off** toggle, an optional off-by-default **Fast Wake Screen Cover (Display Over Apps)** toggle, and a **double-press Home** escape to open the stock launcher.
- **Quick Settings, Troubleshooting Log & Freeze Watchdog (`D-pad Left`)**: Fast toggles for TV inputs, Bluetooth, display aura/scrim, albums, weather, a **Full Settings** shortcut that launches Android TV System Settings (`com.android.tv.settings` with standard Android Settings fallback), an opt-in **Troubleshooting Event Log** viewer (`Main Settings → GitHub`), an automatic 15-second foreground freeze recovery watchdog, and an optional on-screen Touch D-Pad remote for browser/touch testing.
- **In-App GitHub Update Checker**: Check this repository's latest GitHub Release directly inside **Main Settings → GitHub**, view release changelogs, and download/launch the APK installer on-device.

---

## Option A: No-ADB Setup (Accessibility Home Override)

If you prefer not to disable your stock launcher over ADB, install the APK normally and enable the built-in Accessibility Service:

1. Download and install the latest `.apk` from the **Releases** page on this repository (`adb install app-release.apk` or via a TV file manager).
2. Open **Ambient TV Launcher**, go to **Quick Settings → Full Settings → Apps → Home Button Override (No ADB)**, and select **Open TV Settings**.
3. Navigate to **System** (or **Device Preferences**) → **Accessibility**, turn on **Ambient TV Home Button**, and press Back to return.
4. Confirm the status badge reads **Active**:
   - **Single-press Home** from any app (and waking the TV from standby) opens or returns to **Ambient TV Launcher**.
   - **Double-press Home** while **Ambient TV Launcher** is already in the foreground opens your stock launcher until you launch another app or return to Ambient TV.
   - Use **Home Override: On / Off** in **Main Settings → Apps** anytime to pause interception without removing the system Accessibility permission.
   - *(Optional)* Turn on **Wake Cover** under **Fast Wake Screen Cover (Display Over Apps)** in **Main Settings → Apps** if you want to mask brief stock-launcher flashes during slower wakes (defaults to **Off**; overlay permission is only requested when enabled).

---

## Option B: ADB Installation Guide (Default Home Launcher)

1. Download the latest `.apk` file from the **Releases** page on this repository (referred to below as `app-release.apk`).
2. Enable **Developer options → USB debugging / Wireless debugging** (or **Install unknown apps** for your file manager) on your Android TV / Google TV device.
3. Follow the steps below from a computer on the same Wi-Fi network.

> [!CAUTION]
> Always install and verify **Ambient TV Launcher** (`com.ambient.tvlauncher`) and set it as the default `HOME` activity **before** disabling the stock launcher. Never use `pm uninstall`—`pm disable-user --user 0` keeps system packages intact for instant recovery.

### 1. Connect to the TV via ADB

```bash
adb connect <TV_IP>:<PORT>
```

### 2. Verify the Device Connection

Confirm your TV shows up as `device` (not `offline` or `unauthorized`; accept the debugging prompt on your TV screen if shown):

```bash
adb devices
```

### 3. Install the Ambient TV Launcher APK

```bash
adb install app-release.apk
```

*(If upgrading an existing install with matching signing keys, use `adb install -r app-release.apk`. If switching between a Debug APK and a Signed Release APK, run `adb uninstall com.ambient.tvlauncher` first because Android requires matching signing keys for in-place upgrades.)*

### 4. Check Available Home Launchers

List all installed `HOME` launcher components and note your device's stock launcher package name (for example `com.google.android.apps.tv.launcherx` on Google TV or `com.google.android.tvlauncher` on classic Android TV) to use as `<STOCK_LAUNCHER_PACKAGE>`:

```bash
adb shell cmd package query-activities --components -a android.intent.action.MAIN -c android.intent.category.HOME
```

### 5. Set Ambient TV Launcher as Home (Must Be Done First)

```bash
adb shell cmd package set-home-activity com.ambient.tvlauncher/.MainActivity
```

### 6. Disable the Stock Launcher (Reversible)

Replace `<STOCK_LAUNCHER_PACKAGE>` with the stock launcher package identified in Step 4:

```bash
adb shell pm disable-user --user 0 <STOCK_LAUNCHER_PACKAGE>
```

### 7. Disable Setup Wizard (Prevents Bootloops)

On Google TV devices, disabling the stock launcher without disabling `setupwraith` can trigger setup/home-loop issues on boot:

```bash
adb shell pm disable-user --user 0 com.google.android.tungsten.setupwraith
```

### 8. Reboot the TV

```bash
adb reboot
```

After rebooting, the TV will boot directly into **Ambient TV Launcher**, and pressing the **Home** button on your physical remote will return to it. *(Note: Some TV OEMs re-enable the stock launcher automatically after major Android system OTAs; if that happens, simply re-run Steps 5–8.)*

---

## Recovery / Panic Button (Revert to Stock Launcher)

> [!WARNING]
> **EMERGENCY RECOVERY — TV FREEZE, BLACK SCREEN, OR BOOTLOOP**
> If your TV freezes, fails to load the home screen, or bootloops after changing the default launcher, reconnect from your computer over ADB (wait ~30–60 seconds during boot for network/USB ADB to initialize) and run the commands below to immediately restore the stock launcher:

```bash
# Reconnect if using wireless ADB
adb connect <TV_IP>:<PORT>

# 1. Re-enable the stock launcher
adb shell pm enable <STOCK_LAUNCHER_PACKAGE>

# 2. Re-enable Google TV Setup Wizard
adb shell pm enable com.google.android.tungsten.setupwraith

# 3. Restore default HOME activity and reboot (if needed)
adb shell cmd package set-home-activity <STOCK_LAUNCHER_PACKAGE>/.HomeActivity
adb reboot
```

Common `<STOCK_LAUNCHER_PACKAGE>` values:
- **Google TV**: `com.google.android.apps.tv.launcherx`
- **Classic Android TV**: `com.google.android.tvlauncher`

*(If `set-home-activity` complains about the activity class name on older Leanback builds, re-run `adb shell cmd package query-activities --components -a android.intent.action.MAIN -c android.intent.category.HOME` to inspect the exact component name, then reboot.)*

---

## Local Development & Testing

```bash
# Install dependencies using the pinned Bun lockfile
bun install --frozen-lockfile

# Start local dev server on port 3000
npm run dev

# Type-check and build production bundle
npm run lint
npm run build
```

To generate and patch the Capacitor Android project locally:

```bash
npm run build
npx cap add android   # first time only
npx cap sync android
node scripts/patch-android-tv.mjs
```

---

## GitHub Actions CI, Versioning & Signing Configuration

Every push to `main` or `master` (as well as manual **Run workflow** dispatches) builds the APK, uploads it as a 30-day workflow artifact, and publishes a tagged GitHub Release (`v<version>`) directly on this repository using the built-in `GITHUB_TOKEN` (`contents: write`). Pull requests from external forks do **not** run CI workflows automatically, protecting runner minutes and build integrity. GitHub automatically attaches source `.zip` and `.tar.gz` archives to each release tag.

Configure any optional variables or signing secrets under **Settings → Secrets and variables → Actions**.

### Public Repository Protections (Recommended GitHub Settings)

- **Branch Protection / Rulesets (`main` & `master`)**: Require pull requests and maintainer approval before merging, and block force-pushes or branch deletions so external contributors cannot push directly to trigger release builds.
- **Actions → General → Fork pull request workflows**: Set to **Require approval for all outside collaborators** if pull-request workflows are ever added later.
- **Security → Secret scanning & Push protection**: Enable secret scanning and push protection in GitHub repository settings.
- **Clean Initial Commit History**: When publishing for the first time from a private workspace, push a clean/squashed commit (`.aistudio/`, `public/assets/aistudio/`, `.env`, and `*.jks` are ignored in `.gitignore`).

### Repository Variables (Optional)

| Variable | Example | Default | Purpose |
|---|---|---|---|
| `APP_MAJOR_MINOR` | `0.1` | `0.1` | Controls the first two SemVer segments (`0.1.<patch>`). Bump to `0.2` or `1.0` (and adjust `BUILD_PATCH_OFFSET`) when starting a new release line. |
| `BUILD_PATCH_OFFSET` | `0` | `0` | Subtracted from `github.run_number` so the patch segment resets cleanly when `APP_MAJOR_MINOR` changes: `PATCH = max(0, run_number - BUILD_PATCH_OFFSET)`. |

**Version Formula**:
- `VERSION_NAME = ${APP_MAJOR_MINOR}.${max(0, github.run_number - BUILD_PATCH_OFFSET)}`
- `ANDROID_VERSION_CODE = github.run_number`
- Example: On workflow run `#15` with `APP_MAJOR_MINOR=0.1` and `BUILD_PATCH_OFFSET=15`, the build outputs `v0.1.0` (`versionCode 15`).
- The workflow also injects `VITE_PUBLIC_RELEASE_REPO=${{ github.repository }}` at build time so the in-app update checker points to this repository automatically.

### Repository Secrets (Optional — Required for Signed Releases)

| Secret | Required | Purpose |
|---|---|---|
| `ANDROID_KEYSTORE_BASE64` | Recommended (required for release signing) | Base64-encoded `.jks` keystore file used to sign release APKs. If omitted, CI falls back to building a Debug APK. |
| `ANDROID_KEYSTORE_PASSWORD` | Required if keystore set | Password for the `.jks` keystore. |
| `ANDROID_KEY_ALIAS` | Required if keystore set | Key alias inside the `.jks` keystore. |
| `ANDROID_KEY_PASSWORD` | Required if keystore set | Password for the key alias. |

### Generating & Encoding an Android Signing Keystore

```bash
keytool -genkeypair -v \
  -keystore ambient-tv-release.jks \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -alias ambienttv

base64 -w 0 ambient-tv-release.jks
```

> [!CAUTION]
> Never commit `.jks`, `.keystore`, or `.env` files to git, and keep a secure offline backup of your release keystore. Changing signing keys later forces users to uninstall and reinstall the app to upgrade.

---

## Weather & Warning Sources

Weather forecasts and official severe-weather advisories are separated into two layers so any region gets accurate forecasts globally while official warnings come directly from national meteorological CAP feeds.

### 1. Forecast, Geocoding & Location Providers

| Feature | Provider | Notes |
|---|---|---|
| Forecasts (Current, 24h, 7-day) | [Open-Meteo Forecast API](https://open-meteo.com/) | Keyless Celsius forecasts + local timezone metadata (`timezone=auto`) |
| Manual City Search | [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api) | Keyless city, region, and country lookup |
| GPS Reverse City Lookup | [BigDataCloud Client Geocode](https://www.bigdatacloud.com/) | Used only when coarse device location succeeds |
| IP Fallback Location | [GeoJS](https://www.geojs.io/) · [ipwho.is](https://ipwho.is/) | Used only when device GPS/geolocation is unavailable |

### 2. Built-In Official Warning Providers

| Region / Coverage | Official Source | Format & Matching |
|---|---|---|
| **New Zealand** | [MetService New Zealand](https://www.metservice.com/) (`alerts.metservice.com/cap/rss`) | OASIS CAP 1.2 XML · Polygon + ~3.5 km coastal tolerance + city hint |
| **United States** | [NOAA / National Weather Service](https://www.weather.gov/) (`api.weather.gov`) | NWS Active Alerts GeoJSON by point coordinate |
| **Australia** | [Bureau of Meteorology](http://www.bom.gov.au/) via [WMO SWIC](https://severeweather.wmo.int/) | OASIS CAP 1.2 RSS · Polygon / circle radius / area match |
| **Canada** | [Alert Ready / NAADS](https://www.alertready.ca/) (`rss.naad-adna.pelmorex.com`) | Atom + GeoRSS polygon pre-filter + CAP 1.2 XML |
| **Europe (30+ countries)** | [MeteoAlarm](https://meteoalarm.org/) (`feeds.meteoalarm.org`) | Country-scoped Atom + CAP 1.2 XML · Polygon / circle / region match |
| **Other Regions** | Custom CAP feed (Settings) or Open-Meteo fallback | Supports any user-supplied `https://` CAP RSS/Atom feed |

### 3. Adding Warnings for Other Regions

1. **No-Code Option (Settings → Weather)**: Users outside the preconfigured regions can open **Main Settings → Weather → Regional CAP Warning Feed**, paste any `https://` CAP RSS 2.0 or Atom feed URL (such as country feeds from the [WMO Severe Weather Information Centre](https://severeweather.wmo.int/) or [MeteoAlarm](https://meteoalarm.org/)), and select **Save Feed** to verify and activate live warnings for their location.
2. **Built-In Contributor Integration (`src/services/weatherService.ts`)**:
   - Add a geographic bounds or country/IANA-timezone check alongside `isInNewZealandBounds`, `isInAustraliaBounds`, `isInCanadaBounds`, and `resolveMeteoalarmSlug`.
   - Call `fetchCapFeedAlerts(lat, lon, areaHints, { source, feedUrl })` for standard OASIS CAP 1.2 RSS/Atom feeds (handles `<polygon>`, `<circle>`, `<georss:polygon>`, `<areaDesc>`, `ColourCode`, and `awareness_level` automatically), or add a JSON adapter like `fetchNwsActiveAlerts` for non-CAP APIs.
   - Android APK builds fetch upstream feeds natively via `CapacitorHttp` (bypassing browser CORS). Local web preview routes through the SSRF-guarded `/api/cap-proxy` middleware in `vite.config.ts`.

---

## Privacy, Security & Network Disclosures

- **Zero Telemetry & Zero Ads**: Ambient TV Launcher contains no analytics SDKs, ad trackers, user accounts, or background telemetry.
- **On-Device Storage**: Settings, custom CAP feed URLs, weather tag overrides, and custom wallpaper URLs are stored locally on your device. Local album photos (both full-resolution originals and fast `360×202` JPEG grid thumbnails, with `image/svg+xml` blocked) stay strictly on-device in IndexedDB (`android:allowBackup="false"` prevents cloud backup export), with LRU full-resolution object-URL eviction and clean `Blob` URL revocation on deletion/clear.
- **Approximate Weather Location**: When Weather is enabled in GPS mode, the launcher requests coarse city-level location (`ACCESS_COARSE_LOCATION`) and rounds latitude/longitude to 2 decimal places (`~1.1 km`) before querying [Open-Meteo](https://open-meteo.com/), [BigDataCloud](https://www.bigdatacloud.com/), and the matching regional CAP warning feed. You can also disable Weather or switch to a manual city at any time.
- **URL, CAP Feed & Slug Validation**: Custom wallpaper URLs and QR links enforce strict `http:` / `https:` parsing; GitHub update queries validate `owner/repo` syntax; user-configured custom CAP RSS/Atom URLs enforce `https:` only (port 443, no credentials, no private/loopback hostnames or IPs). The Vite preview `/api/cap-proxy` applies DNS/IPv4/IPv6 private-range filtering, manual redirect verification, and a 2 MB XML payload cap.
- **Image Search, Catalog Refresh & Unified License/Safety Filtering (`src/services/imageSearchService.ts`, `src/services/wallpaperCatalogService.ts`, `src/utils/contentSafetyRules.json`)**: When the user runs **Search Images** or **Refresh Catalog**, the app queries public, keyless HTTPS endpoints across Wikimedia Commons, Openverse, Poly Haven (`api.polyhaven.com`, `cdn.polyhaven.com`, `dl.polyhaven.org`, session-cached index for sky/landscape HDRI previews and camera backplates), NASA Image & Video Library, Cleveland Museum of Art Open Access, and Art Institute of Chicago on demand only (no background scraping or search history export). Both Search and Catalog Refresh load remote media with `referrerPolicy="no-referrer"`, enforce landscape HD bitmap dimensions (`>= 1280×720` visible at `16:9`, aspect `1.25`–`2.45`), apply shared safe-search filtering across web and phone QR search, and accept only free public-use open licenses (`CC0`, `Public Domain`, `CC BY`, `CC BY-SA`, `GFDL`—strictly excluding `NC`/`ND`/fair-use/unlicensed/all-rights-reserved) while preserving creator, license label, and canonical source URL metadata for Ambient Mode attribution. Checking for updates in Settings queries the public GitHub Releases API only when requested.
- **LAN QR Companion Servers (`scripts/patch-android-tv.mjs`, `scripts/android-tv/`)**: Phone QR URL Paste, Photo Upload, Image Search, and Manage Library start a bounded-worker on-device HTTP server (`Executors.newFixedThreadPool(8)`) bound strictly to your TV's private/local Wi-Fi IPv4 address using a `SecureRandom` single-session token, capped payload sizes, sanitized text metadata, and allowlisted weather tags. QR links stay active until the QR dialog is closed on the TV (or the app pauses). Because local LAN traffic uses plain HTTP within your router, only use QR features on a trusted home Wi-Fi network.
- **Privacy-Minimal Home Button Accessibility Service (`HomeButtonAccessibilityService.java`)**: Configured with `android:canRetrieveWindowContent="false"`, listening only for `KEYCODE_HOME` and top-level `TYPE_WINDOW_STATE_CHANGED` package transitions to resolved `HOME` launcher packages. It never reads screen text, passwords, or app UI trees, can be paused anytime via **Main Settings → Apps → Home Override**, and lets you open the stock launcher with a foreground double-press of **Home**.
- **Opt-In Troubleshooting Event Log & 15-Second Foreground Freeze Watchdog**: Disabled by default (`Off`) under **Main Settings → GitHub**. When turned on, diagnostic events (foreground frame stalls, freeze restarts, WebView renderer crashes, memory trims, JS errors, and anonymous screen/modal/album-tab/catalog navigation) are stored **100% locally** on the device with a strict **256 KB / 500-event** rolling cap (`Android/data/com.ambient.tvlauncher/files/logs/ambient-tv-events.log`, plus a `Download/AmbientTV/ambient-tv-events.log` mirror on Android 10+ for TV file explorers) and are never uploaded. Personal data—including Wi-Fi SSIDs, IP addresses, URLs, file paths, locations, search keywords, emails, filenames, and third-party app/package names—is automatically stripped before writing. A foreground-only 15-second freeze watchdog automatically clears transient modal/overlay flags and recovers the UI if it remains frozen while actively used (never triggering while idle or backgrounded), falling back to native **Safe Home** mode if repeated freezes (>2 auto-restarts within 2 minutes) happen.

---

## License & Disclaimers

- **License (GNU GPL-3.0-or-later)**: This software is free open-source software licensed under the **GNU General Public License v3.0 or later** ([LICENSE](./LICENSE)). You may run, study, share, and modify it under the terms of the GPLv3.
- **No Warranty**: In accordance with Sections 15 and 16 of the GNU GPLv3, this software and compiled APKs are provided **"AS IS"** without warranty of any kind, express or implied.
- **ADB & Device Modification Risk**: Disabling system packages via ADB is performed at your own risk. Always verify `com.ambient.tvlauncher` is installed and functional before disabling your stock launcher, and keep USB/Wireless Debugging credentials secure on trusted home networks only.
- **Third-Party Trademarks**: Preset app titles, descriptions, and Android package identifiers in `DEFAULT_APPS` (such as YouTube, Netflix, Plex, Spotify, Twitch, Prime Video, Disney+, Apple TV, Jellyfin, Kodi, Stremio, Steam Link, VLC) are trademarks of their respective owners and are included purely as preset launch targets without affiliation or endorsement.
- **Artwork, Media Attribution & Open License Policy**: Curated wallpapers, catalog refreshes, and in-app search results strictly filter for free public-use open licenses (`CC0`, `Public Domain`, `CC BY`, `CC BY-SA`, `GFDL`—excluding `NC`/`ND`/all-rights-reserved) across [Poly Haven](https://polyhaven.com/) (`CC0` skies & backplates · *Powered by Poly Haven*), Cleveland Museum of Art Open Access (`CC0`), Art Institute of Chicago (`CC0` / Public Domain), NASA Image & Video Library (`Public Domain`), Openverse, and Wikimedia Commons. Individual titles, creator credits, license labels, and source QR links are preserved on imported and refreshed items and displayed in Ambient Mode in accordance with their open licenses.
