import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderAmbientTvIconPng } from './android-tv/iconRenderer.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const templatesDir = path.join(__dirname, 'android-tv');
const repoRoot = process.cwd();

const readTemplate = (relPath) =>
  fs.readFileSync(path.join(templatesDir, relPath), 'utf8');

const replacePlaceholders = (source, replacements, label) => {
  let output = source;
  for (const [token, value] of Object.entries(replacements)) {
    if (!output.includes(token)) {
      throw new Error(`Expected placeholder ${token} not found in ${label}`);
    }
    output = output.split(token).join(value);
  }
  const leftover = output.match(/\{\{(?:SF_[A-Z0-9_]+|LOGO_SHAPES_XML)\}\}/);
  if (leftover) {
    throw new Error(`Unreplaced template placeholder ${leftover[0]} in ${label}`);
  }
  return output;
};

const manifestPath = path.resolve(
  repoRoot,
  'android/app/src/main/AndroidManifest.xml'
);

if (!fs.existsSync(manifestPath)) {
  console.error(`AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

const requiredPermissions = [
  { name: 'android.permission.INTERNET' },
  { name: 'android.permission.ACCESS_COARSE_LOCATION' },
  { name: 'android.permission.ACCESS_FINE_LOCATION' },
  { name: 'android.permission.ACCESS_WIFI_STATE' },
  { name: 'android.permission.ACCESS_NETWORK_STATE' },
  { name: 'android.permission.WAKE_LOCK' },
  { name: 'android.permission.QUERY_ALL_PACKAGES' },
  { name: 'android.permission.REQUEST_DELETE_PACKAGES' },
  { name: 'android.permission.BLUETOOTH', maxSdk: 30 },
  { name: 'android.permission.BLUETOOTH_ADMIN', maxSdk: 30 },
  { name: 'android.permission.BLUETOOTH_CONNECT' },
  { name: 'android.permission.REQUEST_INSTALL_PACKAGES' },
  { name: 'android.permission.RECEIVE_BOOT_COMPLETED' },
  { name: 'android.permission.SYSTEM_ALERT_WINDOW' },
  { name: 'android.permission.KILL_BACKGROUND_PROCESSES' },
];

for (const perm of requiredPermissions) {
  if (!manifest.includes(perm.name)) {
    const maxSdkAttr = perm.maxSdk ? ` android:maxSdkVersion="${perm.maxSdk}"` : '';
    manifest = manifest.replace(
      '<application',
      `    <uses-permission android:name="${perm.name}"${maxSdkAttr} />\n    <application`
    );
  }
}

const tvFeatures = [
  '<uses-feature android:name="android.hardware.touchscreen" android:required="false" />',
  '<uses-feature android:name="android.software.leanback" android:required="false" />',
  '<uses-feature android:name="android.hardware.location.network" android:required="false" />',
];

for (const feature of tvFeatures) {
  const featureName = feature.match(/android:name="([^"]+)"/)?.[1];
  if (featureName && !manifest.includes(featureName)) {
    manifest = manifest.replace('<application', `    ${feature}\n    <application`);
  }
}

// Package visibility queries for Android 11+ (Leanback & Standard launchers + Settings + Bluetooth + Live TV / Inputs)
const queriesBlock = `    <queries>
        <package android:name="com.android.tv.settings" />
        <package android:name="com.android.settings" />
        <package android:name="com.google.android.tv" />
        <package android:name="com.android.tv" />
        <package android:name="com.cxinventor.file.explorer" />
        <package android:name="com.android.documentsui" />
        <package android:name="com.google.android.documentsui" />
        <intent>
            <action android:name="android.settings.SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.BLUETOOTH_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.WIFI_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.DISPLAY_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.DREAM_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.ACCESSIBILITY_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.APPLICATION_DETAILS_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.action.MANAGE_OVERLAY_PERMISSION" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="content" android:host="android.media.tv" />
        </intent>
        <intent>
            <action android:name="android.intent.action.OPEN_DOCUMENT_TREE" />
        </intent>
        <intent>
            <action android:name="android.intent.action.OPEN_DOCUMENT" />
            <data android:mimeType="*/*" />
        </intent>
        <intent>
            <action android:name="android.intent.action.GET_CONTENT" />
            <data android:mimeType="*/*" />
        </intent>
        <intent>
            <action android:name="org.openintents.action.PICK_DIRECTORY" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.HOME" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LEANBACK_HOME" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>`;

if (/<queries>[\s\S]*?<\/queries>/.test(manifest)) {
  manifest = manifest.replace(/<queries>[\s\S]*?<\/queries>/, queriesBlock.trimStart());
} else {
  manifest = manifest.replace('<application', `${queriesBlock}\n    <application`);
}

if (manifest.includes('android:allowBackup="true"')) {
  manifest = manifest.replace('android:allowBackup="true"', 'android:allowBackup="false"');
} else if (!manifest.includes('android:allowBackup=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:allowBackup="false"'
  );
}

if (!manifest.includes('android:hardwareAccelerated=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:hardwareAccelerated="true"'
  );
} else {
  manifest = manifest.replace(
    /android:hardwareAccelerated="[^"]*"/,
    'android:hardwareAccelerated="true"'
  );
}

if (manifest.includes('android:banner=')) {
  manifest = manifest.replace(/android:banner="[^"]*"/, 'android:banner="@drawable/tv_banner"');
} else {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:banner="@drawable/tv_banner"'
  );
}

const twoIntentFilters = `            <!-- Filter 1: For the app drawer (LEANBACK_LAUNCHER) -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
            </intent-filter>

            <!-- Filter 2: To be a Home screen (HOME + LEANBACK_HOME) -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.HOME" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.LEANBACK_HOME" />
            </intent-filter>`;

const ensureActivityAttr = (tag, attr, value) => {
  const attrPattern = new RegExp(`\\b${attr.replace(':', '\\:')}\\s*=\\s*"[^"]*"`);
  if (attrPattern.test(tag)) {
    return tag.replace(attrPattern, `${attr}="${value}"`);
  }
  return tag.replace(/>$/, `\n            ${attr}="${value}">`);
};

const mainActivityPattern =
  /(<activity\b[^>]*android:name="[^"]*\.MainActivity"[^>]*>)([\s\S]*?)(<\/activity>)/;

if (mainActivityPattern.test(manifest)) {
  manifest = manifest.replace(
    mainActivityPattern,
    (_full, openTag, activityBody, closeTag) => {
      let updatedOpenTag = ensureActivityAttr(openTag, 'android:exported', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:hardwareAccelerated', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:launchMode', 'singleTask');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:theme', '@style/AppTheme.NoActionBar');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:stateNotNeeded', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:clearTaskOnLaunch', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:resumeWhilePausing', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:excludeFromRecents', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:windowSoftInputMode', 'adjustPan');
      updatedOpenTag = ensureActivityAttr(
        updatedOpenTag,
        'android:configChanges',
        'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density|touchscreen|fontScale|layoutDirection'
      );

      const cleanedBody = activityBody
        .replace(/<!--\s*Filter [12]:[^>]*-->\s*/g, '')
        .replace(/<intent-filter\b[^>]*>[\s\S]*?<\/intent-filter>\s*/g, (filterBlock) =>
          filterBlock.includes('android.intent.action.MAIN') ? '' : filterBlock
        )
        .trim();

      const bodyWithFilters = cleanedBody
        ? `${twoIntentFilters}\n\n            ${cleanedBody}`
        : twoIntentFilters;

      return `${updatedOpenTag}\n\n${bodyWithFilters}\n\n        ${closeTag}`;
    }
  );
} else {
  console.warn('Warning: Could not locate .MainActivity in AndroidManifest.xml');
}

const accessibilityServiceBlock = `        <service
            android:name=".HomeButtonAccessibilityService"
            android:label="@string/accessibility_home_service_label"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/home_accessibility_service_config" />
        </service>`;

const existingA11yServicePattern =
  /[ \t]*<service\b[^>]*android:name="[^"]*\.HomeButtonAccessibilityService"[^>]*>[\s\S]*?<\/service>\s*/;
if (existingA11yServicePattern.test(manifest)) {
  manifest = manifest.replace(existingA11yServicePattern, `${accessibilityServiceBlock}\n\n    `);
} else {
  manifest = manifest.replace('</application>', `\n${accessibilityServiceBlock}\n    </application>`);
}

const ambientDreamServiceBlock = `        <service
            android:name=".AmbientDreamService"
            android:label="@string/ambient_dream_label"
            android:permission="android.permission.BIND_DREAM_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.service.dreams.DreamService" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
            <meta-data
                android:name="android.service.dream"
                android:resource="@xml/ambient_dream_info" />
        </service>`;

const existingDreamServicePattern =
  /[ \t]*<service\b[^>]*android:name="[^"]*\.AmbientDreamService"[^>]*>[\s\S]*?<\/service>\s*/;
if (existingDreamServicePattern.test(manifest)) {
  manifest = manifest.replace(existingDreamServicePattern, `${ambientDreamServiceBlock}\n\n    `);
} else {
  manifest = manifest.replace('</application>', `\n${ambientDreamServiceBlock}\n    </application>`);
}

const bootReceiverBlock = `        <receiver
            android:name=".BootLauncherReceiver"
            android:enabled="true"
            android:exported="true"
            android:directBootAware="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="com.htc.intent.action.QUICKBOOT_POWERON" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>`;

const existingBootReceiverPattern =
  /[ \t]*<receiver\b[^>]*android:name="[^"]*\.BootLauncherReceiver"[^>]*>[\s\S]*?<\/receiver>\s*/;
if (existingBootReceiverPattern.test(manifest)) {
  manifest = manifest.replace(existingBootReceiverPattern, `${bootReceiverBlock}\n\n    `);
} else {
  manifest = manifest.replace('</application>', `\n${bootReceiverBlock}\n    </application>`);
}

const smartCleanupReceiverBlock = `        <receiver
            android:name=".SmartCleanupReceiver"
            android:enabled="true"
            android:exported="false" />`;

const existingSmartCleanupReceiverPattern =
  /[ \t]*<receiver\b[^>]*android:name="[^"]*\.SmartCleanupReceiver"[^>]*?(?:\/>|>[\s\S]*?<\/receiver>)\s*/;
if (existingSmartCleanupReceiverPattern.test(manifest)) {
  manifest = manifest.replace(existingSmartCleanupReceiverPattern, `${smartCleanupReceiverBlock}\n\n    `);
} else {
  manifest = manifest.replace('</application>', `\n${smartCleanupReceiverBlock}\n    </application>`);
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Patched AndroidManifest.xml with LAUNCHER/HOME filters, HomeButtonAccessibilityService, BootLauncherReceiver, Package queries & permissions.');

// Enable Kotlin Android plugin and Google Maven Central CDN mirror in Gradle (avoids Maven Central 429 rate-limits in CI)
const gcsMavenMirrorUrl = 'https://maven-central.storage-download.googleapis.com/maven2/';
const injectMavenCentralMirror = (gradleText) => {
  if (gradleText.includes(gcsMavenMirrorUrl)) {
    return gradleText;
  }
  return gradleText.replace(
    /([ \t]*)mavenCentral\(\)/g,
    `$1maven { url '${gcsMavenMirrorUrl}' }\n$1mavenCentral()`
  );
};

const rootGradlePath = path.resolve(repoRoot, 'android/build.gradle');
if (fs.existsSync(rootGradlePath)) {
  let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
  let changed = false;
  if (!rootGradle.includes('kotlin-gradle-plugin')) {
    rootGradle = rootGradle.replace(
      /classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"]/,
      (match) => `${match}\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.0.21'`
    );
    changed = true;
    console.log('Added kotlin-gradle-plugin to android/build.gradle.');
  }
  const mirroredRootGradle = injectMavenCentralMirror(rootGradle);
  if (mirroredRootGradle !== rootGradle) {
    rootGradle = mirroredRootGradle;
    changed = true;
    console.log('Added Google Maven Central mirror to android/build.gradle.');
  }
  if (changed) {
    fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
  }
}

const settingsGradlePath = path.resolve(repoRoot, 'android/settings.gradle');
if (fs.existsSync(settingsGradlePath)) {
  const settingsGradle = fs.readFileSync(settingsGradlePath, 'utf8');
  const mirroredSettingsGradle = injectMavenCentralMirror(settingsGradle);
  if (mirroredSettingsGradle !== settingsGradle) {
    fs.writeFileSync(settingsGradlePath, mirroredSettingsGradle, 'utf8');
    console.log('Added Google Maven Central mirror to android/settings.gradle.');
  }
}

const appGradlePath = path.resolve(repoRoot, 'android/app/build.gradle');
if (fs.existsSync(appGradlePath)) {
  let appGradle = fs.readFileSync(appGradlePath, 'utf8');

  if (!appGradle.includes('kotlin-android')) {
    appGradle = appGradle.replace(
      "apply plugin: 'com.android.application'",
      "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'"
    );
  }

  if (!appGradle.includes('kotlinOptions')) {
    appGradle = appGradle.replace(
      /android\s*\{/,
      `android {\n    compileOptions {\n        sourceCompatibility JavaVersion.VERSION_21\n        targetCompatibility JavaVersion.VERSION_21\n    }\n    kotlinOptions {\n        jvmTarget = '21'\n    }`
    );
  }

  const versionName = process.env.ANDROID_VERSION_NAME;
  const versionCode = process.env.ANDROID_VERSION_CODE;
  if (versionName && versionCode) {
    appGradle = appGradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
    appGradle = appGradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
    console.log(`Patched build.gradle to versionName "${versionName}" (versionCode ${versionCode}).`);
  }

  fs.writeFileSync(appGradlePath, appGradle, 'utf8');
  console.log('Configured kotlin-android & Java 21 compatibility in android/app/build.gradle.');
}

// Verify bundled assets & capacitor.config.json point strictly to local assets (no remote server.url)
const capAssetsDir = path.resolve(repoRoot, 'android/app/src/main/assets');
const capConfigJsonPath = path.join(capAssetsDir, 'capacitor.config.json');
if (fs.existsSync(capConfigJsonPath)) {
  try {
    const capConfig = JSON.parse(fs.readFileSync(capConfigJsonPath, 'utf8'));
    capConfig.webDir = 'dist';
    capConfig.loggingBehavior = 'production';
    capConfig.server = {
      ...(capConfig.server || {}),
      androidScheme: 'https',
      hostname: 'localhost',
    };
    if ('url' in capConfig.server) {
      delete capConfig.server.url;
    }
    capConfig.android = {
      ...(capConfig.android || {}),
      allowMixedContent: false,
      backgroundColor: '#050608',
      loggingBehavior: 'production',
      webContentsDebuggingEnabled: false,
    };
    fs.writeFileSync(capConfigJsonPath, JSON.stringify(capConfig, null, 2) + '\n', 'utf8');
    console.log('Verified android/app/src/main/assets/capacitor.config.json points to local assets (no remote server.url).');
  } catch (err) {
    console.warn(`Warning: Failed to sanitize capacitor.config.json: ${err instanceof Error ? err.message : String(err)}`);
  }
} else {
  console.warn(`Warning: capacitor.config.json not found at ${capConfigJsonPath}; run npx cap sync android before patching.`);
}

const bundledIndexHtmlPath = path.join(capAssetsDir, 'public/index.html');
if (fs.existsSync(bundledIndexHtmlPath)) {
  console.log('Verified bundled web assets exist at android/app/src/main/assets/public/index.html.');
} else {
  console.warn(`Warning: Bundled web assets missing at ${bundledIndexHtmlPath}; run npm run build && npx cap sync android.`);
}

// Load canonical content safety rules shared with src/utils/contentSafetyFilter.ts
const safetyRulesPath = path.resolve(repoRoot, 'src/utils/contentSafetyRules.json');
if (!fs.existsSync(safetyRulesPath)) {
  console.error(`Content safety rules not found at ${safetyRulesPath}`);
  process.exit(1);
}
const safetyRules = JSON.parse(fs.readFileSync(safetyRulesPath, 'utf8'));

const toJavaRegexBody = (terms) =>
  terms.join('|').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const toJsRegexBody = (terms) =>
  terms.join('|').replace(/\//g, '\\/');

// Install QR companion HTML templates into android/app/src/main/assets/qr/
const qrAssetsOutDir = path.join(capAssetsDir, 'qr');
fs.mkdirSync(qrAssetsOutDir, { recursive: true });
for (const fileName of [
  'qr-paste.html',
  'qr-photo-upload.html',
  'qr-image-search.html',
  'qr-manage-library.html',
]) {
  let html = readTemplate(path.join('assets/qr', fileName));
  if (fileName === 'qr-image-search.html') {
    html = replacePlaceholders(
      html,
      {
        '{{SF_HARD_BODY}}': toJsRegexBody(safetyRules.hardExplicit),
        '{{SF_NUDE_BODY}}': toJsRegexBody(safetyRules.nudityOrSuggestive),
        '{{SF_PHOTO_BODY}}': toJsRegexBody(safetyRules.photoOrContemporaryShoot),
        '{{SF_ART_BODY}}': toJsRegexBody(safetyRules.classicalArt),
        '{{SF_PHOTO_INTENT_BODY}}': toJsRegexBody(safetyRules.photoQueryIntent),
      },
      fileName
    );
  }
  fs.writeFileSync(path.join(qrAssetsOutDir, fileName), html, 'utf8');
}
console.log('Installed QR companion HTML templates into android/app/src/main/assets/qr/.');

// Copy native Capacitor plugins, splash logo view & MainActivity
const javaPkgDir = path.resolve(
  repoRoot,
  'android/app/src/main/java/com/ambient/tvlauncher'
);

if (fs.existsSync(javaPkgDir)) {
  fs.writeFileSync(
    path.join(javaPkgDir, 'AmbientDiagnosticsLog.java'),
    readTemplate('java/AmbientDiagnosticsLog.java'),
    'utf8'
  );
  console.log('Generated AmbientDiagnosticsLog.java.');

  const settingsJava = replacePlaceholders(
    readTemplate('java/TvSystemSettingsPlugin.java'),
    {
      '{{SF_HARD_JAVA}}': toJavaRegexBody(safetyRules.hardExplicit),
      '{{SF_NUDE_JAVA}}': toJavaRegexBody(safetyRules.nudityOrSuggestive),
      '{{SF_PHOTO_JAVA}}': toJavaRegexBody(safetyRules.photoOrContemporaryShoot),
      '{{SF_ART_JAVA}}': toJavaRegexBody(safetyRules.classicalArt),
      '{{SF_PHOTO_INTENT_JAVA}}': toJavaRegexBody(safetyRules.photoQueryIntent),
    },
    'java/TvSystemSettingsPlugin.java'
  );
  fs.writeFileSync(path.join(javaPkgDir, 'TvSystemSettingsPlugin.java'), settingsJava, 'utf8');
  console.log('Generated TvSystemSettingsPlugin.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'TvAppsPlugin.kt'),
    readTemplate('java/TvAppsPlugin.kt'),
    'utf8'
  );
  console.log('Generated TvAppsPlugin.kt.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'RetroTvSplashLogoView.java'),
    readTemplate('java/RetroTvSplashLogoView.java'),
    'utf8'
  );
  console.log('Generated RetroTvSplashLogoView.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'HomeButtonAccessibilityService.java'),
    readTemplate('java/HomeButtonAccessibilityService.java'),
    'utf8'
  );
  console.log('Generated HomeButtonAccessibilityService.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'AmbientDreamService.java'),
    readTemplate('java/AmbientDreamService.java'),
    'utf8'
  );
  console.log('Generated AmbientDreamService.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'BootLauncherReceiver.java'),
    readTemplate('java/BootLauncherReceiver.java'),
    'utf8'
  );
  console.log('Generated BootLauncherReceiver.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'SmartCleanupManager.java'),
    readTemplate('java/SmartCleanupManager.java'),
    'utf8'
  );
  console.log('Generated SmartCleanupManager.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'SmartCleanupReceiver.java'),
    readTemplate('java/SmartCleanupReceiver.java'),
    'utf8'
  );
  console.log('Generated SmartCleanupReceiver.java.');

  fs.writeFileSync(
    path.join(javaPkgDir, 'MainActivity.java'),
    readTemplate('java/MainActivity.java'),
    'utf8'
  );
  console.log('Generated MainActivity.java with native splash, Logcat WebView console forwarding, 6.5s Safe Home fail-safe, and 15s foreground freeze guard.');
}

// Generate Android adaptive launcher icon, 16:9 TV banner, splash assets, and fullscreen TV themes
const resDir = path.resolve(repoRoot, 'android/app/src/main/res');
if (fs.existsSync(resDir)) {
  const xmlDir = path.join(resDir, 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const filePathsPath = path.join(xmlDir, 'file_paths.xml');
  if (!fs.existsSync(filePathsPath)) {
    fs.writeFileSync(filePathsPath, readTemplate('res/xml/file_paths.xml'), 'utf8');
  } else {
    let existingPaths = fs.readFileSync(filePathsPath, 'utf8');
    if (!existingPaths.includes('apk_updates')) {
      existingPaths = existingPaths.replace(
        '</paths>',
        '    <cache-path name="apk_updates" path="updates/" />\n</paths>'
      );
      fs.writeFileSync(filePathsPath, existingPaths, 'utf8');
    }
  }
  console.log('Configured FileProvider cache paths for APK self-updates.');

  fs.writeFileSync(
    path.join(xmlDir, 'home_accessibility_service_config.xml'),
    readTemplate('res/xml/home_accessibility_service_config.xml'),
    'utf8'
  );
  console.log('Installed home_accessibility_service_config.xml.');

  fs.writeFileSync(
    path.join(xmlDir, 'ambient_dream_info.xml'),
    readTemplate('res/xml/ambient_dream_info.xml'),
    'utf8'
  );
  console.log('Installed ambient_dream_info.xml.');

  const layoutDir = path.join(resDir, 'layout');
  fs.mkdirSync(layoutDir, { recursive: true });
  fs.writeFileSync(
    path.join(layoutDir, 'native_tv_splash.xml'),
    readTemplate('res/layout/native_tv_splash.xml'),
    'utf8'
  );
  console.log('Generated native_tv_splash.xml layout.');

  const drawableDir = path.join(resDir, 'drawable');
  const drawableV24Dir = path.join(resDir, 'drawable-v24');
  const mipmapAnyDpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.mkdirSync(drawableV24Dir, { recursive: true });
  fs.mkdirSync(mipmapAnyDpiDir, { recursive: true });

  const logoShapesXml = readTemplate('res/drawable/logo_shapes.xml.inc').trimEnd();
  const icBackgroundXml = readTemplate('res/drawable/ic_launcher_background.xml');
  const icForegroundXml = replacePlaceholders(
    readTemplate('res/drawable/ic_launcher_foreground.xml'),
    { '{{LOGO_SHAPES_XML}}': logoShapesXml },
    'res/drawable/ic_launcher_foreground.xml'
  );
  const tvBannerXml = replacePlaceholders(
    readTemplate('res/drawable/tv_banner.xml'),
    { '{{LOGO_SHAPES_XML}}': logoShapesXml },
    'res/drawable/tv_banner.xml'
  );
  const adaptiveIconXml = readTemplate('res/mipmap-anydpi-v26/ic_launcher.xml');

  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_background.xml'), icBackgroundXml, 'utf8');
  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_foreground.xml'), icForegroundXml, 'utf8');
  fs.writeFileSync(path.join(drawableV24Dir, 'ic_launcher_foreground.xml'), icForegroundXml, 'utf8');
  fs.writeFileSync(path.join(drawableDir, 'tv_banner.xml'), tvBannerXml, 'utf8');
  fs.writeFileSync(path.join(mipmapAnyDpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
  fs.writeFileSync(path.join(mipmapAnyDpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');
  console.log('Generated adaptive launcher icons & 16:9 tv_banner VectorDrawables.');

  const mipmapDensities = [
    { dir: 'mipmap-mdpi', iconSize: 48, fgSize: 108 },
    { dir: 'mipmap-hdpi', iconSize: 72, fgSize: 162 },
    { dir: 'mipmap-xhdpi', iconSize: 96, fgSize: 216 },
    { dir: 'mipmap-xxhdpi', iconSize: 144, fgSize: 324 },
    { dir: 'mipmap-xxxhdpi', iconSize: 192, fgSize: 432 },
  ];

  for (const density of mipmapDensities) {
    const mipDir = path.join(resDir, density.dir);
    fs.mkdirSync(mipDir, { recursive: true });
    fs.writeFileSync(
      path.join(mipDir, 'ic_launcher.png'),
      renderAmbientTvIconPng(density.iconSize, 'square')
    );
    fs.writeFileSync(
      path.join(mipDir, 'ic_launcher_round.png'),
      renderAmbientTvIconPng(density.iconSize, 'round')
    );
    fs.writeFileSync(
      path.join(mipDir, 'ic_launcher_foreground.png'),
      renderAmbientTvIconPng(density.fgSize, 'foreground')
    );
  }
  console.log('Generated mipmap-* raster PNG launcher icons for APK & legacy launchers.');

  const splashPngDirs = [
    'drawable',
    'drawable-land-mdpi',
    'drawable-land-hdpi',
    'drawable-land-xhdpi',
    'drawable-land-xxhdpi',
    'drawable-land-xxxhdpi',
    'drawable-port-mdpi',
    'drawable-port-hdpi',
    'drawable-port-xhdpi',
    'drawable-port-xxhdpi',
    'drawable-port-xxxhdpi',
  ];
  for (const dirName of splashPngDirs) {
    const legacySplash = path.join(resDir, dirName, 'splash.png');
    if (fs.existsSync(legacySplash)) {
      fs.unlinkSync(legacySplash);
    }
  }

  const splashLogoXml = replacePlaceholders(
    readTemplate('res/drawable/splash_logo.xml'),
    { '{{LOGO_SHAPES_XML}}': logoShapesXml },
    'res/drawable/splash_logo.xml'
  );
  fs.writeFileSync(path.join(drawableDir, 'splash_logo.xml'), splashLogoXml, 'utf8');
  fs.writeFileSync(
    path.join(drawableDir, 'splash.xml'),
    readTemplate('res/drawable/splash.xml'),
    'utf8'
  );

  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'styles.xml'),
    readTemplate('res/values/styles.xml'),
    'utf8'
  );
  fs.writeFileSync(
    path.join(valuesDir, 'accessibility_strings.xml'),
    readTemplate('res/values/accessibility_strings.xml'),
    'utf8'
  );
  console.log('Configured NoActionBar fullscreen #050608 Android TV app themes and accessibility strings.');
}
